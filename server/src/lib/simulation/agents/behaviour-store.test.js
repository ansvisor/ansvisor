import { beforeEach, expect, it, vi } from 'vitest';
import { memoryDb } from '../memory-db.test-util.js';

vi.mock('../../../config/supabase.js', () => ({ default: {} }));
const { MOST_OWN, addBehaviour, behavioursOn, deleteBehaviour, readBehaviours, saveChosen } =
  await import('./behaviour-store.js');

const WHO = { brandId: 'b1', userId: 'u1' };
const LOCAL = { name: 'Local', priorities: ['price', 'price'], decides: 'strict', wish: 'Local' };
let db;
beforeEach(() => {
  db = memoryDb({
    simulation_agent_behaviours: [
      { id: 'x1', brand_id: 'b2', name: 'Theirs', priorities: ['price'], decides: 'first' },
    ],
  });
});

it('has the first ones on until the brand chooses', async () => {
  expect(await readBehaviours('b1', { db })).toMatchObject({
    choose: ['cheapest', 'fastest', 'features', 'trust'],
    inform: ['short', 'steps', 'expert', 'visual'],
    own: [],
  });
});

it('keeps an own one with its wish, each priority once', async () => {
  const { id } = await addBehaviour(WHO, LOCAL, { db });
  await saveChosen('b1', { choose: ['first', id], inform: ['short'] }, { db });
  const on = await behavioursOn('b1', { db });
  expect(on.choose[1]).toEqual({
    id,
    name: 'Local',
    priorities: ['price'],
    decides: 'strict',
    wish: true,
    wishText: 'Local',
  });
  expect(on.inform.map((b) => b.id)).toEqual(['short']);
});

it('refuses none, one it doesn’t know, and another brand’s', async () => {
  for (const choose of [[], ['nope'], ['x1'], ['short']])
    await expect(saveChosen('b1', { choose, inform: ['short'] }, { db })).rejects.toMatchObject({
      code: 'invalid',
    });
});

it('leaves out one that was deleted, and never deletes another brand’s', async () => {
  const { id } = await addBehaviour(WHO, LOCAL, { db });
  await saveChosen('b1', { choose: [id], inform: ['short'] }, { db });
  await deleteBehaviour('b1', id, { db });
  await deleteBehaviour('b1', 'x1', { db });
  expect((await readBehaviours('b1', { db })).choose).toHaveLength(4);
  expect(db.tables.simulation_agent_behaviours).toHaveLength(1);
});

it('keeps ten at most', async () => {
  for (let i = 0; i < MOST_OWN; i += 1) await addBehaviour(WHO, LOCAL, { db });
  await expect(addBehaviour(WHO, LOCAL, { db })).rejects.toMatchObject({ code: 'full' });
});
