import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
const { keepReadings } = await import('./readings.js');
const { answersToRead } = await import('./to-read.js');
const { needsIn } = await import('./money.js');
const { memoryDb } = await import('./memory-db.test-util.js');

const READER = 'openai:m';
const DAYS = { fromDay: '2026-12-24', toDay: '2026-12-30' };
const NEEDS = [
  { id: 'price', label: 'Price', kind: 'price', currency: 'EUR' },
  { id: 'wide', label: 'Wide' },
];
const answer = (id, prompt_id, over = {}) => ({
  id,
  prompt_id,
  brand_id: 'b1',
  region: 'DE',
  platform: 'chatgpt-web',
  created_at: '2026-12-29T10:00:00Z',
  response: `Shop ${id} is wide.`,
  citations: [],
  ...over,
});
const prompt = (id) => ({
  id,
  text: `Which ${id}?`,
  topic_id: null,
  regions: ['DE', 'US'],
  prompt_sets: { brand_id: 'b1' },
});
let db;
beforeEach(() => {
  db = memoryDb({
    prompts: [prompt('p1'), prompt('p2')],
    simulation_audiences: [{ brand_id: 'b1', topic_id: null, needs: NEEDS }],
    prompt_results: [
      answer('a1', 'p1'),
      answer('a2', 'p1', { platform: 'gemini-web' }),
      answer('a3', 'p1', { region: 'US' }),
      answer('a4', 'p2'),
    ],
    simulation_readings: [],
  });
});
/** As a run reads them. */
const readAll = (ids, reader = READER) =>
  keepReadings(
    {
      brand: { id: 'b1', brandName: 'Shop' },
      competitors: [],
      reader,
      answers: db.tables.prompt_results
        .filter((r) => ids.includes(r.id))
        .map((result) => ({
          result,
          question: db.tables.prompts.find((p) => p.id === result.prompt_id).text,
          needs: needsIn(NEEDS, result.region),
        })),
    },
    { db, read: async () => ({ brands: [], usage: null, modelId: 'm' }) },
  );
const left = () => answersToRead(db, { brandId: 'b1', reader: READER, ...DAYS });

it('counts only the answers a run would read, by prompt and platform', async () => {
  expect(await left()).toEqual({});
  await readAll(['a1', 'a2', 'a3']);
  const none = { 'chatgpt-web': 0, 'gemini-web': 0 };
  expect(await left()).toEqual({ 'p1@DE': none, 'p1@US': { 'chatgpt-web': 0 } });
  // Two new ones, and one without any text, which a run passes over.
  db.tables.prompt_results.push(
    answer('a5', 'p1', { created_at: '2026-12-30T10:00:00Z' }),
    answer('a6', 'p1', { platform: 'grok-web' }),
    answer('a7', 'p1', { response: '' }),
  );
  expect((await left())['p1@DE']).toEqual({ ...none, 'chatgpt-web': 1, 'grok-web': 1 });
});

it('takes nothing for read by another model, for other needs or another question', async () => {
  await readAll(['a1'], null);
  expect(await left()).toEqual({});
  await readAll(['a1', 'a4']);
  expect(Object.keys(await left()).sort()).toEqual(['p1@DE', 'p2@DE']);
  db.tables.prompts[0].text = 'Another?';
  expect(Object.keys(await left())).toEqual(['p2@DE']);
  db.tables.simulation_audiences[0].needs = NEEDS.slice(1);
  expect(await left()).toEqual({});
});
