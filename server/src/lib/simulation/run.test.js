import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryDb } from './memory-db.test-util.js';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
vi.mock('../logger.js', () => {
  const logger = { warn: vi.fn(), error: vi.fn(), info: vi.fn() };
  return { logger, default: logger };
});
vi.mock('../plan-guard.js', () => ({
  PlanLimitError: class PlanLimitError extends Error {},
  reserveAiBudget: vi.fn(),
}));
const { PlanLimitError } = await import('../plan-guard.js');
const { runSimulation, startSimulation } = await import('./run.js');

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
  budget: null,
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
let meters;
let deps;
const prompt = (id, over = {}) => ({
  prompt_id: id,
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
  meters = [];
  deps = {
    db,
    reserve: vi.fn(async () => {
      const meter = { charge: vi.fn(), release: vi.fn() };
      meters.push(meter);
      return meter;
    }),
    read: vi.fn(async () => ({ brands: notes, usage: { inputTokens: 1 }, modelId: 'm' })),
    write: vi.fn(async () => ({ audience, usage: { inputTokens: 1 }, modelId: 'm' })),
    open: vi.fn(async () => new Map()),
    brandOf: async () => ({
      brand: { id: 'b1', name: 'Acme', brandName: 'Acme', organization_id: 'o1', language: 'en' },
      competitors: [],
    }),
  };
});
const startWith = (input) =>
  startSimulation({ brandId: 'b1', userId: 'u1', ...input }, { db, now: NOW });
const start = (over = {}) =>
  startSimulation({ brandId: 'b1', userId: 'u1' }, { db, now: NOW, ...over });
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
      prompts: ['p3', 'px'],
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
    deps.open.mockResolvedValue(new Map([[url, 'gone']]));
    await go();
    expect(deps.open).toHaveBeenCalledWith([{ url, answers: 1 }], ['acme.example']);
    const [first] = predictions();
    expect(first.answers[0].pages).toEqual(['https://acme.example/boots']);
    expect(first.summary.pages).toEqual([{ url, answers: 1, state: 'gone' }]);
  });

  it("takes a persona's budget from the answers' prices", async () => {
    await go();
    expect(predictions()[0].audience.personas.map((p) => p.budget)).toEqual([150, null]);
  });

  it('holds and charges every model call, and pays for nothing twice', async () => {
    await go();
    // One audience and three answers.
    expect(deps.reserve).toHaveBeenCalledTimes(4);
    expect(deps.reserve.mock.calls[0]).toEqual([
      'o1',
      expect.objectContaining({ feature: 'simulation', userId: 'u1' }),
    ]);
    for (const m of meters) {
      expect(m.charge).toHaveBeenCalledTimes(1);
      expect(m.release).toHaveBeenCalledTimes(1);
    }
    expect((await go()).status).toBe('done');
    expect(deps.reserve).toHaveBeenCalledTimes(4);
    expect(predictions()).toHaveLength(6);
  });

  it('gives no half result when the AI budget is spent, and goes on from there', async () => {
    deps.reserve.mockImplementation(async () => {
      if (meters.length === 2) throw new PlanLimitError('spent');
      meters.push({ charge: vi.fn(), release: vi.fn() });
      return meters.at(-1);
    });
    expect((await go()).row).toMatchObject({ status: 'failed', error: 'ai_budget' });
    expect(predictions()).toEqual([]);
    expect(deps.read).toHaveBeenCalledTimes(1);

    deps.reserve.mockResolvedValue({ charge: vi.fn(), release: vi.fn() });
    expect((await go()).status).toBe('done');
    expect(deps.read).toHaveBeenCalledTimes(3);
  });

  it('gives no result when too many answers could not be read', async () => {
    deps.read.mockRejectedValueOnce(new Error('timeout'));
    expect((await go()).row).toMatchObject({ status: 'failed', error: 'provider' });
    expect(predictions()).toEqual([]);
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
