import { expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
const { predictionRow } = await import('./predictions.js');
const { readHistory, readTriedPrompts } = await import('./history.js');
const { memoryDb } = await import('./memory-db.test-util.js');

const BRAND = { id: 'b1', name: 'Our Shop' };
const NEEDS = [{ id: 'dry', label: 'Stays dry' }];
const persona = {
  id: 'p',
  name: 'Hiker',
  share: 1,
  priorities: { dry: 3 },
  budget: null,
  mustHave: null,
  readDepth: 1,
  aiTrust: 0.3,
  threshold: 30,
};
const row = (id, over = {}) => ({
  ...predictionRow({
    run: { id: 'r1', brand_id: 'b1' },
    prompt: { id: 'q1', text: 'Dry boots?', topic_id: null },
    region: 'TR',
    platform: 'chatgpt-web',
    stage: 'bofu',
    answers: [
      {
        resultId: 'a',
        answeredAt: 'x',
        brands: [
          {
            id: 'name:acme',
            name: 'ACME',
            tell: 'best',
            from: 0,
            price: null,
            facts: { dry: true },
          },
        ],
      },
    ],
    audience: { needs: NEEDS, personas: [persona] },
    customers: 100,
  }),
  id,
  needs: NEEDS,
  topics: null,
  prompts: { regions: ['TR'], tags: ['x'], is_active: true },
  ...over,
});
const dbOf = (page, predictions) => {
  const db = memoryDb({ simulation_predictions: predictions, competitors: [] }, { replaced: page });
  return { ...db, rpc: vi.fn(db.rpc) };
};
const DATES = ['2026-12-30T10:00:00Z', '2026-12-20T10:00:00Z'];

it('has each prompt once, with its latest results and every date', async () => {
  const db = dbOf(
    {
      total: 3,
      topics: [],
      regions: ['TR'],
      rows: [{ times: 2, dates: DATES, ids: ['x1', 'x2'] }],
    },
    [row('x1'), row('x2', { platform: 'gemini-web' })],
  );
  const { rows, next } = await readHistory(BRAND, { search: ' boots ' }, { db });
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ promptId: 'q1', again: 'q1@TR', times: 2, dates: DATES });
  expect(rows[0].results.map((r) => [r.platform, r.share, r.rival.name])).toEqual([
    ['chatgpt-web', 0, 'ACME'],
    ['gemini-web', 0, 'ACME'],
  ]);
  expect(rows[0].results[0]).toMatchObject({
    region: 'TR',
    // One country, one of its kind: nothing to tell it from.
    regions: [],
    tags: ['x'],
    reason: { key: 'absent' },
  });
  expect(next).toBe(1);
  expect(db.rpc.mock.calls[0][1]).toMatchObject({ p_brand_id: 'b1', p_search: 'boots' });
});

it('marks a prompt no longer tracked, and never reads another brand’s', async () => {
  const db = dbOf(
    {
      total: 2,
      topics: [],
      regions: [''],
      rows: [
        { times: 1, dates: DATES, ids: ['x1'] },
        { times: 1, dates: DATES, ids: ['x2'] },
      ],
    },
    [row('x1', { prompts: { regions: [], is_active: false } }), row('x2', { brand_id: 'b2' })],
  );
  const { rows, next } = await readHistory(BRAND, {}, { db });
  expect(rows.map((r) => [r.promptId, r.again])).toEqual([[null, null]]);
  expect(next).toBeNull();
});

it('names the country where a prompt or the list has more than one, and runs it again there alone', async () => {
  const both = { regions: ['DE', 'TR'], tags: [], is_active: true };
  const page = (regions) => ({
    total: 2,
    topics: [],
    regions,
    rows: [
      { times: 1, dates: DATES, ids: ['x1'] },
      { times: 1, dates: DATES, ids: ['x2'] },
    ],
  });
  const rowsOf = async (regions, rows) =>
    (await readHistory(BRAND, {}, { db: dbOf(page(regions), rows) })).rows.map((r) => [
      r.again,
      r.results[0].regions,
    ]);
  expect(
    await rowsOf(['DE', 'TR'], [row('x1', { region: 'DE' }), row('x2', { prompt_id: 'q2' })]),
  ).toEqual([
    // No longer tracked in Germany.
    [null, ['DE']],
    ['q2@TR', ['TR']],
  ]);
  expect(await rowsOf(['TR'], [row('x1', { prompts: both }), row('x2')])).toEqual([
    ['q1@TR', ['TR']],
    ['q1@TR', []],
  ]);
});

it('names the countries of the prompts to switch between by the same rule', async () => {
  const tried = (regions) => regions.map((region) => ({ key: region, region, regions: [region] }));
  const read = (list) => readTriedPrompts(BRAND, { db: dbOf(list, []) });
  expect((await read(tried(['TR', 'TR']))).map((p) => p.regions)).toEqual([[], []]);
  expect((await read(tried(['TR', '']))).map((p) => p.regions)).toEqual([['TR'], []]);
});

it("opens on the brand's own country, each country in its order", async () => {
  const list = ['DE', 'US-CA', 'TR', 'US'].map((region) => ({ key: region, region, regions: [] }));
  const read = async (region) =>
    (await readTriedPrompts({ ...BRAND, region }, { db: dbOf(list, []) })).map((p) => p.region);
  expect(await read('US')).toEqual(['US-CA', 'US', 'DE', 'TR']);
  expect(await read(null)).toEqual(['DE', 'US-CA', 'TR', 'US']);
});
