import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryDb } from './memory-db.test-util.js';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
vi.mock('../logger.js', () => {
  const logger = { warn: vi.fn(), error: vi.fn(), info: vi.fn() };
  return { logger, default: logger };
});
vi.mock('./reader.js', () => ({
  chooseReader: async () => null,
  openReader: async () => ({
    reader: undefined,
    used: () => null,
    save: async () => {},
    told: async () => {},
  }),
}));
vi.mock('./allowance.js', () => ({
  holdPrompts: vi.fn(),
  settlePrompts: vi.fn(),
  keepCost: vi.fn(),
  costSoFar: async () => 2,
}));
const { runSimulation, startSimulation } = await import('./run.js');
const { ReaderStop } = await import('./reader-stop.js');

const NOW = Date.parse('2026-12-30T12:00:00Z');
const needs = [
  { id: 'quiet', label: 'Quiet' },
  { id: 'near', label: 'Near' },
  { id: 'price', label: 'Price', kind: 'price', currency: 'EUR', period: 'once' },
];
const persona = (id, spends) => ({
  id,
  share: 50,
  priorities: { quiet: 5, near: 2, price: 5 },
  spends,
  budgets: {},
  mustHave: null,
  readDepth: 0.65,
  aiTrust: 0.2,
  threshold: 44,
});
const audience = { needs, choice: 'book', personas: [persona('a', 'little'), persona('b', null)] };
/** What the reader notes of any answer. */
const notes = [
  ['b1', true, 'recommended', 100],
  ['r1', false, 'mentioned', 200],
  ['r2', false, 'mentioned', 300],
].map(([id, own, tell, price], i) => ({
  id,
  own,
  tell,
  price,
  from: i / 10,
  link: false,
  facts: { quiet: id === 'b1' },
}));

let db;
let deps;
const prompt = (id, over = {}) => ({
  prompt_id: id,
  region: '',
  brand_id: 'b1',
  prompts: {
    id,
    text: `Question ${id}?`,
    topic_id: null,
    topics: null,
    funnel_stage: 'choose',
    prompt_sets: { brand_id: 'b1' },
    ...over,
  },
});
const answer = (id, promptId, over = {}) => ({
  id,
  brand_id: 'b1',
  prompt_id: promptId,
  platform: 'chatgpt',
  created_at: '2026-12-29T03:00:00Z',
  response: `Answer ${id}.`,
  ...over,
});

beforeEach(() => {
  db = memoryDb({
    simulation_settings: [{ brand_id: 'b1', platforms: ['chatgpt', 'gemini'], customers: 100 }],
    simulation_prompts: [prompt('p1'), prompt('p2')],
    prompts: [
      prompt('p1').prompts,
      prompt('p2', { funnel_stage: 'compare' }).prompts,
      prompt('p3').prompts,
      prompt('px', { prompt_sets: { brand_id: 'other' } }).prompts,
    ],
    prompt_results: [
      answer('1', 'p1'),
      answer('2', 'p1', { platform: 'gemini' }),
      answer('3', 'p2'),
    ],
  });
  deps = {
    db,
    settle: vi.fn(),
    read: vi.fn(async () => ({ brands: notes, usage: { inputTokens: 1 }, modelId: 'm' })),
    write: vi.fn(async () => ({ audience, usage: { inputTokens: 1 }, modelId: 'm' })),
    open: vi.fn(async () => new Map()),
    brandOf: async () => ({
      brand: { id: 'b1', name: 'Acme', brandName: 'Acme', organization_id: 'o1', language: 'en' },
      competitors: [],
    }),
  };
});
const hold = vi.fn(async () => true);
const modelOf = () => 'm';
const startWith = (input) =>
  startSimulation(
    { orgId: 'o1', brandId: 'b1', userId: 'u1', ...input },
    { db, now: NOW, hold, modelOf },
  );
const start = (over = {}) =>
  startSimulation(
    { orgId: 'o1', brandId: 'b1', userId: 'u1' },
    { db, now: NOW, hold, settle: deps.settle, modelOf, ...over },
  );
const go = async () => {
  const run = await start();
  const result = await runSimulation(run, deps);
  return { ...result, row: db.tables.simulation_runs.find((r) => r.id === run.id) };
};
const predictions = () => db.tables.simulation_predictions ?? [];

