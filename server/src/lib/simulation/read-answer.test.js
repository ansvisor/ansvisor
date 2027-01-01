import { describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));

const { prepareAnswer, withoutLinks } = await import('./answer-body.js');
const { readModelId } = await import('./ask-model.js');
const { comparablePrice, readAnswer, readingJob, toReadings } = await import('./read-answer.js');

const own = { id: 'own', brandName: 'Kuzeyli', aliases: [], domains: ['kuzeyli.example'] };
const rivals = [{ id: 'r1', name: 'Dorukan', domain: 'dorukan.example' }];
const shopNeeds = [
  { id: 'waterproof', label: 'Kara ve suya uygun' },
  { id: 'price', label: 'Bütçeye uygun', kind: 'price', currency: 'TRY' },
];
const shop = {
  response: `Kışlık bot için ilk tercihim [Dorukan](https://dorukan.example/bot): su geçirmez, 2.790 TL.
Kuzeyli'nin botu da iyi ama su geçirmezliği yazmıyor. Botarya ise yalnızca bir örnek.`,
  citations: [],
};
const jobOf = (result, over = {}) =>
  readingJob({
    result,
    question: 'Kışlık bot önerir misin?',
    needs: shopNeeds,
    brand: own,
    competitors: rivals,
    ...over,
  });
const codeOf = (job, id) => [...job.prepared.codes].find(([, e]) => e.id === id)?.[0];
const row = (name, over = {}) => ({
  name,
  strength: 'recommended',
  quote: '',
  price_text: '',
  needs: { n1: 'not_stated', n2: 'not_stated' },
  ...over,
});

