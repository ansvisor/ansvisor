import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createReadTiming,
  isSlow,
  recordCache,
  serverTiming,
  timed,
  withReadTiming,
} from './read-timing';
import {
  FAST_SAMPLE_RATE,
  logVisibilityTiming,
  visibilityRange,
  visibilityView,
} from './visibility-timing';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const tick = (ms: number) => vi.advanceTimersByTime(ms);

describe('timed', () => {
  it('only runs the section outside a collector', async () => {
    expect(await timed('a', async () => 1)).toBe(1);
    await expect(timed('a', async () => Promise.reject(new Error('x')))).rejects.toThrow('x');
  });

  it("records each section's time into the request's collector, through awaits", async () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    const timing = createReadTiming();
    const value = await withReadTiming(timing, async () => {
      const inner = async () => {
        await Promise.resolve();
        return timed('nested', async () => {
          tick(30);
          return 'n';
        });
      };
      const [a, b] = await Promise.all([
        timed('summary', async () => {
          tick(120);
          return 'a';
        }),
        inner(),
      ]);
      return a + b;
    });
    expect(value).toBe('an');
    expect(timing.sections).toEqual({ summary: 120, nested: 30 });
    expect(timing.failed).toEqual([]);
  });

  it('rethrows the same error and marks the section failed, a fallback keeping the result', async () => {
    const timing = createReadTiming();
    const err = new Error('timeout');
    const result = await withReadTiming(timing, async () => {
      await expect(timed('trend', async () => Promise.reject(err))).rejects.toBe(err);
      return timed('sov', async () => Promise.reject(err)).catch(() => 'fallback');
    });
    expect(result).toBe('fallback');
    expect(timing.failed).toEqual(['trend', 'sov']);
    expect(Object.keys(timing.sections)).toEqual(['trend', 'sov']);
  });

  it('keeps collectors of side-by-side requests apart', async () => {
    const one = createReadTiming();
    const two = createReadTiming();
    await Promise.all([
      withReadTiming(one, () => timed('a', async () => null)),
      withReadTiming(two, () => timed('b', async () => null)),
    ]);
    expect(Object.keys(one.sections)).toEqual(['a']);
    expect(Object.keys(two.sections)).toEqual(['b']);
  });

  it('keeps the longer time for a label recorded twice', async () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    const timing = createReadTiming();
    await withReadTiming(timing, async () => {
      await timed('x', async () => tick(50));
      await timed('x', async () => tick(10));
    });
    expect(timing.sections.x).toBe(50);
  });
});

describe('isSlow and serverTiming', () => {
  it('is slow over 4 s in total or 2 s in one section', () => {
    expect(isSlow(4000, { a: 2000 })).toBe(false);
    expect(isSlow(4001, {})).toBe(true);
    expect(isSlow(2500, { a: 2001 })).toBe(true);
  });

  it('writes total first, then each section as an HTTP token', () => {
    const timing = createReadTiming();
    timing.sections = { summary: 12, 'why changed': 7 };
    expect(serverTiming(40.4, timing)).toBe('total;dur=40, summary;dur=12, why_changed;dur=7');
  });
});