describe('startSimulation', () => {
  it('takes the last seven days, today included', async () => {
    expect(await start()).toMatchObject({ from_day: '2026-12-24', to_day: '2026-12-30' });
  });

  it('refuses before prompts are chosen, and while another one is under way', async () => {
    await start();
    await expect(start()).rejects.toMatchObject({ code: 'running', status: 409 });
    db.tables.simulation_prompts = [];
    await expect(start()).rejects.toMatchObject({ code: 'not_set_up' });
  });

  it('refuses without a model to read with, holding nothing; an own key needs none of ours', async () => {
    hold.mockClear();
    const none = { modelOf: () => null };
    await expect(start(none)).rejects.toMatchObject({ code: 'no_model', status: 409 });
    expect(hold).not.toHaveBeenCalled();
    const choose = async () => ({ keep: { reader: 'openai:m' }, counted: null });
    await expect(start({ ...none, choose })).resolves.toMatchObject({ brand_id: 'b1' });
  });

  it('makes no run beyond what is left, and gives back what it held for one it could not make', async () => {
    hold.mockResolvedValueOnce(false);
    await expect(start()).rejects.toMatchObject({ code: 'limit', status: 403 });
    expect(db.tables.simulation_runs).toEqual([]);
    await start();
    await expect(start()).rejects.toMatchObject({ code: 'running' });
    expect(deps.settle).toHaveBeenCalledWith({ runId: hold.mock.lastCall[0].runId, prompts: 0 });
  });

  it('closes a run whose server stopped, and starts anew', async () => {
    const old = await start();
    await start({ now: NOW + 11 * 60_000 });
    expect(db.tables.simulation_runs[0]).toMatchObject({
      id: old.id,
      status: 'failed',
      error: 'stopped',
    });
  });

  it("takes no prompt that isn't the brand's own", async () => {
    db.tables.simulation_prompts = [prompt('px', { prompt_sets: { brand_id: 'other' } })];
    await expect(start()).rejects.toMatchObject({ code: 'not_set_up' });
  });
});

describe('a run of its own choices', () => {
  it('reads those and leaves the saved ones as they are', async () => {
    db.tables.prompt_results.push(answer('4', 'p3'));
    const kept = () =>
      JSON.stringify([db.tables.simulation_settings, db.tables.simulation_prompts]);
    const saved = kept();
    const choice = {
      prompts: ['p3@', 'px@'],
      platforms: ['chatgpt'],
      customers: 100,
      personasOff: [],
    };
    const run = await startWith({ choice });
    expect(run.setup).toEqual(choice);
    expect((await runSimulation(run, deps)).status).toBe('done');
    expect(predictions().map((p) => p.prompt_id)).toEqual(['p3']);
    expect(kept()).toBe(saved);
  });
});

describe('a run on the own AI key', () => {
  const own = (over = {}) => ({
    reader: 'openai:m',
    read: deps.read,
    write: deps.write,
    page: vi.fn(),
    used: vi.fn((more) => ({ own_usd: 1, own_use: more ?? {} })),
    save: vi.fn(),
    told: vi.fn(),
    ...over,
  });
  const counted = async () => ({ keep: { reader: 'openai:m' }, counted: 'p1@' });

  it('holds and counts one prompt less after a try, with the tried one in the results', async () => {
    const run = await start({ choose: counted });
    expect(hold.mock.lastCall[0].prompts).toBe(1);
    expect(run.setup).toMatchObject({ reader: 'openai:m', counted: 'p1@' });
    const reader = own();
    expect((await runSimulation(run, { ...deps, readerOf: async () => reader })).status).toBe(
      'done',
    );
    expect(new Set(predictions().map((p) => p.prompt_id))).toEqual(new Set(['p1', 'p2']));
    expect(deps.settle.mock.lastCall[0]).toMatchObject({
      prompts: 1,
      costUsd: 0,
      own: { own_usd: 1, own_use: { results: 3, answers: 3 } },
    });
    expect(reader.save).toHaveBeenCalled();
  });

  it.each(['read', 'write'])(
    'stops, counts nothing and tells when its %s may not go on',
    async (at) => {
      const stop = new ReaderStop('spending_limit');
      const reader = own({
        [at]: vi.fn(async () => {
          throw stop;
        }),
      });
      const run = await start({ choose: counted });
      const { error } = await runSimulation(run, { ...deps, readerOf: async () => reader });
      expect(error).toBe('spending_limit');
      expect(predictions()).toEqual([]);
      expect(deps.settle.mock.lastCall[0]).toMatchObject({ prompts: 0, own: { own_usd: 1 } });
      expect(reader.told).toHaveBeenCalledWith(stop);
    },
  );

  it('makes no run the key can’t have', async () => {
    const choose = async () => {
      throw Object.assign(new Error('No'), { code: 'try_first' });
    };
    const before = hold.mock.calls.length;
    await expect(start({ choose })).rejects.toMatchObject({ code: 'try_first' });
    expect(hold.mock.calls.length).toBe(before);
    expect(db.tables.simulation_runs ?? []).toEqual([]);
  });
});

