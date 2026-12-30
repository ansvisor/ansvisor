import { expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
const { memoryDb } = await import('./memory-db.test-util.js');
const { predictionRow } = await import('./predictions.js');
const { TRIES_MAX, deleteTry, readTries, saveTry } = await import('./tries.js');
const { readWhatIf } = await import('./what-if.js');

const BRAND = { id: 'b1' };
const NEEDS = [{ id: 'fit', label: 'Fits wide feet' }];
const PERSONA = {
  id: 'p',
  share: 1,
  priorities: { fit: 3 },
  budget: null,
  mustHave: null,
  readDepth: 0.6,
  aiTrust: 0.3,
  threshold: 45,
};
const named = (id, tell, from) => ({ id, own: id === 'b1', tell, from, link: false, facts: {} });
const make = (tries = []) =>
  memoryDb({
    simulation_tries: tries,
    simulation_predictions: [
      {
        ...predictionRow({
          run: { id: 'r1', brand_id: 'b1' },
          prompt: { id: 'q1', text: 'Which?', topic_id: null },
          platform: 'chatgpt-web',
          stage: 'bofu',
          answers: [
            {
              resultId: 'a',
              answeredAt: 'x',
              brands: [named('c1', 'best', 0.1), named('b1', 'mentioned', 0.8)],
            },
          ],
          audience: { needs: NEEDS, personas: [PERSONA], choice: 'buy' },
          customers: 100,
        }),
        id: 'x1',
      },
    ],
  });
const save = (db, choice, id = 'x1', brand = BRAND) =>
  saveTry(brand, id, { price: null, ...choice }, { userId: 'u1', db });

it('keeps what the rules gave, not what was sent', async () => {
  const db = make();
  const saved = await save(db, { on: ['need:fit', 'recommend', 'made-up'], price: 5 });
  const played = await readWhatIf(BRAND, 'x1', { on: ['recommend', 'need:fit'] }, { db });
  expect(saved).toMatchObject({ on: ['recommend', 'need:fit'], price: null, after: played.after });
  expect(db.tables.simulation_tries[0]).toMatchObject({ brand_id: 'b1', created_by: 'u1' });
  expect((await readTries('b1', ['x1'], { db })).get('x1')).toEqual([saved]);
  expect((await readTries('b2', ['x1'], { db })).get('x1')).toEqual([]);
});

it('keeps the same try once, whatever the order of its changes', async () => {
  const db = make();
  const first = await save(db, { on: ['recommend', 'need:fit'] });
  expect(await save(db, { on: ['need:fit', 'recommend'] })).toEqual(first);
  expect(db.tables.simulation_tries).toHaveLength(1);
});

it.each([
  ['nothing changed', { on: ['made-up'] }, 'x1', BRAND, 'invalid'],
  ["another brand's prediction", { on: ['recommend'] }, 'x1', { id: 'b2' }, 'not_found'],
])('refuses %s', async (_, choice, id, brand, code) => {
  const db = make();
  await expect(save(db, choice, id, brand)).rejects.toMatchObject({ code });
  expect(db.tables.simulation_tries).toHaveLength(0);
});

it('stops at the most one prediction keeps', async () => {
  const other = (i) => ({ id: `t${i}`, brand_id: 'b1', prediction_id: 'x1', choice_key: `${i}` });
  const db = make(Array.from({ length: TRIES_MAX }, (_, i) => other(i)));
  await expect(save(db, { on: ['recommend'] })).rejects.toMatchObject({ code: 'full' });
});

it("takes away the brand's own try only", async () => {
  const db = make();
  const { id } = await save(db, { on: ['recommend'] });
  await expect(deleteTry('b2', id, { db })).rejects.toMatchObject({ code: 'not_found' });
  await deleteTry('b1', id, { db });
  expect(db.tables.simulation_tries).toHaveLength(0);
});
