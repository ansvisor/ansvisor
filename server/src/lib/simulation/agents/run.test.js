import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryDb } from '../memory-db.test-util.js';

vi.mock('../../../config/supabase.js', () => ({ default: {} }));
vi.mock('../../logger.js', () => {
  const logger = { warn: vi.fn(), error: vi.fn(), info: vi.fn() };
  return { logger, default: logger };
});
const { MOST_WITHOUT_RESULT, checkTasks, pausedUntil, readAgentRun, runAgents, startAgents } =
  await import('./run.js');
const { AgentStop } = await import('./stop.js');
const { ReaderStop } = await import('../reader-stop.js');

const NOW = Date.parse('2027-01-01T12:00:00Z');
const BRAND = { id: 'b1', language: 'tr', region: 'TR-34' };
const TASK = { promptId: 'p1', kind: 'choose', text: 'Find boots.' };
const OWN = { id: 'b1', own: true, name: 'Us', places: [1], facts: { fits: true, price: 10 } };
const RIVAL = { id: 'r1', name: 'Rival', places: [2], facts: { fits: true, price: 20 } };
const came = (over) => ({
  found: true,
  reason: null,
  research: { searches: [{ query: 'q', results: [] }], candidates: [OWN, RIVAL] },
  ...over,
});
const NONE = came({
  found: false,
  reason: 'no_offer',
  research: { searches: [{ query: 'q', results: [] }], candidates: [] },
});
const SEARCH_DOWN = came({
  found: false,
  reason: 'no_results',
  research: { searches: [{ query: 'q', results: null }], candidates: [] },
});

let db;
let start;
let run;
beforeEach(() => {
  const prompt = (id, brand, active = true) => ({
    id,
    text: `Question ${id}?`,
    is_active: active,
    prompt_sets: { brand_id: brand },
  });
  db = memoryDb({
    prompts: [prompt('p1', 'b1'), prompt('p2', 'b1', false), prompt('px', 'other')],
  });
  start = {
    db,
    now: NOW,
    hold: vi.fn(async () => true),
    settle: vi.fn(),
    choose: vi.fn(async () => null),
    searchable: () => true,
    modelOf: () => 'm',
    access: vi.fn(async () => null),
  };
  run = {
    db,
    now: () => NOW,
    settle: vi.fn(),
    readerOf: vi.fn(async () => ({ used: () => null, save: vi.fn(), told: vi.fn() })),
    brandOf: async () => ({
      orgId: 'o1',
      brand: { id: 'b1', brandName: 'Us', domains: [] },
      competitors: [],
    }),
    research: vi.fn(async ({ tasks }) => tasks.map(() => came())),
  };
});
const begin = (tasks = [TASK]) =>
  startAgents({ orgId: 'o1', brand: BRAND, userId: 'u1', tasks }, start);
const many = (n) => Array.from({ length: n }, (_, i) => ({ ...TASK, text: `Task ${i}` }));
const kept = () => db.tables.simulation_agent_runs[0];

describe('checkTasks', () => {
  it('keeps the country and language of the brand, and a question without conditions', async () => {
    const [choose, inform] = await checkTasks(
      BRAND,
      [
        { ...TASK, goal: 'buy', budget: 3000, place: ' Izmir ' },
        { kind: 'inform', text: 'How?', goal: 'buy', budget: 5 },
      ],
      { db },
    );
    expect(choose).toEqual({
      promptId: 'p1',
      kind: 'choose',
      text: 'Find boots.',
      country: 'TR',
      language: 'tr',
      goal: 'buy',
      conditions: { budget: 3000, days: null },
      place: 'Izmir',
    });
    expect(inform).toEqual({
      promptId: null,
      kind: 'inform',
      text: 'How?',
      country: 'TR',
      language: 'tr',
    });
  });

  it.each([
    ['another brand’s prompt', [{ ...TASK, promptId: 'px' }]],
    ['a prompt no longer tracked', [{ ...TASK, promptId: 'p2' }]],
    ['no task', []],
    ['an empty task', [{ ...TASK, text: '  ' }]],
    ['too many', many(26)],
  ])('refuses %s', async (_what, tasks) => {
    await expect(checkTasks(BRAND, tasks, { db })).rejects.toMatchObject({
      code: 'invalid',
      status: 400,
    });
  });
});