describe('runSimulation', () => {
  it('keeps a prediction for each prompt on each platform, with the rule to beat', async () => {
    const { status, row } = await go();
    expect(status).toBe('done');
    expect(row).toMatchObject({ status: 'done', answers_total: 3, answers_read: 3 });
    expect(predictions().map((p) => [p.prompt_id, p.platform, p.stage])).toEqual(
      [
        ['p1', 'chatgpt', 'bofu'],
        ['p1', 'gemini', 'bofu'],
        ['p2', 'chatgpt', 'mofu'],
      ].sort(),
    );
    const [first] = predictions();
    expect(first.baseline).toEqual({ b1: 33.33, r1: 33.33, r2: 33.33 });
    expect(first.shares.b1).toBeGreaterThan(50);
    expect(first.range_low).toBeLessThanOrEqual(first.shares.b1 + 0.01);
    expect(first.answers[0]).toMatchObject({ resultId: '1', brands: notes });
    expect(first.coefficients).toHaveProperty('tell');
  });

  it("keeps the brand's own pages among the sources, and how opening them went", async () => {
    deps.brandOf = async () => ({
      brand: { id: 'b1', name: 'Acme', organization_id: 'o1', domains: ['acme.example'] },
      competitors: [],
    });
    db.tables.prompt_results[0].citations = [
      { url: 'https://acme.example/boots?utm_source=chatgpt.com' },
      { url: 'https://blog.example/best' },
    ];
    const url = 'https://acme.example/boots';
    deps.open.mockResolvedValue(new Map([[url, { state: 'gone' }]]));
    await go();
    expect(deps.open).toHaveBeenCalledWith(
      [expect.objectContaining({ url, answers: 1 })],
      ['acme.example'],
    );
    const [first] = predictions();
    expect(first.answers[0].pages).toEqual(['https://acme.example/boots']);
    expect(first.summary.pages).toEqual([{ url, answers: 1, state: 'gone' }]);
  });

  it('keeps what an own page says of the needs with the result, and pays for it as for a reading', async () => {
    deps.brandOf = async () => ({
      brand: { id: 'b1', name: 'Acme', organization_id: 'o1', domains: ['acme.example'] },
      competitors: [],
    });
    db.tables.prompt_results = [
      answer('1', 'p1', { citations: [{ url: 'https://acme.example/boots' }] }),
    ];
    const plain = (await go()) && predictions().at(-1);
    db.tables.simulation_runs = [];
    const url = 'https://acme.example/boots';
    deps.open.mockResolvedValue(new Map([[url, { state: 'read', text: 'Quiet rooms.' }]]));
    deps.look = vi.fn(async ({ pages, needs: asked }, { onUsage }) => {
      onUsage({ inputTokens: 1_000_000, outputTokens: 0 }, 'anthropic/claude-haiku-5-5');
      expect(asked.get(url).map((n) => n.id)).toEqual(['quiet', 'near', 'price']);
      const facts = { Quiet: { says: 'yes', quote: 'Quiet rooms' }, Near: { says: 'missing' } };
      return new Map([...pages].map(([at, { state }]) => [at, { state, facts }]));
    });
    await go();
    const { summary, ...told } = predictions().at(-1);
    expect(summary.pages).toEqual([
      {
        url,
        answers: 1,
        state: 'read',
        facts: { quiet: { says: 'yes', quote: 'Quiet rooms' }, near: { says: 'missing' } },
      },
    ]);
    // It explains the result and changes none of it.
    for (const key of ['shares', 'outcomes', 'range_low', 'range_high'])
      expect(told[key]).toEqual(plain[key]);
    expect(summary.why).toEqual(plain.summary.why);
    expect(deps.settle.mock.lastCall[0].costUsd).toBeGreaterThan(0.09);
  });

  it("takes a persona's budget from the answers' prices", async () => {
    await go();
    expect(predictions()[0].audience.personas.map((p) => p.budget)).toEqual([150, null]);
  });

  describe("a budget from the prompt's own answers", () => {
    /** Each prompt's answers have prices of their own. */
    const pricesOf = (times) =>
      deps.read.mockImplementation(async (job) => {
        const by = times[/Answer (\w+)/.exec(JSON.stringify(job))[1]] ?? 1;
        const brands = notes.map((b) => ({ ...b, price: b.price * by }));
        return { brands, usage: null, modelId: 'm' };
      });
    const fresh = () => {
      db.tables.simulation_readings = [];
      db.tables.simulation_predictions = [];
    };

    it('gives a prompt the same result alone and with others', async () => {
      pricesOf({ 3: 40 });
      await go();
      const together = predictions().filter((p) => p.prompt_id === 'p1');
      const other = predictions().find((p) => p.prompt_id === 'p2');
      expect(together[0].audience.personas[0].budget).toBe(150);
      expect(other.audience.personas[0].budget).toBe(6000);
      fresh();
      db.tables.simulation_prompts = [prompt('p1')];
      await go();
      const of = ({ platform, shares, outcomes, range_low, range_high, audience, summary }) => ({
        platform,
        shares,
        outcomes,
        range_low,
        range_high,
        audience,
        summary,
      });
      expect(together).toHaveLength(2);
      expect(predictions().map(of)).toEqual(together.map(of));
    });

    it('stays comparable when new answers have other prices', async () => {
      const { readComparison } = await import('./compare.js');
      await go();
      const [first] = db.tables.simulation_runs;
      first.finished_at = '2026-12-01T00:00:00Z';
      db.tables.simulation_readings = [];
      pricesOf({ 1: 2, 2: 2, 3: 2 });
      await go();
      expect(new Set(predictions().map((p) => p.audience.personas[0].budget))).toEqual(
        new Set([150, 300]),
      );
      // As the columns of the comparison are read.
      predictions().forEach((p, i) =>
        Object.assign(p, {
          id: `x${i}`,
          readers: p.summary.audience,
          workedOut: p.summary.workedOut,
        }),
      );
      expect(predictions().every((p) => p.workedOut)).toBe(true);
      const { results, platforms } = await readComparison({ id: 'b1' }, { db });
      expect(Object.keys(results)).toHaveLength(3);
      expect(Object.values(results)).not.toContain(null);
      expect(platforms).toEqual({});
    });

    it('is none with prices for fewer than three brands, and no price is over it', async () => {
      deps.read.mockResolvedValue({
        brands: notes.map((b, i) => ({ ...b, price: i < 2 ? b.price : null })),
        usage: null,
        modelId: 'm',
      });
      await go();
      for (const { audience: used, summary } of predictions()) {
        expect(used.personas.map((p) => p.budget)).toEqual([null, null]);
        expect(summary.workedOut).toBe(false);
        expect(summary.why.reasons.map((r) => r.key)).not.toContain('over');
      }
    });
  });

  it('takes the same personas for the same, whatever budget the prices give them', async () => {
    const readers = async (times, budgets = {}) => {
      deps.read.mockResolvedValue({
        brands: notes.map((b) => ({ ...b, price: times && b.price * times })),
        usage: null,
        modelId: 'm',
      });
      db.tables.simulation_audiences = [];
      db.tables.simulation_readings = [];
      db.tables.simulation_predictions = [];
      const [a, b] = audience.personas;
      deps.write.mockResolvedValue({
        audience: { ...audience, personas: [{ ...a, budgets }, b] },
        usage: null,
        modelId: 'm',
      });
      await go();
      const [{ summary, audience: used }] = predictions();
      return [summary.audience, used.personas[0].budget];
    };
    const [key, budget] = await readers(1);
    const [dearer, more] = await readers(2);
    const [unpriced, none] = await readers(null);
    expect([budget, more, none]).toEqual([150, 300, null]);
    expect([dearer, unpriced]).toEqual([key, key]);
    // An amount a person gave makes another customer.
    const [given] = await readers(1, { EUR: 150 });
    expect(given).not.toBe(key);
  });

  it('counts the prompts with a result once, and pays for no reading twice', async () => {
    // p1 on two platforms, p2 on one; p3 has no answer.
    db.tables.simulation_prompts.push(prompt('p3'));
    deps.read.mockResolvedValue({
      brands: notes,
      usage: { inputTokens: 1_000_000 },
      modelId: 'claude-haiku-4-5',
    });
    const { row } = await go();
    expect(hold).toHaveBeenLastCalledWith({
      orgId: 'o1',
      brandId: 'b1',
      runId: row.id,
      prompts: 3,
    });
    const [{ costUsd, ...settled }] = deps.settle.mock.lastCall;
    expect(settled).toEqual({ runId: row.id, prompts: 2, own: null });
    expect(costUsd).toBeGreaterThan(1);
    expect((await go()).status).toBe('done');
    expect(deps.read).toHaveBeenCalledTimes(3);
    expect(deps.settle.mock.lastCall[0]).toMatchObject({ prompts: 2, costUsd: 0 });
  });

  it('gives no result when too many answers could not be read', async () => {
    deps.read.mockRejectedValueOnce(new Error('timeout'));
    expect((await go()).row).toMatchObject({ status: 'failed', error: 'provider' });
    expect(predictions()).toEqual([]);
    expect(deps.settle.mock.lastCall[0]).toMatchObject({ prompts: 0 });
  });

  it('says so when there is no answer, or no usable audience', async () => {
    db.tables.prompt_results = [answer('9', 'p1', { created_at: '2026-12-01T03:00:00Z' })];
    expect((await go()).row.error).toBe('no_answers');
    db.tables.simulation_audiences = [];
    deps.write.mockResolvedValue({ audience: null, usage: null, modelId: 'm' });
    expect((await go()).row.error).toBe('no_audience');
  });

  it("reads the latest seven of a prompt, never a replaced, empty or another brand's one", async () => {
    db.tables.prompt_results = [
      ...Array.from({ length: 9 }, (_, i) =>
        answer(`d${i}`, 'p1', { created_at: `2026-12-29T0${i}:00:00Z` }),
      ),
      answer('other', 'p1', { brand_id: 'b2' }),
      answer('empty', 'p2', { response: ' ' }),
    ];
    deps.db = db = memoryDb(db.tables, { replaced: ['d8'] });
    await go();
    expect(predictions()).toHaveLength(1);
    expect(
      predictions()[0]
        .answers.map((a) => a.resultId)
        .sort(),
    ).toEqual(['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7']);
  });

  it('writes nothing once its run was taken for dead', async () => {
    deps.read.mockImplementation(async () => {
      db.tables.simulation_runs[0].status = 'failed';
      return { brands: notes, usage: null, modelId: 'm' };
    });
    expect(await go()).toMatchObject({ status: 'failed', error: 'stopped', predictions: 0 });
    expect(predictions()).toEqual([]);
  });

  it('keeps a code, never the error itself', async () => {
    deps.brandOf = async () => {
      throw new Error('secret words');
    };
    expect((await go()).row.error).toBe('failed');
  });
});

