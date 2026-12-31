import { expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
const { readJourney } = await import('./journey.js');
const { memoryDb } = await import('./memory-db.test-util.js');

const BRAND = { id: 'b1', name: 'Our Shop', language: 'en' };
const row = (id, prompt_id, stage, shares, over = {}) => ({
  id,
  brand_id: 'b1',
  prompt_id,
  stage,
  shares,
  summary: { names: { 'name:acme': 'ACME' } },
  ...over,
});
const dbOf = (tried, rows) => {
  const db = memoryDb({ simulation_predictions: rows, competitors: [] }, { replaced: tried });
  return { ...db, rpc: vi.fn(db.rpc) };
};

it('puts each question in a step by its words, and one that tells nothing under compare', async () => {
  const db = dbOf([], []);
  const texts = ['How to waterproof boots?', 'Best winter boots?', 'Acme vs Other', 'Winter boots'];
  expect(await readJourney(BRAND, { texts, prompts: [], region: '' }, { db })).toEqual({
    steps: ['learn', 'choose', 'compare', 'compare'],
    results: {},
    averages: [],
  });
  expect(db.rpc).not.toHaveBeenCalled();
});

it('averages the latest results by question and by stage, the brand’s own prompts only', async () => {
  const db = dbOf(
    [
      { promptId: 'q1', region: 'TR', platforms: { 'chatgpt-web': 'x1', 'gemini-web': 'x2' } },
      { promptId: 'q2', region: 'TR', platforms: { 'chatgpt-web': 'x3' } },
      // The same question's result in another country.
      { promptId: 'q2', region: 'DE', platforms: { 'chatgpt-web': 'x5' } },
      { promptId: 'other', region: 'TR', platforms: { 'chatgpt-web': 'x4' } },
    ],
    [
      row('x1', 'q1', 'bofu', { b1: 10, 'name:acme': 60 }),
      row('x2', 'q1', 'bofu', { b1: 30, 'name:acme': 20 }),
      row('x3', 'q2', 'bofu', { b1: 80 }),
      row('x5', 'q2', 'bofu', { b1: 0 }),
      row('x4', 'other', 'bofu', { b1: 100 }),
    ],
  );
  const { results, averages } = await readJourney(
    BRAND,
    { texts: [], prompts: ['q1', 'q2', 'gone'], region: 'TR' },
    { db },
  );
  expect(results).toEqual({
    q1: { stage: 'bofu', share: 20, rival: { name: 'ACME', share: 40 } },
    q2: { stage: 'bofu', share: 80, rival: null },
  });
  expect(averages).toHaveLength(1);
  expect(averages[0]).toMatchObject({ stage: 'bofu', share: 40, questions: 2 });
  expect(averages[0].rival.share).toBeCloseTo(80 / 3);
});