describe('startAgents', () => {
  it('holds one for each task and keeps the behaviours that are on', async () => {
    await begin(many(3));
    expect(start.hold).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: 'o1', brandId: 'b1', prompts: 3 }),
    );
    expect(kept()).toMatchObject({ status: 'waiting', tasks_total: 3, requested_by: 'u1' });
    expect(kept().rules_version).toBeGreaterThan(0);
    expect(kept().setup.behaviours.choose.map((b) => b.id)).toEqual([
      'cheapest',
      'fastest',
      'features',
      'trust',
    ]);
    expect(kept().setup).not.toHaveProperty('reader');
  });

  it('refuses when fewer are left, and gives the hold back when one is under way', async () => {
    start.hold.mockResolvedValueOnce(false);
    await expect(begin()).rejects.toMatchObject({ code: 'limit', status: 403 });
    // Another start gets in between.
    start.hold.mockImplementationOnce(async () => {
      db.tables.simulation_agent_runs.push({ brand_id: 'b1', status: 'waiting' });
      return true;
    });
    await expect(begin()).rejects.toMatchObject({ code: 'running' });
    expect(start.settle).toHaveBeenCalledWith({ runId: expect.any(String), prompts: 0 });
  });

  it('holds nothing where no search is set up, or the own key can’t be used', async () => {
    start.searchable = () => false;
    await expect(begin()).rejects.toMatchObject({ code: 'search' });
    start.searchable = () => true;
    start.choose.mockRejectedValue(Object.assign(new Error('no'), { code: 'own_key' }));
    await expect(begin()).rejects.toMatchObject({ code: 'own_key' });
    expect(start.hold).not.toHaveBeenCalled();
  });

  it('caps the tasks without a result a day, for the workspace', async () => {
    const used = (organization_id, hours, without_result) => ({
      organization_id,
      used_at: new Date(NOW - hours * 3_600_000).toISOString(),
      without_result,
    });
    db.tables.simulation_usage = [
      used('o1', 2, MOST_WITHOUT_RESULT - 1),
      used('o1', 30, 40),
      used('o2', 2, 40),
    ];
    await expect(begin(many(2))).rejects.toMatchObject({ code: 'daily_limit', status: 429 });
    await expect(begin()).resolves.toBeTruthy();
  });

  it('says one is under way before it counts what is left', async () => {
    await begin();
    start.hold.mockClear().mockResolvedValue(false);
    await expect(begin()).rejects.toMatchObject({ code: 'running' });
    expect(start.hold).not.toHaveBeenCalled();
  });

  it('caps them in 30 days by the allowance, and counts no run that failed', async () => {
    const days = (n) => new Date(NOW - n * 86_400_000).toISOString();
    const had = (run_id, ago, without_result) => ({
      run_id,
      organization_id: 'o1',
      used_at: days(ago),
      without_result,
    });
    const runs = { a: 'done', b: 'failed', c: 'done', old: 'done' };
    db.tables.simulation_agent_runs = Object.entries(runs).map(([id, status]) => ({
      id,
      brand_id: 'b2',
      status,
    }));
    db.tables.simulation_usage = [
      had('a', 20, 4),
      had('b', 5, 30),
      had('c', 2, 6),
      had('old', 31, 30),
    ];
    const until = (limit) =>
      pausedUntil('o1', { db, now: NOW, access: async () => limit && { limit } });
    // At least 10, however small the allowance: 6 + 4 reach it until the 4 are 30 days old.
    expect(await until(5)).toBe(days(-10));
    expect(await until(50)).toBeNull();
    expect(await until(null)).toBeNull();
    start.access = async () => ({ limit: 10 });
    await expect(begin()).rejects.toMatchObject({ code: 'monthly_limit', status: 429 });
    // Not reached yet: a start may go past it.
    db.tables.simulation_usage[0].without_result = 3;
    await expect(begin(many(8))).resolves.toBeTruthy();
  });

  it('goes on after a run that fell silent', async () => {
    await begin();
    kept().beat_at = new Date(NOW - 11 * 60_000).toISOString();
    await begin();
    expect(kept()).toMatchObject({ status: 'failed', error: 'stopped' });
  });
});