describe('a prompt in two countries', () => {
  const inBoth = (region) => ({ ...prompt('p1'), region });
  beforeEach(() => {
    db.tables.simulation_prompts = [inBoth('DE'), inBoth('TR')];
    db.tables.prompt_results = [
      answer('de', 'p1', { region: 'DE' }),
      answer('tr1', 'p1', { region: 'TR' }),
      answer('tr2', 'p1', { region: 'TR', created_at: '2026-12-28T03:00:00Z' }),
      // Tracked there too, and not picked.
      answer('us', 'p1', { region: 'US' }),
      answer('none', 'p1', { region: null }),
    ];
  });

  it('gives two results, never of each other’s answers, and uses two', async () => {
    const { row } = await go();
    expect(row).toMatchObject({ status: 'done', answers_total: 3 });
    expect(hold.mock.lastCall[0].prompts).toBe(2);
    expect(deps.settle.mock.lastCall[0].prompts).toBe(2);
    expect(
      predictions().map((p) => [p.prompt_id, p.region, p.answers.map((a) => a.resultId).sort()]),
    ).toEqual([
      ['p1', 'DE', ['de']],
      ['p1', 'TR', ['tr1', 'tr2']],
    ]);
  });

  it('takes a budget from the prices of its own country alone', async () => {
    deps.read.mockImplementation(async (job) => ({
      brands: notes.map((b) => ({
        ...b,
        price: b.price * (JSON.stringify(job).includes('Answer tr') ? 40 : 1),
      })),
      usage: null,
      modelId: 'm',
    }));
    await go();
    expect(predictions().map((p) => p.audience.personas[0].budget)).toEqual([150, 6000]);
  });

  it("counts in each country's own money, and uses an amount only where it was given for", async () => {
    const [a, b] = audience.personas;
    deps.write.mockResolvedValue({
      audience: { ...audience, personas: [{ ...a, budgets: { EUR: 500 } }, b] },
      usage: null,
      modelId: 'm',
    });
    await go();
    const asked = deps.read.mock.calls.map(([job]) => job.needs.find((n) => n.kind).currency);
    expect(new Set(asked)).toEqual(new Set(['EUR', 'TRY']));
    const [de, tr] = predictions().map((p) => p.audience);
    expect(de.needs[2].currency).toBe('EUR');
    expect(tr.needs[2].currency).toBe('TRY');
    expect(de.personas.map((p) => p.budget)).toEqual([500, null]);
    // The euros given aren't turned into liras: the place among that country's prices counts.
    expect(tr.personas.map((p) => p.budget)).toEqual([150, null]);
    expect(tr.personas[0]).not.toHaveProperty('budgets');
  });

  it('knows no price written in other money, and says so', async () => {
    deps.read.mockImplementation(async (job) => ({
      brands: notes.map((b) =>
        JSON.stringify(job).includes('Answer tr') ? { ...b, price: null, otherMoney: true } : b,
      ),
      usage: null,
      modelId: 'm',
    }));
    await go();
    expect(predictions().map((p) => p.summary.otherMoney)).toEqual([false, true]);
    expect(predictions()[1].audience.personas[0].budget).toBe(null);
  });

  it('counts none for a country without answers', async () => {
    db.tables.prompt_results = [answer('tr1', 'p1', { region: 'TR' })];
    await go();
    expect(predictions().map((p) => p.region)).toEqual(['TR']);
    expect(deps.settle.mock.lastCall[0].prompts).toBe(1);
  });
});

