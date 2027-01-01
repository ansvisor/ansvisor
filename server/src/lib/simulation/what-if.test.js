import { describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
const { COEFFICIENTS } = await import('./engine.js');
const { memoryDb } = await import('./memory-db.test-util.js');
const { predictionRow } = await import('./predictions.js');
const { readWhatIf } = await import('./what-if.js');

const NEEDS = [
  { id: 'fit', label: 'Fits wide feet' },
  { id: 'price', label: 'Price', kind: 'price', currency: 'EUR' },
];
const PERSONA = {
  id: 'p',
  share: 1,
  priorities: { fit: 3, price: 2 },
  budget: 100,
  mustHave: null,
  readDepth: 0.6,
  aiTrust: 0.3,
  threshold: 45,
};
const brand = (id, over = {}) => ({
  id,
  own: id === 'b1',
  tell: 'recommended',
  from: 0.1,
  link: false,
  price: 80,
  facts: { fit: true },
  ...over,
});
const rival = brand('c1');
/** The brand as answers often have it: named late, and little said. */
const weak = brand('b1', { tell: 'mentioned', from: 0.8, price: null, facts: {} });

const ask = (answers, choice, { brandId = 'b1', needs = NEEDS, ...over } = {}) => {
  const run = { id: 'r1', brand_id: 'b1' };
  const row = predictionRow(
    {
      run,
      prompt: { id: 'q1', text: 'Which?', topic_id: null },
      platform: 'chatgpt-web',
      stage: 'bofu',
      answers: answers.map((brands, i) => ({ resultId: `a${i}`, answeredAt: 'x', brands })),
      audience: { needs, personas: [PERSONA], choice: 'buy' },
      customers: 100,
    },
    { ...COEFFICIENTS, taste: 7.123 },
  );
  const db = memoryDb({ simulation_predictions: [{ ...row, id: 'x1', ...over }] });
  return readWhatIf({ id: brandId }, 'x1', choice, { db });
};
const ids = (found) => found.options.map((o) => o.id);

describe('readWhatIf', () => {
  it('starts from the result itself, with what each change would add', async () => {
    const found = await ask([[rival, weak]]);
    expect(found.after).toBeNull();
    expect(ids(found)).toEqual(['recommend', 'first', 'need:fit']);
    expect(found.options.every((o) => !o.on)).toBe(true);
    expect(found.priceEffect).toBeNull();
    expect(JSON.stringify(found)).not.toContain('7.123');
  });

  it('judges a price against the budget of the real answers, never one moved by the try', async () => {
    const answers = [[rival, brand('c2', { price: 90 }), brand('b1', { price: 100 })]];
    const askWith = (budget, more = {}) =>
      ask(
        answers,
        { price: 400 },
        { audience: { needs: NEEDS, personas: [{ ...PERSONA, budget, ...more }], choice: 'buy' } },
      );
    const worked = await askWith(95, { workedOut: true });
    expect(worked.after).toEqual((await askWith(95)).after);
    expect(worked.priceEffect).toBeLessThan(0);
    // What the prices with 400 among them would have given.
    expect(worked.after).not.toEqual((await askWith(400)).after);
  });

  it('adds up: ticking a change moves the result by what it said', async () => {
    const first = await ask([[rival, weak]]);
    const one = first.options.find((o) => o.id === 'need:fit');
    const then = await ask([[rival, weak]], { on: ['need:fit'] });
    expect(then.after.share - then.before.share).toBeCloseTo(one.effect);
    expect(then.options.find((o) => o.id === 'need:fit')).toEqual({ ...one, on: true });
  });

  it('names the two changes that win the most together, whatever is chosen', async () => {
    const { pair, before, options } = await ask([[rival, weak]]);
    expect(pair.share).toBeGreaterThan(before.share);
    for (const { id } of options)
      for (const { id: other } of options.filter((o) => o.id > id)) {
        const { after } = await ask([[rival, weak]], { on: [id, other] });
        expect(after.share).toBeLessThanOrEqual(pair.share);
      }
    expect((await ask([[rival, weak]], { on: pair.on })).after.share).toBe(pair.share);
    expect((await ask([[rival, weak]], { on: ['first'] })).pair).toEqual(pair);
    // The answer says it all already: nothing is left to change.
    expect((await ask([[brand('b1')]])).pair).toBeNull();
  });

  it('wins customers when the answers say it all, at a price they pay', async () => {
    const on = ['recommend', 'first', 'need:fit'];
    const cheap = await ask([[rival, weak]], { on, price: 60 });
    const dear = await ask([[rival, weak]], { on, price: 900 });
    expect(cheap.after.share).toBeGreaterThan(cheap.before.share + 20);
    expect(cheap.priceEffect).toBeGreaterThan(dear.priceEffect);
    expect(cheap.after.low).toBeLessThanOrEqual(cheap.after.share);
    expect(Object.values(cheap.after.outcomes).reduce((a, b) => a + b, 0)).toBeCloseTo(100);
  });

  it('offers only what some answer leaves out, and never makes one worse', async () => {
    const best = brand('b1', { tell: 'best', from: 0 });
    expect(ids(await ask([[best, rival]]))).toEqual([]);
    expect(ids(await ask([[best, rival], [rival]]))).toEqual([
      'name',
      'recommend',
      'first',
      'need:fit',
    ]);
    // The answer that calls it the best keeps doing so.
    const found = await ask([[best, rival], [best, rival], [rival]], { on: ['recommend'] });
    expect(found.after.share).toBeGreaterThanOrEqual(found.before.share);
  });

  it('takes no change that is not on offer, nor a price without a currency', async () => {
    const needs = [NEEDS[0], { ...NEEDS[1], currency: null }];
    const found = await ask([[rival, weak]], { on: ['nonsense'], price: 10 }, { needs });
    expect(found.after).toBeNull();
    expect(ids(found)).toContain('need:price');
  });

  it("finds nothing of another brand, nor for older rules' predictions", async () => {
    expect(await ask([[rival, weak]], {}, { brandId: 'b2' })).toBeNull();
    expect(await ask([[rival, weak]], {}, { engine_version: 0 })).toBeNull();
  });
});
