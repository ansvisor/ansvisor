import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../../config/supabase.js', () => ({ default: { rpc } }));
vi.mock('../logger.js', () => {
  const logger = { warn: vi.fn(), error: vi.fn(), info: vi.fn() };
  return { logger, default: logger };
});
const { Busy, busyOf, callsAtOnce, forBrand, giveHere, makeLine, ourTurn, ownTurn } =
  await import('./turns.js');
const { ReaderStop } = await import('./reader-stop.js');

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2027, 0, 1) });
  rpc.mockReset().mockResolvedValue({ data: [] });
});
afterEach(async () => {
  // The last look of a line that is empty again.
  await vi.advanceTimersByTimeAsync(10);
  vi.useRealTimers();
});

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const failed = (status, after) =>
  Object.assign(new Error('no'), {
    status,
    headers: { get: (name) => (name === 'retry-after' ? after : null) },
  });

/** A provider that takes `most` calls in ten seconds, and puts off the others. */
function provider(most) {
  const seen = { now: 0, peak: 0, putOff: 0, done: [] };
  let times = [];
  const ask = async (who) => {
    times = times.filter((t) => t > Date.now() - 10_000);
    if (times.length >= most) {
      seen.putOff += 1;
      throw failed(429, '3');
    }
    times.push(Date.now());
    seen.peak = Math.max(seen.peak, (seen.now += 1));
    await wait(2_000);
    seen.now -= 1;
    seen.done.push(who);
    return who;
  };
  return { ask, seen };
}

describe('a line', () => {
  it('lets many brands at once all finish, however often they are put off', async () => {
    const inLine = makeLine(giveHere(8));
    const { ask, seen } = provider(6);
    const calls = Array.from({ length: 20 }, (_, b) =>
      Array.from({ length: 4 }, () => inLine(`b${b}`, () => ask(`b${b}`))),
    ).flat();
    const all = Promise.all(calls);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    await expect(all).resolves.toHaveLength(80);
    expect(seen.putOff).toBeGreaterThan(0);
    expect(seen.peak).toBeLessThanOrEqual(8);
  });

  it('gives the brands turns: five calls are done long before fifty', async () => {
    const inLine = makeLine(giveHere(4));
    const { ask, seen } = provider(1000);
    const many = Array.from({ length: 50 }, () => inLine('large', () => ask('large')));
    await vi.advanceTimersByTimeAsync(3_000);
    const few = Array.from({ length: 5 }, () => inLine('small', () => ask('small')));
    await vi.advanceTimersByTimeAsync(9_000);
    expect(seen.done.filter((w) => w === 'small')).toHaveLength(5);
    expect(seen.done.filter((w) => w === 'large').length).toBeLessThan(20);
    await vi.advanceTimersByTimeAsync(60_000);
    await Promise.all([...many, ...few]);
  });

  it('asks nobody while the provider wants to be left alone', async () => {
    const inLine = makeLine(giveHere(4));
    const ask = vi.fn().mockRejectedValueOnce(failed(429, '30')).mockResolvedValue('ok');
    const first = inLine('a', ask);
    await vi.advanceTimersByTimeAsync(100);
    const second = inLine('b', ask);
    await vi.advanceTimersByTimeAsync(28_000);
    expect(ask).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(Promise.all([first, second])).resolves.toEqual(['ok', 'ok']);
  });

  it('waits longer each time when no time was given', async () => {
    const inLine = makeLine(giveHere(1));
    const at = [];
    const ask = vi.fn(async () => {
      at.push(Date.now());
      if (at.length < 4) throw failed(529);
    });
    const call = inLine('a', ask);
    await vi.advanceTimersByTimeAsync(60_000);
    await call;
    const gaps = at.slice(1).map((t, i) => Math.round((t - at[i]) / 1000));
    expect(gaps[0]).toBeGreaterThanOrEqual(5);
    expect(gaps[1]).toBeGreaterThan(gaps[0]);
    expect(gaps[2]).toBeGreaterThan(gaps[1]);
  });

  it('passes on a real fault at once, and gives the place to the next', async () => {
    const inLine = makeLine(giveHere(1));
    const bad = inLine('a', () => Promise.reject(failed(400)));
    const good = inLine('b', async () => 'ok');
    await expect(bad).rejects.toMatchObject({ status: 400 });
    await expect(good).resolves.toBe('ok');
  });

  it('ends after an hour without one call coming back, never sooner for a slow line', async () => {
    const inLine = makeLine(giveHere(1));
    const dead = inLine('a', () => Promise.reject(failed(429, '60')));
    const said = expect(dead).rejects.toMatchObject({ code: 'busy' });
    await vi.advanceTimersByTimeAsync(59 * 60_000);
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    await said;
    await expect(dead).rejects.toBeInstanceOf(ReaderStop);

    const slow = Array.from({ length: 10 }, () => inLine('b', () => wait(10 * 60_000)));
    await vi.advanceTimersByTimeAsync(120 * 60_000);
    await expect(Promise.all(slow)).resolves.toHaveLength(10);
  });

  it('goes on after looks that failed, and gives up when they all do', async () => {
    const give = giveHere(1);
    const shaky = vi.fn(give).mockRejectedValueOnce(new Error('db'));
    const call = makeLine(shaky)('a', async () => 'ok');
    await vi.advanceTimersByTimeAsync(1_500);
    await expect(call).resolves.toBe('ok');
    const broken = makeLine(() => Promise.reject(new Error('db')))('a', async () => 'ok');
    const said = expect(broken).rejects.toThrow('db');
    await vi.advanceTimersByTimeAsync(61_000);
    await said;
  });
});

