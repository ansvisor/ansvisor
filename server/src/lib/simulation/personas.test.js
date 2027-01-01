import { beforeEach, expect, it, vi } from 'vitest';
import { memoryDb } from './memory-db.test-util.js';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
const { forgetCustomers, personaBody, readCustomers, saveCustomers } =
  await import('./personas.js');
const { LEVELS } = await import('./write-audience.js');

const BRAND = { id: 'b1', region: 'DE' };
const NOW = Date.parse('2026-12-30T12:00:00Z');
const needs = [
  { id: 'quiet', label: 'Quiet' },
  { id: 'price', label: 'Price', kind: 'price', currency: 'EUR', period: 'once' },
];
const stored = {
  id: 'careful',
  name: 'Careful',
  description: 'Compares prices.',
  share: 60,
  priorities: { quiet: 2, price: 9 },
  spends: 'little',
  budgets: {},
  mustHave: null,
  readDepth: LEVELS.readDepth.studies,
  aiTrust: LEVELS.aiTrust.low,
  threshold: LEVELS.threshold.hardly,
};
const screen = {
  id: 'careful',
  name: 'Careful',
  description: 'Compares prices.',
  share: 60,
  priorities: { quiet: 2, price: 9 },
  spends: 'little',
  budgets: {},
  mustHave: null,
  reads: 'studies',
  trusts: 'low',
  convinced: 'hardly',
};
const row = (over) => ({
  id: 'a1',
  brand_id: 'b1',
  topic_id: null,
  topics: null,
  needs,
  personas: [stored],
  edited_at: null,
  updated_at: 'v1',
  ...over,
});

let db;
beforeEach(() => {
  db = memoryDb({
    simulation_audiences: [
      row({ id: 'a3', topic_id: 't2', topics: { id: 't2', name: 'Shoes' } }),
      row({ id: 'a2', topic_id: 't1', topics: { id: 't1', name: 'Hats' } }),
      row(),
      row({ id: 'x1', brand_id: 'other' }),
    ],
  });
});
const save = (over = {}, id = 'a1') =>
  saveCustomers(BRAND, id, { personas: [screen], version: 'v1', ...over }, { db, now: NOW });
const kept = (id) => db.tables.simulation_audiences.find((r) => r.id === id);

it("reads the brand's own first, in words instead of the engine's numbers", async () => {
  const all = await readCustomers(BRAND, { db });
  expect(all.map((a) => a.topic?.name ?? null)).toEqual([null, 'Hats', 'Shoes']);
  expect(all[0]).toMatchObject({ personas: [screen], edited: false, version: 'v1' });
  expect(JSON.stringify(all)).not.toMatch(/readDepth|aiTrust|threshold/);
});

it('saves them as the engine takes them, and marks them as changed by a person', async () => {
  const saved = await save({
    personas: [
      { ...screen, reads: 'skims' },
      { ...screen, id: null, name: 'New', mustHave: 'quiet' },
    ],
  });
  const [first, second] = kept('a1').personas;
  expect(first).toEqual({ ...stored, readDepth: LEVELS.readDepth.skims });
  expect(second).toMatchObject({
    name: 'New',
    mustHave: 'quiet',
    id: expect.stringMatching(/.{36}/),
  });
  expect(kept('a1').edited_at).toBe('2026-12-30T12:00:00.000Z');
  expect(saved).toMatchObject({ edited: true, personas: [{ reads: 'skims' }, { name: 'New' }] });
});

it('drops what the needs have no place for', async () => {
  kept('a1').needs = [{ id: 'quiet', label: 'Quiet' }];
  await save({ personas: [{ ...screen, budgets: { EUR: 50 } }] });
  expect(kept('a1').personas[0]).toMatchObject({
    priorities: { quiet: 2 },
    spends: null,
    budgets: {},
  });
});

it('offers the currencies of the countries its prompts are tracked in, the main one first', async () => {
  const prompt = (id, topic_id, regions, brand_id = 'b1') => ({
    id,
    topic_id,
    regions,
    is_active: true,
    prompt_sets: { brand_id },
  });
  db.tables.prompts = [
    prompt('p1', 't1', ['TR', 'US-CA', 'DE', 'FR']),
    prompt('p2', 't2', null),
    prompt('p3', 't1', ['JP'], 'other'),
  ];
  kept('a3').personas = [{ ...stored, budgets: { CHF: 80 } }];
  const [own, hats, shoes] = await readCustomers(BRAND, { db });
  expect(own.currencies).toEqual(['EUR', 'TRY', 'USD']);
  expect(hats.currencies).toEqual(own.currencies);
  // Tracked in no country: the currency it was written with. An amount already given stays in sight.
  expect(shoes.currencies).toEqual(['EUR', 'CHF']);
  const saved = await save({ personas: [{ ...screen, budgets: { EUR: 50, TRY: 2000 } }] });
  expect(saved).toMatchObject({
    currencies: own.currencies,
    personas: [{ budgets: { EUR: 50, TRY: 2000 } }],
  });
});

it.each([
  ['nothing that matters', [{ ...screen, priorities: { quiet: 0, other: 5 } }]],
  ['a must-have that is no need', [{ ...screen, mustHave: 'other' }]],
  ['the same one twice', [screen, screen]],
])('refuses %s', async (_, personas) => {
  await expect(save({ personas })).rejects.toMatchObject({ code: 'invalid', status: 400 });
  expect(kept('a1').edited_at).toBe(null);
});

it('writes over nothing newer than what the person saw', async () => {
  await expect(save({ version: 'v0' })).rejects.toMatchObject({ code: 'changed', status: 409 });
  expect(kept('a1').edited_at).toBe(null);
});

it("neither saves nor forgets another brand's", async () => {
  await expect(save({}, 'x1')).rejects.toMatchObject({ status: 404 });
  await expect(forgetCustomers('b1', 'x1', { db })).rejects.toMatchObject({ status: 404 });
  expect(kept('x1')).toMatchObject({ edited_at: null });
});

it('forgets one audience and leaves the others', async () => {
  await forgetCustomers('b1', 'a2', { db });
  expect(db.tables.simulation_audiences.map((r) => r.id)).toEqual(['a3', 'a1', 'x1']);
});

it('takes only a named customer with a share', () => {
  expect(personaBody.safeParse(screen).success).toBe(true);
  for (const wrong of [
    { name: '  ' },
    { share: 0 },
    { reads: 'all' },
    { budgets: { EUR: -1 } },
    { budgets: { euro: 5 } },
  ])
    expect(personaBody.safeParse({ ...screen, ...wrong }).success).toBe(false);
});
