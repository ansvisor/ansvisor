import { expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
const { readComparison } = await import('./compare.js');
const { memoryDb } = await import('./memory-db.test-util.js');

const run = (id, finished_at, over = {}) => ({
  id,
  brand_id: 'b1',
  status: 'done',
  finished_at,
  ...over,
});
const row = (id, run_id, prompt_id, share, over = {}) => ({
  id,
  run_id,
  brand_id: 'b1',
  prompt_id,
  prompt_text: 'Which?',
  region: 'TR',
  platform: 'chatgpt-web',
  stage: 'bofu',
  shares: { b1: share, c1: 50 },
  range_low: share - 3,
  range_high: share + 3,
  customers: 100,
  engine_version: 1,
  coefficients: { taste: 7.123 },
  readers: 'same',
  ...over,
});
const read = (rows, runs = [run('r1', '2026-12-02'), run('r2', '2026-12-30')]) =>
  readComparison(
    { id: 'b1' },
    { db: memoryDb({ simulation_runs: runs, simulation_predictions: rows }) },
  );

it('says what rose and fell since the run before, and no more than the ranges allow', async () => {
  const found = await read([
    row('a1', 'r1', 'q1', 20),
    row('a2', 'r2', 'q1', 40),
    row('b1', 'r1', 'q2', 40),
    row('b2', 'r2', 'q2', 20),
    // Under five points.
    row('c1', 'r1', 'q3', 20, { range_low: 20, range_high: 20 }),
    row('c2', 'r2', 'q3', 24, { range_low: 24, range_high: 24 }),
    // Ten points, in ranges that meet.
    row('d1', 'r1', 'q4', 20, { range_high: 28 }),
    row('d2', 'r2', 'q4', 30, { range_low: 27 }),
    // No range to tell by.
    row('e1', 'r1', 'q5', 20, { range_low: null, range_high: null }),
    row('e2', 'r2', 'q5', 90),
  ]);
  const then = { finishedAt: '2026-12-02', same: false };
  expect(found).toEqual({
    runId: 'r2',
    results: {
      a2: { ...then, was: 20, change: 20 },
      b2: { ...then, was: 40, change: -20 },
      c2: { ...then, was: 20, change: 0 },
      d2: { ...then, was: 20, change: 0 },
      e2: { ...then, was: 20, change: 0 },
    },
    platforms: {},
    models: [],
  });
  expect(JSON.stringify(found)).not.toContain('7.123');
});

it.each([
  ['prompt', { prompt_id: 'other' }],
  ['country', { region: 'DE' }],
  ['platform', { platform: 'gemini-web' }],
  ['personas', { readers: 'others' }],
  ['number of customers', { customers: 1000 }],
  ['stage', { stage: 'tofu' }],
  ['rules', { engine_version: 0 }],
  ['coefficients', { coefficients: { taste: 1 } }],
])('compares nothing with another %s', async (_what, over) => {
  const { results } = await read([row('a1', 'r1', 'q1', 20, over), row('a2', 'r2', 'q1', 60)]);
  expect(results).toEqual({ a2: null });
});

it('compares nothing another AI model read, and says so', async () => {
  const rows = [row('a1', 'r1', 'q1', 20), row('a2', 'r2', 'q1', 60)];
  const found = await read(rows, [
    run('r1', '2026-12-02'),
    run('r2', '2026-12-30', { reader: 'openai:m' }),
  ]);
  expect(found).toMatchObject({ results: { a2: null }, models: ['a2'] });
});

it('compares the prompt an own model tried first with the run before the try', async () => {
  const at = (hour) => `2026-12-30T${hour}:00:00Z`;
  const reader = 'openai:m';
  const tried = { reader, trial: true, first: 'q1@TR' };
  const main = (over = {}) =>
    run('r3', at('12'), { created_at: at('11'), reader, counted: 'q1@TR', ...over });
  const rows = [
    row('a1', 'r1', 'q1', 20),
    row('b1', 'r1', 'q2', 20),
    row('a2', 'r2', 'q1', 60),
    row('a3', 'r3', 'q1', 60),
    row('b3', 'r3', 'q2', 60),
  ];
  const before = run('r1', '2026-12-02', { reader });
  const was = async (...runs) =>
    Object.values((await read(rows, runs))?.results ?? {}).map((r) => r?.was ?? null);
  expect(await was(before, run('r2', at('10'), tried), main())).toEqual([20, 20]);
  // Tried twice before the rest.
  const again = [...rows, row('a4', 'r4', 'q1', 60)];
  const twice = [before, run('r4', at('09'), tried), run('r2', at('10'), tried), main()];
  expect((await read(again, twice)).results.a3.was).toBe(20);
  // A simulation of its own: over a day before, not taken over, or by another model.
  expect(await was(before, run('r2', '2026-12-29T10:00:00Z', tried), main())).toEqual([60, 20]);
  expect(await was(before, run('r2', at('10'), tried), main({ counted: null }))).toEqual([60, 20]);
  expect(await was(before, run('r2', at('10'), { ...tried, reader: 'openai:n' }), main())).toEqual([
    null,
    20,
  ]);
  // Nothing but the try before it.
  expect(await read(rows, [run('r2', at('10'), tried), main()])).toBeNull();
});

it('needs a finished run before the latest, of the same brand', async () => {
  const latest = run('r2', '2026-12-30');
  expect(await read([], [latest])).toBeNull();
  expect(await read([], [latest, run('r0', '2026-12-01', { status: 'failed' })])).toBeNull();
  expect(await read([], [latest, run('r9', '2026-12-01', { brand_id: 'b2' })])).toBeNull();
});

it('names the platforms read in one run alone, where a budget came from their prices', async () => {
  const both = (runId, share, platforms, over) =>
    platforms.map((platform) =>
      row(`${runId}-${platform}`, runId, 'q1', share, { platform, ...over }),
    );
  const between = async (over) => {
    const found = await read([
      ...both('r1', 20, ['chatgpt-web', 'gemini-web'], over),
      ...both('r2', 60, ['chatgpt-web', 'grok-web'], over),
      // Another country's platforms say nothing of this one.
      row('de1', 'r1', 'q1', 20, { region: 'DE', ...over }),
      row('de2', 'r2', 'q1', 60, { region: 'DE', ...over }),
    ]);
    expect(found.results.de2).toMatchObject({ was: 20, change: 40 });
    expect(found.results['r2-grok-web']).toBeNull();
    return [found.results['r2-chatgpt-web'], found.platforms];
  };
  expect(await between({ workedOut: true })).toEqual([
    null,
    { 'r2-chatgpt-web': ['gemini-web', 'grok-web'] },
  ]);
  // With amounts given by a person, or no budget at all, the platforms don't matter.
  expect(await between({ workedOut: false })).toEqual([
    { was: 20, change: 40, finishedAt: '2026-12-02', same: false },
    {},
  ]);
});

it('calls a result the same only where nothing moved at all', async () => {
  const { results } = await read([
    row('a1', 'r1', 'q1', 20),
    row('a2', 'r2', 'q1', 20),
    row('b1', 'r1', 'q2', 20),
    row('b2', 'r2', 'q2', 20.4),
  ]);
  expect(results.a2).toMatchObject({ change: 0, same: true });
  expect(results.b2).toMatchObject({ change: 0, same: false });
});

it("takes each prompt's own last result, whichever run it was in", async () => {
  const runs = [
    run('r0', '2026-11-20'),
    run('r1', '2026-12-02'),
    run('r2', '2026-12-10'),
    run('r3', '2026-12-30'),
    run('failed', '2026-12-20', { status: 'failed' }),
  ];
  const { results } = await read(
    [
      row('b0', 'r0', 'B', 10),
      row('a1', 'r1', 'A', 20),
      row('b1', 'r1', 'B', 30),
      row('gone1', 'r1', null, 40, { prompt_text: 'Deleted?' }),
      row('other1', 'r1', null, 90, { prompt_text: 'Another?' }),
      // A alone was simulated again; the next one stopped half way.
      row('a2', 'r2', 'A', 50),
      row('bf', 'failed', 'B', 80),
      row('a3', 'r3', 'A', 50),
      row('b3', 'r3', 'B', 60),
      row('gone3', 'r3', null, 40, { prompt_text: 'Deleted?' }),
      row('new3', 'r3', 'C', 60),
    ],
    runs,
  );
  expect(results).toEqual({
    a3: { was: 50, finishedAt: '2026-12-10', change: 0, same: true },
    b3: { was: 30, finishedAt: '2026-12-02', change: 30, same: false },
    gone3: { was: 40, finishedAt: '2026-12-02', change: 0, same: true },
    new3: null,
  });
});

it('weighs the platforms of the run a prompt was last in, not of the one before', async () => {
  const worked = (id, runId, promptId, platform) =>
    row(id, runId, promptId, 20, { platform, workedOut: true });
  const { results, platforms } = await read(
    [
      worked('b1', 'r1', 'B', 'chatgpt-web'),
      worked('b1g', 'r1', 'B', 'gemini-web'),
      worked('a2', 'r2', 'A', 'chatgpt-web'),
      worked('b3', 'r3', 'B', 'chatgpt-web'),
      worked('b3g', 'r3', 'B', 'gemini-web'),
    ],
    [run('r1', '2026-12-02'), run('r2', '2026-12-10'), run('r3', '2026-12-30')],
  );
  expect(results.b3).toMatchObject({ same: true });
  expect(platforms).toEqual({});
});