describe('ourTurn', () => {
  const give =
    (given) =>
    async (_, { p_calls: calls }) => ({
      data: given ? calls.filter((c) => c.waiting).map((c) => ({ turn_of: c.of, given })) : [],
    });

  it('asks the database for the turn of the brand it runs for', async () => {
    rpc.mockImplementation(give(1));
    const call = forBrand({ brandId: 'b1' }, () => ourTurn(async () => 'ok'));
    await vi.advanceTimersByTimeAsync(10);
    await expect(call).resolves.toBe('ok');
    expect(rpc.mock.calls[0]).toEqual([
      'take_simulation_turns',
      {
        p_process: expect.any(String),
        p_calls: [{ of: 'b1', running: 0, waiting: 1 }],
        p_most: 8,
        p_hold_seconds: 0,
      },
    ]);
    // Nothing of it is left behind.
    await vi.advanceTimersByTimeAsync(10);
    expect(rpc.mock.calls.at(-1)[1].p_calls).toEqual([]);
  });

  it('tells the run when it only waits, and when it goes on', async () => {
    rpc.mockImplementation(give(0));
    const onLine = vi.fn();
    const work = forBrand({ brandId: 'b1', onLine }, () =>
      Promise.all([ourTurn(() => wait(5_000)), ourTurn(() => wait(5_000))]),
    );
    await vi.advanceTimersByTimeAsync(2_000);
    expect(onLine).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(onLine.mock.calls).toEqual([[true]]);
    rpc.mockImplementation(give(2));
    await vi.advanceTimersByTimeAsync(10_000);
    await work;
    expect(onLine.mock.calls).toEqual([[true], [false]]);
  });

  it('tells it too when each try is put off for less than that', async () => {
    rpc.mockImplementation(give(1));
    const onLine = vi.fn();
    const until = Date.now() + 20_000;
    const work = forBrand({ brandId: 'b1', onLine }, () =>
      ourTurn(async () => {
        await wait(200);
        if (Date.now() < until) throw failed(429, '2');
        await wait(5_000);
      }),
    );
    await vi.advanceTimersByTimeAsync(6_000);
    expect(onLine.mock.calls).toEqual([[true]]);
    await vi.advanceTimersByTimeAsync(30_000);
    await work;
    expect(onLine.mock.calls).toEqual([[true], [false]]);
  });

  it('doesn’t take a long call for a wait', async () => {
    rpc.mockImplementation(give(1));
    const onLine = vi.fn();
    const work = forBrand({ brandId: 'b1', onLine }, async () => {
      await ourTurn(() => wait(9_000));
      await ourTurn(() => wait(9_000));
    });
    await vi.advanceTimersByTimeAsync(25_000);
    await work;
    expect(onLine).not.toHaveBeenCalled();
  });

  it("is soon over for what a person waits for, and never touches a workspace's own key", async () => {
    rpc.mockImplementation(give(0));
    const call = forBrand({ brandId: 'b2', longestMs: 15_000 }, () => ourTurn(async () => 'ok'));
    const said = expect(call).rejects.toMatchObject({ code: 'busy' });
    await vi.advanceTimersByTimeAsync(17_000);
    await said;
    rpc.mockClear();
    const own = forBrand({ brandId: 'b1' }, () => ownTurn('o1', async () => 'own'));
    await vi.advanceTimersByTimeAsync(10);
    await expect(own).resolves.toBe('own');
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('busyOf', () => {
  it('is a wait for too many calls, an overload and credit held by others alone', () => {
    expect(busyOf(failed(429, '7'))).toMatchObject({ seconds: 7 });
    expect(busyOf(failed(429))).toMatchObject({ seconds: null });
    expect(busyOf(failed(529))).toBeInstanceOf(Busy);
    expect(busyOf(failed(402, '4'))).toMatchObject({ seconds: 4 });
    expect(
      busyOf({ lastError: { statusCode: 429, responseHeaders: { 'retry-after': '2' } } }),
    ).toMatchObject({
      seconds: 2,
    });
    for (const error of [failed(402), failed(401), failed(503, '5'), new Error('x')])
      expect(busyOf(error)).toBeNull();
  });
});

it('takes its size from the environment, with a default', () => {
  expect(callsAtOnce({})).toBe(8);
  expect(callsAtOnce({ SIMULATION_CALLS_AT_ONCE: '20' })).toBe(20);
  expect(callsAtOnce({ SIMULATION_CALLS_AT_ONCE: '-1' })).toBe(8);
});
