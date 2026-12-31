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
  expect(found).toEqual({
    runId: 'r2',
    finishedAt: '2026-12-02',
    results: {
      a2: { was: 20, change: 20 },
      b2: { was: 40, change: -20 },
      c2: { was: 20, change: 0 },
      d2: { was: 20, change: 0 },
      e2: { was: 20, change: 0 },
    },
    platforms: {},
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
    expect(found.results.de2).toEqual({ was: 20, change: 40 });
    expect(found.results['r2-grok-web']).toBeNull();
    return [found.results['r2-chatgpt-web'], found.platforms];
  };
  expect(await between({ workedOut: true })).toEqual([
    null,
    { 'r2-chatgpt-web': ['gemini-web', 'grok-web'] },
  ]);
  // With amounts given by a person, or no budget at all, the platforms don't matter.
  expect(await between({ workedOut: false })).toEqual([{ was: 20, change: 40 }, {}]);
});
