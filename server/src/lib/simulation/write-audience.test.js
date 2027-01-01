import { describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
const { LEVELS, audienceModelId, toAudience, withBudgets, writeAudience } =
  await import('./write-audience.js');

const persona = (name, over = {}) => ({
  name,
  description: `${name}.`,
  share: 5,
  weights: [
    { need: 'n1', weight: 8 },
    { need: 'n2', weight: 2 },
  ],
  must_have: null,
  spends: 'any',
  budget: null,
  reads: 'reads',
  trusts_ai: 'medium',
  convinced: 'normally',
  ...over,
});
const need = (i, label, is_price = false) => ({ key: `n${i}`, label, is_price });

/** A proposal as the model gives it, one per industry. */
const shop = (over = {}) => ({
  needs: [need(1, 'Hızlı kargo'), need(2, 'Su geçirmez'), need(3, 'Bütçeye uygun', true)],
  currency: 'try',
  price_period: 'once',
  choice: 'buy',
  personas: [
    persona('Bütçesine sadık', { budget: 3000, must_have: 'n3', convinced: 'hardly' }),
    persona('Acelesi olan', { reads: 'skims', trusts_ai: 'high' }),
    persona('Araştırmacı', { reads: 'studies', share: 2 }),
  ],
  ...over,
});
const clinic = () => ({
  needs: [need(1, 'Specialist doctors'), need(2, 'Same-week visit'), need(3, 'Takes insurance')],
  currency: null,
  price_period: null,
  choice: 'book',
  personas: ['Wants the best', 'In a hurry', 'Plans ahead'].map((n) =>
    persona(n, { budget: 500, spends: 'little' }),
  ),
});

describe('toAudience', () => {
  it("turns a shop's proposal into needs and personas, levels into numbers", () => {
    const { needs, personas, choice } = toAudience(shop());
    expect(choice).toBe('buy');
    expect(needs).toEqual([
      { id: 'hizli-kargo', label: 'Hızlı kargo' },
      { id: 'su-gecirmez', label: 'Su geçirmez' },
      {
        id: 'butceye-uygun',
        label: 'Bütçeye uygun',
        kind: 'price',
        currency: 'TRY',
        period: 'once',
      },
    ]);
    expect(personas[0]).toMatchObject({
      id: 'butcesine-sadik',
      budgets: { TRY: 3000 },
      mustHave: 'butceye-uygun',
      threshold: LEVELS.threshold.hardly,
      priorities: { 'hizli-kargo': 8, 'su-gecirmez': 2, 'butceye-uygun': 0 },
    });
    expect(personas[1].readDepth).toBe(LEVELS.readDepth.skims);
    expect(personas.reduce((s, p) => s + p.share, 0)).toBe(100);
  });

  it('needs no price: a clinic has none, and no budget either', () => {
    const { needs, personas, choice } = toAudience(clinic());
    expect(choice).toBe('book');
    expect(needs.some((n) => n.kind)).toBe(false);
    expect(personas.every((p) => !Object.keys(p.budgets).length && p.spends === null)).toBe(true);
  });

  it('drops what names the brand or a rival, as whole words only', () => {
    const named = shop();
    named.needs.push(need(4, 'Kuzeyli kalitesi'));
    named.personas.push(persona('Dorukan hayranı'));
    const { needs, personas } = toAudience(named, ['Kuzeyli', 'Dorukan', 'Kar']);
    expect(needs.map((n) => n.label)).not.toContain('Kuzeyli kalitesi');
    expect(personas.map((p) => p.name)).not.toContain('Dorukan hayranı');
  });

  it('is null when naming brands leaves too little', () => {
    expect(toAudience(shop(), ['kargo'])).toBeNull();
    expect(toAudience(shop({ personas: shop().personas.slice(0, 2) }))).toBeNull();
  });

  it('keeps one price need, one of each label, and no must-have that is gone', () => {
    const p = shop();
    p.needs.push(need(4, 'Ucuz', true), need(5, 'hızlı  KARGO'));
    p.personas[1].must_have = 'n5';
    const { needs, personas } = toAudience(p);
    expect(needs.filter((n) => n.kind === 'price')).toHaveLength(1);
    expect(needs.map((n) => n.id)).toEqual(['hizli-kargo', 'su-gecirmez', 'butceye-uygun', 'ucuz']);
    expect(personas[1].mustHave).toBeNull();
  });

  it('leaves out a persona that cares about nothing, and bounds wild numbers', () => {
    const p = shop();
    p.personas.push(persona('Boş', { weights: [] }));
    p.personas[0].share = 900;
    p.personas[0].weights[0].weight = -4;
    const { personas } = toAudience(p);
    expect(personas).toHaveLength(3);
    expect(personas[0].share).toBeLessThan(65);
    expect(personas[0].priorities['hizli-kargo']).toBe(0);
  });

  it('keeps no budget when the currency is not one', () => {
    const { needs, personas } = toAudience(shop({ currency: 'lira' }));
    expect(needs[2]).not.toHaveProperty('currency');
    expect(personas[0].budgets).toEqual({});
  });
});

describe('withBudgets', () => {
  const [little, more, asked, any] = [
    { spends: 'little', budget: null },
    { spends: 'more', budget: null },
    { spends: 'little', budget: 3000 },
    { spends: null, budget: null },
  ];

  it('places a budget among the real prices and keeps an amount that was given', () => {
    const prices = [500, 100, 300, 400, 200, 0];
    const budgets = withBudgets([little, more, asked, any], prices).map((p) => p.budget);
    expect(budgets[0]).toBeCloseTo(200);
    expect(budgets[1]).toBeCloseTo(460);
    expect(budgets.slice(2)).toEqual([3000, null]);
  });

  it('works out none from a price or two', () => {
    expect(withBudgets([little], [100, 900])).toEqual([little]);
  });
});

describe('writeAudience', () => {
  const brand = { name: 'Kuzeyli', description: 'Outdoor giyim', language: 'tr', region: 'TR' };

  it('asks from what the brand sells and its questions, without its name', async () => {
    const call = vi.fn().mockResolvedValue({ object: shop(), usage: { inputTokens: 1 } });
    const topic = { id: 't1', name: 'Botlar' };
    const { audience } = await writeAudience(
      { brand, topic, questions: ['Kışlık bot önerir misin?'] },
      { modelId: 'm', call },
    );
    const [{ prompt }] = call.mock.calls[0];
    expect(prompt).toContain('description in Turkish.');
    expect(prompt).toContain('Topic: Botlar');
    expect(prompt).toContain('- Kışlık bot önerir misin?');
    expect(prompt).not.toContain('Kuzeyli');
    expect(audience.needs).toHaveLength(3);
  });

  it('asks nothing without questions', async () => {
    const call = vi.fn();
    expect((await writeAudience({ brand, questions: [] }, { modelId: 'm', call })).audience).toBe(
      null,
    );
    expect(call).not.toHaveBeenCalled();
  });
});

describe('audienceModelId', () => {
  it('is the chosen model, else Claude with a key', () => {
    expect(
      audienceModelId({ SIMULATION_AUDIENCE_MODEL: 'google/x' }, ['anthropic', 'google']),
    ).toBe('google/x');
    expect(audienceModelId({}, ['anthropic'])).toContain('anthropic/');
    expect(audienceModelId({}, ['openrouter'])).toContain('anthropic/');
    expect(audienceModelId({}, ['google'])).toBeNull();
  });
});