describe('visibility timing log', () => {
  it('names the tab each read serves', () => {
    expect(visibilityView('insights')).toBe('overview');
    expect(visibilityView('insightsOpportunities')).toBe('overview');
    expect(visibilityView('mentionsList')).toBe('mentions');
    expect(visibilityView('citationGaps')).toBe('citations');
    expect(visibilityView('hasCitations')).toBe('citations');
    expect(visibilityView('shoppingShelf')).toBe('product');
    expect(visibilityView('topics')).toBe('shared');
  });

  it('reads the range from the filters', () => {
    expect(visibilityRange([{ datePreset: '30d' }])).toBe('30d');
    expect(visibilityRange([{ datePreset: 'drop table' }])).toBe('custom');
    expect(visibilityRange([{ anchor24h: true }])).toBe('24h');
    expect(visibilityRange([{ days: { dayFrom: '2026-11-01', dayTo: '2026-11-07' } }])).toBe('7d');
    expect(visibilityRange([{ days: {} }])).toBe('all');
    expect(
      visibilityRange([{ dateFrom: '2026-10-01T00:00:00Z', dateTo: '2026-10-31T00:00:00Z' }]),
    ).toBe('30d');
    expect(visibilityRange([{ from: '2026-11-20T00:00:00Z', to: '2026-11-27T00:00:00Z' }])).toBe(
      '7d',
    );
    expect(visibilityRange([{}])).toBeNull();
    expect(visibilityRange([])).toBeNull();
  });

  const entry = (over: Partial<Parameters<typeof logVisibilityTiming>[0]> = {}) => ({
    read: 'insights' as const,
    args: [{ datePreset: '7d', search: 'secret prompt text' }],
    brandId: 'b1',
    status: 200,
    totalMs: 300,
    timing: { sections: { summary: 200 }, failed: [] },
    ...over,
  });

  it('samples fast reads at info, with no filter values but the range', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    expect(logVisibilityTiming(entry(), () => 0.5)).toBeNull();
    const line = logVisibilityTiming(entry(), () => FAST_SAMPLE_RATE / 2);
    expect(line).toMatchObject({ view: 'overview', range: '7d', slow: false, sample: 0.1 });
    expect(info).toHaveBeenCalledTimes(1);
    const [tag, text] = info.mock.calls[0];
    expect(tag).toBe('[visibility/timing]');
    expect(text).not.toContain('secret');
    expect(JSON.parse(text as string)).toEqual({
      view: 'overview',
      read: 'insights',
      range: '7d',
      brandId: 'b1',
      status: 200,
      totalMs: 300,
      sections: { summary: 200 },
      failed: [],
      cache: null,
      slow: false,
      sample: 0.1,
    });
  });

  it('says what the result cache did, with the payload sizes it measured', () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const timing = {
      sections: { windowed: 12 },
      failed: [],
      cache: { status: 'miss' as const, jsonBytes: 5000, storedBytes: 900 },
    };
    expect(logVisibilityTiming(entry({ timing }), () => 0)).toMatchObject({
      cache: 'miss',
      jsonBytes: 5000,
      storedBytes: 900,
    });
    const skipped = {
      sections: {},
      failed: [],
      cache: { status: 'skip' as const, reason: 'size' },
    };
    expect(logVisibilityTiming(entry({ timing: skipped }), () => 0)).toMatchObject({
      cache: 'skip',
      cacheReason: 'size',
    });
    expect(serverTiming(20, timing)).toBe('total;dur=20, windowed;dur=12, cache;desc=miss');
  });

  it('records the cache outcome only inside a collector', async () => {
    recordCache({ status: 'hit' });
    const timing = createReadTiming();
    await withReadTiming(timing, async () => recordCache({ status: 'hit' }));
    expect(timing.cache).toEqual({ status: 'hit' });
  });

  it('always logs slow, failed and partly failed reads, as warnings', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const never = () => 1;
    expect(logVisibilityTiming(entry({ totalMs: 4500 }), never)?.slow).toBe(true);
    expect(
      logVisibilityTiming(entry({ timing: { sections: { trend: 2100 }, failed: [] } }), never)
        ?.slow,
    ).toBe(true);
    expect(logVisibilityTiming(entry({ status: 500 }), never)?.sample).toBe(1);
    expect(
      logVisibilityTiming(entry({ timing: { sections: { sov: 5 }, failed: ['sov'] } }), never)
        ?.failed,
    ).toEqual(['sov']);
    expect(warn).toHaveBeenCalledTimes(4);
  });

  it('never throws', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {
      throw new Error('log sink down');
    });
    expect(logVisibilityTiming(entry({ totalMs: 9000 }))).toBeNull();
  });
});
