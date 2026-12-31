import { expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
const { predictionRow } = await import('./predictions.js');
const { readHistory } = await import('./history.js');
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
  const db = dbOf({ total: 3, topics: [], rows: [{ times: 2, dates: DATES, ids: ['x1', 'x2'] }] }, [
    row('x1'),
    row('x2', { platform: 'gemini-web' }),
  ]);
  const { rows, next } = await readHistory(BRAND, { search: ' boots ' }, { db });
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ promptId: 'q1', times: 2, dates: DATES });
  expect(rows[0].results.map((r) => [r.platform, r.share, r.rival.name])).toEqual([
    ['chatgpt-web', 0, 'ACME'],
    ['gemini-web', 0, 'ACME'],
  ]);
  expect(rows[0].results[0]).toMatchObject({
    regions: ['TR'],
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
      rows: [
        { times: 1, dates: DATES, ids: ['x1'] },
        { times: 1, dates: DATES, ids: ['x2'] },
      ],
    },
    [row('x1', { prompts: { regions: [], is_active: false } }), row('x2', { brand_id: 'b2' })],
  );
  const { rows, next } = await readHistory(BRAND, {}, { db });
  expect(rows.map((r) => r.promptId)).toEqual([null]);
  expect(next).toBeNull();
});