describe('a run taken up again after its server stopped', () => {
  const again = (run) => {
    const row = db.tables.simulation_runs.find((r) => r.id === run.id);
    row.attempt += 1;
    return { ...run, attempt: row.attempt };
  };

  it('goes on from what was read, keeps one result each and counts its prompts once', async () => {
    const run = await start();
    // The first server stops once its predictions are half made.
    void runSimulation(run, { ...deps, settle: vi.fn(), look: () => new Promise(() => {}) });
    await vi.waitFor(() => expect(db.tables.simulation_readings).toHaveLength(3));
    db.tables.simulation_predictions = [{ id: 'old', run_id: run.id }];
    deps.read.mockClear();
    const result = await runSimulation(again(run), deps);
    expect(result.status).toBe('done');
    expect(deps.read).not.toHaveBeenCalled();
    expect(predictions().filter((p) => p.id === 'old')).toEqual([]);
    expect(predictions()).toHaveLength(3);
    expect(deps.settle).toHaveBeenCalledTimes(1);
    // What the first one cost is in it.
    expect(deps.settle.mock.calls[0][0]).toMatchObject({ prompts: 2 });
    expect(deps.settle.mock.calls[0][0].costUsd).toBeGreaterThanOrEqual(2);
  });

  it('is left alone by the server that lost it: its hold and its row are the other one’s', async () => {
    const run = { ...(await start()) };
    deps.write.mockImplementationOnce(async () => {
      again(run);
      return { audience, usage: null, modelId: 'm' };
    });
    expect(await runSimulation(run, deps)).toMatchObject({ status: 'failed', error: 'stopped' });
    expect(deps.settle).not.toHaveBeenCalled();
    expect(db.tables.simulation_runs[0].status).toBe('running');
  });
});

it('ends as busy, with nothing counted, when its turn never came', async () => {
  deps.read.mockRejectedValue(new ReaderStop('busy'));
  const { status, error } = await go();
  expect([status, error]).toEqual(['failed', 'busy']);
  expect(deps.settle).toHaveBeenCalledWith(expect.objectContaining({ prompts: 0 }));
});