describe('runAgents', () => {
  it('makes 100 tries of each task, and counts only those with a result', async () => {
    run.research.mockResolvedValueOnce([came(), NONE, came()]);
    const made = await begin(many(3));
    expect(await runAgents(made, run)).toEqual({ status: 'done', results: 2 });
    const rows = db.tables.simulation_agent_results;
    expect(rows.map((r) => [r.position, r.found, r.reason])).toEqual([
      [0, true, null],
      [1, false, 'no_offer'],
      [2, true, null],
    ]);
    expect(rows[0].outcome.tries).toBe(100);
    expect(rows[1].outcome).toEqual({});
    expect(run.settle).toHaveBeenCalledWith(
      expect.objectContaining({ prompts: 2, withoutResult: 1 }),
    );
    expect(kept()).toMatchObject({ status: 'done', tasks_done: 3 });
  });

  it('gives the same result for the same facts', async () => {
    for (let i = 0; i < 2; i += 1) await runAgents(await begin(), run);
    const [first, second] = db.tables.simulation_agent_results;
    expect(second.outcome).toEqual(first.outcome);
  });

  it('researches four tasks at a time, a question without the wishes', async () => {
    db.tables.simulation_agent_behaviours = [
      { id: 'w1', brand_id: 'b1', name: 'Local', priorities: ['price'], decides: 'compare' },
    ].map((b) => ({ ...b, wish: 'Made locally' }));
    db.tables.simulation_agent_settings = [
      { brand_id: 'b1', choose_behaviours: ['w1'], inform_behaviours: ['short'] },
    ];
    const made = await begin([...many(4), { kind: 'inform', text: 'How?' }]);
    await runAgents(made, run);
    const [first, second] = run.research.mock.calls.map(([input]) => input.tasks);
    expect(first).toHaveLength(4);
    expect(first[0].wishes).toEqual([{ id: 'w1', text: 'Made locally' }]);
    expect(second[0]).not.toHaveProperty('wishes');
  });

  it('stops with no result when not one search comes back, and uses nothing', async () => {
    run.research.mockResolvedValueOnce([SEARCH_DOWN]);
    expect(await runAgents(await begin(), run)).toMatchObject({ error: 'search' });
    expect(kept()).toMatchObject({ status: 'failed', error: 'search' });
    expect(run.settle).toHaveBeenCalledWith(expect.objectContaining({ prompts: 0 }));
  });

  it('counts what was researched before it failed to the day, not to the month', async () => {
    run.research
      .mockResolvedValueOnce(many(4).map(() => came()))
      .mockRejectedValueOnce(new AgentStop('provider'));
    expect(await runAgents(await begin(many(6)), run)).toMatchObject({ error: 'provider' });
    expect(run.settle).toHaveBeenCalledWith(
      expect.objectContaining({ prompts: 0, withoutResult: 4 }),
    );
  });

  it('asks everything on the own key, and tells the Admins when that fails', async () => {
    const agent = { modelId: 'own', call: vi.fn() };
    const told = vi.fn();
    const used = () => ({ own_usd: 0.02 });
    run.readerOf.mockResolvedValue({ agent, used, save: vi.fn(), told });
    run.research.mockImplementationOnce(async (_input, { how, onUsage }) => {
      expect(how).toBe(agent);
      onUsage({ inputTokens: 1e6, outputTokens: 0 }, 'own');
      throw new ReaderStop('own_key');
    });
    expect(await runAgents(await begin(), run)).toMatchObject({ error: 'own_key' });
    expect(told).toHaveBeenCalled();
    expect(run.settle).toHaveBeenCalledWith(
      expect.objectContaining({ costUsd: 0, own: { own_usd: 0.02 } }),
    );
  });

  it('keeps no words of an unknown failure', async () => {
    run.research.mockRejectedValueOnce(new Error('secret words'));
    await runAgents(await begin(), run);
    expect(kept().error).toBe('failed');
  });

  it('forgets the pages of days gone by', async () => {
    const page = (brand_id, day) => ({ brand_id, day });
    db.tables.simulation_agent_pages = [
      page('b1', '2027-01-01'),
      page('b1', '2026-12-20'),
      page('b2', '2026-12-20'),
    ];
    await runAgents(await begin(), run);
    expect(db.tables.simulation_agent_pages).toEqual([
      page('b1', '2027-01-01'),
      page('b2', '2026-12-20'),
    ]);
  });
});

it('shows a run that fell silent as stopped', async () => {
  expect(await readAgentRun('b1', { db, now: NOW })).toBeNull();
  await begin();
  expect(await readAgentRun('b1', { db, now: NOW })).toMatchObject({ status: 'waiting' });
  const later = NOW + 11 * 60_000;
  expect(await readAgentRun('b1', { db, now: later })).toMatchObject({
    status: 'failed',
    error: 'stopped',
  });
});

it('goes on after its server stopped with the tasks that have no result yet', async () => {
  const made = await begin(many(6));
  const stops = { ...run, settle: vi.fn() };
  let calls = 0;
  stops.research = vi.fn(({ tasks }) =>
    (calls += 1) === 1 ? Promise.resolve(tasks.map(() => came())) : new Promise(() => {}),
  );
  void runAgents(made, stops);
  await vi.waitFor(() => expect(calls).toBe(2));
  kept().attempt = 1;
  expect(await runAgents({ ...made, attempt: 1 }, run)).toMatchObject({
    status: 'done',
    results: 6,
  });
  expect(run.research.mock.calls[0][0].tasks.map((t) => t.text)).toEqual(['Task 4', 'Task 5']);
  expect(db.tables.simulation_agent_results.map((r) => r.position)).toEqual([0, 1, 2, 3, 4, 5]);
  expect(run.settle).toHaveBeenCalledTimes(1);
  expect(run.settle.mock.calls[0][0]).toMatchObject({ prompts: 6, withoutResult: 0 });
});
