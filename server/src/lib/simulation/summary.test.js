import { describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
const { COEFFICIENTS } = await import('./engine.js');
const { predictionRow } = await import('./predictions.js');
const { readResults } = await import('./results.js');
const { readWhatIf } = await import('./what-if.js');
const { ownPages } = await import('./summary.js');
const { memoryDb } = await import('./memory-db.test-util.js');

const BRAND = { id: 'b1', name: 'Our Shop' };
const NEEDS = [
  { id: 'fit', label: 'Fits wide feet' },
  { id: 'dry', label: 'Stays dry' },
  { id: 'price', label: 'Price', kind: 'price', currency: 'EUR' },
];
const persona = (id, name, mustHave = null) => ({
  id,
  name,
  share: 50,
  priorities: { fit: 3, dry: 2, price: 1 },
  budget: null,
  mustHave,
  readDepth: 1,
  aiTrust: 0.3,
  threshold: 30,
});
const own = (over) => ({
  id: 'b1',
  name: 'Our Shop',
  tell: 'recommended',
  from: 0.2,
  link: false,
  price: 80,
  facts: { fit: true, dry: null, price: null },
  ...over,
});
const rival = {
  ...own(),
  id: 'name:acme',
  name: 'ACME',
  from: 0.1,
  facts: { fit: true, dry: true },
};
const URL = 'https://shop.example/boots';

const row = (
  id,
  brands,
  { topic = 't1', platform = 'chatgpt-web', needs = NEEDS, pages } = {},
) => ({
  ...predictionRow({
    run: { id: 'r1', brand_id: 'b1' },
    prompt: { id: `q-${id}`, text: `Question ${id}`, topic_id: topic },
    platform,
    stage: 'bofu',
    answers: brands.map((of, i) => ({ resultId: `a${i}`, answeredAt: 'x', brands: of, pages })),
    audience: { needs, personas: [persona('p1', 'Runner'), persona('p2', 'Hiker', 'dry')] },
    customers: 100,
  }),
  id,
  needs,
  topics: topic && { name: 'Shoes' },
});
const dbOf = (...predictions) =>
  memoryDb({
    simulation_runs: [{ id: 'r1', brand_id: 'b1', status: 'done', finished_at: '2026-12-08' }],
    simulation_predictions: predictions,
    competitors: [],
  });
const read = (...predictions) => readResults(BRAND, { db: dbOf(...predictions) });

describe('ownPages', () => {
  it("keeps the brand's own pages once, without tracking", () => {
    const citations = [
      { url: `${URL}?utm_source=chatgpt.com&size=42#top` },
      { url: `https://www.shop.example/boots?size=42` },
      { url: `${URL}?size=42` },
      { url: 'https://notshop.example/boots' },
      { url: 'not an address' },
      { title: 'No address' },
    ];
    expect(ownPages(citations, ['shop.example'])).toEqual([
      `${URL}?size=42`,
      'https://www.shop.example/boots?size=42',
    ]);
    expect(ownPages(undefined, ['shop.example'])).toEqual([]);
    expect(ownPages(citations, [])).toEqual([]);
  });
});

describe('the own page of a prediction', () => {
  it('says what the answers say of the brand and what they leave out', async () => {
    const { rows } = await read(row('x', [[rival, own()], [rival]], { pages: [URL] }));
    expect(rows[0].page).toMatchObject({
      pages: [{ url: URL, answers: 2 }],
      answers: 2,
      named: 1,
      tell: 'recommended',
      said: ['Fits wide feet', 'Price'],
      unmet: [],
      unsaid: ['Stays dry'],
    });
  });

  it('has all needs left out where no answer names the brand', async () => {
    const { rows } = await read(row('x', [[rival]]));
    expect(rows[0].page).toMatchObject({ pages: [], named: 0, tell: null, said: [] });
    expect(rows[0].page.unsaid).toHaveLength(3);
    expect(rows[0].reason).toEqual({ key: 'absent' });
  });

  it('gives the same best share as trying it by hand', async () => {
    const one = row('x', [[rival, own({ tell: 'mentioned' })], [rival]]);
    const { rows } = await read(one);
    const tried = await readWhatIf(
      BRAND,
      'x',
      { on: ['name', 'recommend', 'need:fit', 'need:dry'] },
      { db: dbOf(one) },
    );
    expect(rows[0].page.best).toBeCloseTo(tried.after.share, 1);
    expect(rows[0].page.best).toBeGreaterThan(rows[0].share);
  });
});

describe('a stage in counts', () => {
  it('adds up the decisions made, and counts an agent once', async () => {
    const { rows, stages } = await read(
      row('x', [[rival, own()]]),
      row('y', [[rival, own()]], { platform: 'gemini-web' }),
      row('z', [[rival]]),
    );
    const [bofu] = stages;
    expect(bofu).toMatchObject({ agents: 100, prompts: 3, platforms: 2, decisions: 300 });
    expect(bofu.own).toBe(rows[0].share + rows[1].share);
    // The same customers read the same answer twice.
    expect(bofu.ownAgents).toBe(rows[0].share);
    expect(bofu.rival.name).toBe('ACME');
    expect(bofu.own + bofu.rival.times).toBeLessThanOrEqual(300);
  });

  it('takes the readers of another audience for other people', async () => {
    const other = NEEDS.map((n) => ({ ...n, label: `Other ${n.label}` }));
    const { stages } = await read(row('x', [[own()]]), row('y', [[own()]], { needs: other }));
    expect(stages[0].agents).toBe(200);
    expect(stages[0].ownAgents).toBe(stages[0].own);
  });
});

describe('topics and personas', () => {
  it("averages a topic's prompts and adds up its reasons", async () => {
    const { rows, topics } = await read(
      row('x', [[rival, own()]]),
      row('y', [[rival]]),
      row('z', [[own()]], { topic: null }),
    );
    expect(topics.map((t) => t.topicId)).toEqual(['t1', null]);
    const [shoes] = topics;
    expect(shoes.brands[0]).toMatchObject({ own: true, name: 'Our Shop' });
    expect(shoes.brands[0].share).toBeCloseTo((rows[0].share + rows[1].share) / 2);
    expect(shoes.brands[1].name).toBe('ACME');
    expect(shoes.reasons[0]).toMatchObject({ key: 'absent', count: 100 });
    expect(shoes.reasons.reduce((sum, r) => sum + r.count, 0)).toBe(shoes.missed);
  });

  it("keeps two topics' needs of one id apart", async () => {
    const other = [{ id: 'fit', label: 'Folds flat' }, ...NEEDS.slice(1)];
    const lacks = [[rival, own({ facts: { fit: false, dry: true } })]];
    const { personas } = await read(row('x', lacks, { needs: other }));
    expect(personas[0].reason).toMatchObject({ key: 'unmet', need: 'Folds flat' });
  });

  it("gives each persona's share by platform, and why not where the brand is named", async () => {
    const { personas } = await read(
      row('x', [[rival, own()]]),
      row('y', [[rival]], { platform: 'gemini' }),
    );
    expect(personas.map((p) => p.name)).toEqual(['Runner', 'Hiker']);
    expect(personas[0].platforms['chatgpt-web']).toBeGreaterThan(0);
    expect(personas[0].platforms.gemini).toBe(0);
    expect(personas[0].reason?.key).not.toBe('absent');
  });

  it('sends no coefficient', async () => {
    const said = JSON.stringify(await read(row('x', [[rival, own()]])));
    // How the AI speaks of a brand is a word here, not its points.
    const points = Object.keys(COEFFICIENTS).filter((key) => key !== 'tell');
    for (const key of ['coefficients', 'aiTrust', 'priorities', ...points])
      expect(said).not.toContain(`"${key}"`);
  });
});