describe('prepareAnswer', () => {
  it('hides the brand and its rivals, with Turkish endings, and leaves no address', () => {
    const { masked } = prepareAnswer(shop, own, rivals);
    expect(masked).not.toMatch(/Kuzeyli|Dorukan|https?:|example/);
    expect(masked).toMatch(/Brand [AB]'nin botu/);
    expect(masked).toContain('Botarya');
  });

  it("does not give the brand the same code in every answer: the order isn't told", () => {
    const codes = Array.from({ length: 20 }, (_, i) =>
      codeOf(jobOf({ response: `${i}: Dorukan ve Kuzeyli.` }), 'own'),
    );
    expect(new Set(codes).size).toBe(2);
  });

  it('uses another word when the answer itself says "Brand A"', () => {
    const { masked } = prepareAnswer({ response: 'Brand A or Dorukan?' }, own, rivals);
    expect(masked).toBe('Brand A or Company A?');
  });

  it('keeps the words of a link and the site of a bare address', () => {
    expect(withoutLinks('See [Acme](https://acme.example/x "t") or https://b.example/y').text).toBe(
      'See Acme or b.example',
    );
  });
});

describe('toReadings', () => {
  it('takes place, link and price from the text, and the rest from the notes', () => {
    const job = jobOf(shop);
    const [a, b] = [codeOf(job, 'r1'), codeOf(job, 'own')];
    const readings = toReadings(
      {
        brands: [
          row(a, {
            strength: 'best',
            quote: `ilk tercihim ${a}`,
            price_text: '2.790 TL',
            needs: { n1: 'meets', n2: 'not_stated' },
          }),
          row(`**${b}**`, { strength: 'reserved', needs: { n1: 'fails', n2: 'not_stated' } }),
          row('Botarya', { strength: 'passing' }),
        ],
      },
      job.prepared,
      shopNeeds,
    );
    expect(readings.map((r) => [r.id, r.tell, r.link, r.price])).toEqual([
      ['r1', 'best', true, 2790],
      ['own', 'reserved', false, null],
      ['name:botarya', 'mentioned', false, null],
    ]);
    expect(readings[0]).toMatchObject({
      name: 'Dorukan',
      quote: 'ilk tercihim Dorukan',
      facts: { waterproof: true, price: null },
    });
    expect(readings[1]).toMatchObject({ own: true, facts: { waterproof: false } });
    expect(readings[0].from).toBeLessThan(readings[1].from);
  });

  it('keeps a price in other money as not known, and marks it', () => {
    const job = jobOf({ response: 'Dorukan costs $49. Kuzeyli costs 2.790 TL.' });
    const [a, b] = [codeOf(job, 'r1'), codeOf(job, 'own')];
    const readings = toReadings(
      { brands: [row(a, { price_text: '$49' }), row(b, { price_text: '2.790 TL' })] },
      job.prepared,
      shopNeeds,
    );
    expect(readings[0]).toMatchObject({ id: 'r1', price: null, otherMoney: true });
    expect(readings[1]).toMatchObject({ id: 'own', price: 2790 });
    expect(readings[1]).not.toHaveProperty('otherMoney');
  });

  it('drops a brand, a quote and a price the answer does not have', () => {
    const job = jobOf(shop);
    const a = codeOf(job, 'r1');
    const readings = toReadings(
      { brands: [row('Uydurma'), row(a, { quote: 'en ucuz marka', price_text: '99 TL' })] },
      job.prepared,
      shopNeeds,
    );
    expect(readings.map((r) => r.name)).not.toContain('Uydurma');
    expect(readings.find((r) => r.id === 'r1')).toMatchObject({ quote: null, price: null });
  });

  it('knows a name in italics or bold, and a quote with other dashes', () => {
    const job = jobOf({ response: 'Pick _Dorukan_ or **Kuzeyli** – both well‑made.' });
    const [a, b] = [codeOf(job, 'r1'), codeOf(job, 'own')];
    expect(a && b).toBeTruthy();
    const quote = `**${b}** - both well-made`;
    const readings = toReadings({ brands: [row(b, { quote })] }, job.prepared, shopNeeds);
    expect(readings.find((r) => r.own).quote).toContain('Kuzeyli');
  });

  it('keeps the tracked brands of a long list, and ten others at most', () => {
    const names = Array.from({ length: 14 }, (_, i) => `Marka${i}`);
    const job = jobOf({ response: `${names.join(', ')}, Kuzeyli.` });
    const rows = [...names, codeOf(job, 'own')].map((n) => row(n));
    const readings = toReadings({ brands: rows }, job.prepared, shopNeeds);
    expect(readings).toHaveLength(11);
    expect(readings.at(-1)).toMatchObject({ own: true, tell: 'recommended' });
  });

  it("finds a name written with another hyphen, or with a note the answer doesn't have", () => {
    const { prepared } = jobOf({ response: 'Try geo‑audit or _Sesli Pro_.' });
    const readings = toReadings(
      { brands: [row('geo-audit'), row('Sesli Pro (Beta)')] },
      prepared,
      shopNeeds,
    );
    expect(readings.map((r) => r.name)).toEqual(['geo-audit', 'Sesli Pro']);
  });

  it('gives an untracked company one id with and without its bracketed note', () => {
    const idOf = (name) =>
      toReadings({ brands: [row(name)] }, jobOf({ response: `${name}.` }).prepared, shopNeeds)[0]
        .id;
    expect(idOf('Sesli Pro (Beta)')).toBe(idOf('Sesli Pro'));
  });

  it('keeps a tracked brand the notes leave out, as only mentioned', () => {
    const job = jobOf(shop);
    const readings = toReadings({ brands: [] }, job.prepared, shopNeeds);
    expect(readings.map((r) => [r.id, r.tell])).toEqual([
      ['r1', 'mentioned'],
      ['own', 'mentioned'],
    ]);
  });

  it('counts a brand named twice once, and reads advice against it', () => {
    const needs = [{ id: 'specialists', label: 'Uzman doktor' }];
    const job = jobOf({ response: 'Dorukan Klinik yerine başka yere gidin.' }, { needs });
    const a = codeOf(job, 'r1');
    const note = { ...row(a, { strength: 'negative' }), needs: { n1: 'fails' } };
    const readings = toReadings({ brands: [note, note] }, job.prepared, needs);
    expect(readings).toHaveLength(1);
    expect(readings[0]).toMatchObject({ tell: 'against', facts: { specialists: false } });
  });
});

describe('comparablePrice', () => {
  const need = { currency: 'USD', period: 'month' };

  it("puts a price in the need's period", () => {
    expect(comparablePrice('$49 per month', need)).toBe(49);
    expect(comparablePrice('$588 per year', need)).toBe(49);
    expect(comparablePrice('$49', need)).toBe(49);
  });

  it('compares no other currency, and nothing for a need with none', () => {
    expect(comparablePrice('€49 per month', need)).toBeNull();
    expect(comparablePrice('$49', { kind: 'price' })).toBeNull();
    expect(comparablePrice('$49', undefined)).toBeNull();
  });
});

describe('the fingerprint', () => {
  const of = (result, over) => jobOf(result, over).fingerprint;

  it('is the same for the same words, however spaced', () => {
    expect(of({ response: shop.response.replace(/\n/g, '\n\n') })).toBe(of(shop));
  });

  it('changes with the answer, the question and the needs', () => {
    const all = [
      of(shop),
      of({ response: `${shop.response} Son.` }),
      of(shop, { question: 'Başka?' }),
      of(shop, { needs: shopNeeds.slice(0, 1) }),
    ];
    expect(new Set(all).size).toBe(4);
  });
});

describe('readAnswer', () => {
  it('sends the needs, the question and the masked answer, and no name of ours', async () => {
    const call = vi.fn().mockResolvedValue({ object: { brands: [] }, usage: { inputTokens: 1 } });
    const { brands } = await readAnswer(jobOf(shop), { modelId: 'anthropic/x', call });
    const [{ schema, prompt }] = call.mock.calls[0];
    expect(prompt).toContain('n1: Kara ve suya uygun');
    expect(prompt).toContain('<always>Brand A, Brand B</always>');
    expect(prompt).not.toMatch(/Kuzeyli|Dorukan/);
    expect(schema.safeParse({ brands: [row('X')] }).success).toBe(true);
    expect(brands).toHaveLength(2);
  });

  it('asks nothing for an empty answer, and gives null for notes it cannot use', async () => {
    const call = vi.fn().mockResolvedValue({ object: null, usage: { inputTokens: 1 } });
    expect(await readAnswer(jobOf({ response: ' ' }), { modelId: 'm', call })).toMatchObject({
      brands: [],
      usage: null,
    });
    expect(call).not.toHaveBeenCalled();
    expect((await readAnswer(jobOf(shop), { modelId: 'm', call })).brands).toBeNull();
  });
});

describe('readModelId', () => {
  it('is the chosen model, else Claude with a key', () => {
    expect(readModelId({ SIMULATION_READ_MODEL: 'anthropic/other' }, ['anthropic'])).toBe(
      'anthropic/other',
    );
    for (const key of ['anthropic', 'openrouter'])
      expect(readModelId({}, [key])).toBe('anthropic/claude-haiku-5-5');
  });

  it('is no other model without either key, but for a local one', () => {
    expect(readModelId({}, ['google', 'openai'])).toBeNull();
    vi.stubEnv('LOCAL_AI_BASE_URL', 'http://localhost:11434/v1');
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    expect(readModelId({}, ['local'])).toMatch(/^local\//);
    expect(readModelId({}, ['local', 'openrouter'])).toBe('anthropic/claude-haiku-5-5');
    vi.unstubAllEnvs();
  });
});
