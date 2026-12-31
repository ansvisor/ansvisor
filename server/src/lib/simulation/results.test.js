import { describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
const { COEFFICIENTS, keptBrands, simulate } = await import('./engine.js');
const { explain, factsOf } = await import('./explain.js');
const { predictionRow } = await import('./predictions.js');
const { DOWNLOAD_PAGE, readDownload, readPrediction, readResults } = await import('./results.js');
const { memoryDb } = await import('./memory-db.test-util.js');

const BRAND = { id: 'b1', name: 'Our Shop' };
const NEEDS = [
  { id: 'fit', label: 'Fits wide feet' },
  { id: 'price', label: 'Price', kind: 'price', currency: 'EUR' },
];
const PERSONA = {
  id: 'p',
  name: 'Runner',
  share: 1,
  priorities: { fit: 3, price: 1 },
  budget: 100,
  mustHave: null,
  readDepth: 1,
  aiTrust: 0.3,
  threshold: 30,
};
const brand = (id, over = {}) => ({
  id,
  name: `Name of ${id}`,
  own: id === 'b1',
  tell: 'recommended',
  from: 0.1,
  link: false,
  price: 80,
  facts: { fit: true, price: null },
  ...over,
});
const own = (over) => brand('b1', { from: 0.2, ...over });
const rival = (over) => brand('c1', over);

const reasonsFor = (answer, persona = {}, stage = 'bofu') => {
  const input = { answers: [answer], needs: NEEDS, personas: [{ ...PERSONA, ...persona }] };
  return explain(simulate({ ...input, customers: 100 }), stage, 'b1');
};

describe('explain', () => {
  it.each([
    ['absent', [rival()], {}],
    ['unmet', [rival(), own({ facts: { fit: false } })], {}],
    ['unsaid', [rival(), own({ tell: 'recommended', facts: { fit: null } })], {}],
    ['opinion', [rival({ tell: 'best' }), own({ tell: 'mentioned' })], { aiTrust: 0.6 }],
    ['must', [rival(), own({ facts: { fit: false } })], { mustHave: 'fit' }],
  ])('names the main reason: %s', (key, answer, persona) => {
    const { missed, reasons } = reasonsFor(answer, persona);
    expect(missed).toBeGreaterThan(50);
    expect(reasons[0].key).toBe(key);
    expect(reasons.reduce((sum, r) => sum + r.count, 0)).toBe(missed);
  });

  it.each([[null], ['price']])(
    "tells a price over the customer's budget from one the answer calls bad (must-have: %s)",
    (mustHave) => {
      const persona = { budget: 50, mustHave };
      const keys = (over) =>
        reasonsFor([rival({ price: 40 }), own(over)], persona).reasons.map(
          (r) => `${r.key}:${r.needId}`,
        );
      const found = keys({ price: 200, facts: { fit: true, price: true } });
      expect(found).toContain('over:price');
      expect(found).not.toContain('unmet:price');
      expect(found).not.toContain('must:price');
      // Without a price, what the answer says of it counts.
      const said = keys({ price: null, facts: { fit: true, price: false } });
      expect(said).toContain(mustHave ? 'must:price' : 'unmet:price');
      expect(said).not.toContain('over:price');
    },
  );

  it('says a brand far down an answer was never reached', () => {
    const { reasons } = reasonsFor([rival(), own({ from: 1 })], { readDepth: 0.15 });
    expect(reasons.map((r) => r.key)).toContain('unseen');
  });

  it('counts whom the brand missed by the stage’s own measure', () => {
    const answer = [rival(), own({ facts: { fit: null } })];
    const input = { answers: [answer], needs: NEEDS, personas: [PERSONA], customers: 100 };
    const decisions = simulate(input);
    for (const stage of ['tofu', 'mofu', 'bofu']) {
      const kept = decisions.filter((d) => keptBrands(d, stage).includes('b1')).length;
      expect(explain(decisions, stage, 'b1').missed).toBe(100 - kept);
    }
  });
});

it('sums up what the answers say of a brand', () => {
  const answers = [
    [rival(), own({ tell: 'mentioned', price: 70, facts: { fit: true } })],
    [own({ tell: 'best', from: 0, price: 90, facts: { fit: null } }), rival()],
    [rival()],
  ];
  expect(factsOf(answers, 'b1', NEEDS)).toEqual({
    answers: 2,
    tell: 'best',
    place: 2,
    price: 80,
    otherMoney: false,
    link: false,
    needs: { fit: true, price: null },
  });
  expect(factsOf(answers, 'nobody', NEEDS)).toBeNull();
});

const SECRET = { ...COEFFICIENTS, taste: 7.123 };
const row = (id, over = {}, answers = [[rival(), own()]], persona = {}) => ({
  ...predictionRow(
    {
      run: { id: 'r2', brand_id: 'b1' },
      prompt: { id: `q-${id}`, text: `Question ${id}`, topic_id: 't1' },
      platform: 'chatgpt-web',
      stage: 'bofu',
      answers: answers.map((brands, i) => ({ resultId: `a${i}`, answeredAt: 'x', brands })),
      audience: { needs: NEEDS, personas: [{ ...PERSONA, ...persona }], choice: 'buy' },
      customers: 100,
    },
    SECRET,
  ),
  id,
  // As the read names it.
  needs: NEEDS,
  topics: { name: 'Shoes' },
  ...over,
});
const tables = (predictions) => ({
  simulation_runs: [
    { id: 'r1', brand_id: 'b1', status: 'done', finished_at: '2026-12-01' },
    {
      id: 'r2',
      brand_id: 'b1',
      status: 'done',
      finished_at: '2026-12-08',
      from_day: '2026-12-02',
      to_day: '2026-12-08',
    },
    { id: 'r3', brand_id: 'b1', status: 'failed', finished_at: '2026-12-09' },
    { id: 'r4', brand_id: 'b2', status: 'done', finished_at: '2026-12-10' },
  ],
  simulation_predictions: predictions,
  competitors: [{ id: 'c1', brand_id: 'b1', name: 'Rival Inc' }],
});

describe('readResults', () => {
  it('reads the latest finished run, naming rivals tracked or not', async () => {
    const untracked = brand('name:acme', { name: 'ACME' });
    const db = memoryDb(
      tables([
        row('x1'),
        row('x2', {}, [[untracked]]),
        row('x3', { run_id: 'r1' }),
        row('x4', { brand_id: 'b2' }),
      ]),
    );
    const { run, rows } = await readResults(BRAND, { db });
    expect(run).toMatchObject({ id: 'r2', customers: 100, toDay: '2026-12-08' });
    expect(rows.map((r) => [r.id, r.rival?.name])).toEqual([
      ['x1', 'Rival Inc'],
      ['x2', 'ACME'],
    ]);
    expect(rows[0]).toMatchObject({ topic: { id: 't1', name: 'Shoes' }, stage: 'bofu' });
    expect(rows[1].share).toBe(0);
  });

  it('has no run before the first one ends', async () => {
    const db = memoryDb({ simulation_runs: [] });
    expect(await readResults(BRAND, { db })).toEqual({
      run: null,
      rows: [],
      stages: [],
      topics: [],
      personas: [],
    });
  });

  it('keeps two countries apart, in the rows and in every sum', async () => {
    const at = (id, region, answers) =>
      row(id, { region, prompt_id: 'q1', prompts: { regions: ['DE', 'TR'] } }, answers);
    const db = memoryDb(tables([at('x1', 'DE', [[rival()]]), at('x2', 'TR', [[own()]])]));
    const { rows, stages, topics, personas } = await readResults(BRAND, { db });
    expect(rows.map((r) => [r.promptKey, r.promptId, r.regions])).toEqual([
      ['q1@DE', 'q1', ['DE']],
      ['q1@TR', 'q1', ['TR']],
    ]);
    for (const sums of [stages, topics, personas])
      expect(sums.map((s) => s.region)).toEqual(['DE', 'TR']);
    expect(stages.map((s) => [s.prompts, s.own])).toEqual([
      [1, 0],
      [1, rows[1].share],
    ]);
    expect(topics[0].brands[0].share).toBe(0);
  });

  it('adds a stage up to every decision: the brand, its competitors and nobody', async () => {
    const other = (n) => rival({ id: `c${n}`, name: `Rival ${n}` });
    const db = memoryDb(
      tables([
        row('x1', { prompt_id: 'q1' }, [
          [own()],
          [rival()],
          [other(2)],
          [other(3)],
          [other(4)],
          [other(5)],
        ]),
        row('x2', { prompt_id: 'q2' }, [[rival()]]),
      ]),
    );
    const [stage] = (await readResults(BRAND, { db })).stages;
    expect(stage.stage).toBe('bofu');
    expect(stage.rivals).toHaveLength(4);
    expect(stage.rivals[0]).toEqual(stage.rival);
    expect(stage.others).toBeGreaterThan(0);
    const named = stage.rivals.reduce((sum, r) => sum + r.times, 0);
    expect(stage.own + named + stage.others + stage.nobody).toBe(stage.decisions);
    expect(stage.missed).toBe(stage.decisions - stage.own);
    expect(stage.reasons[0]).toMatchObject({ key: 'absent' });
    expect(stage.reasons.length).toBeLessThanOrEqual(3);
  });

  it('says which it was asked for and had nothing to read of', async () => {
    const all = tables([row('x1', { region: 'TR', prompt_id: 'q1' })]);
    all.simulation_runs[1].setup = { prompts: ['q1@TR', 'q1@DE', 'theirs@TR'] };
    const prompt = (id, brand_id) => ({
      id,
      text: `Question ${id}`,
      regions: ['DE', 'TR'],
      prompt_sets: { brand_id },
    });
    const db = memoryDb({ ...all, prompts: [prompt('q1', 'b1'), prompt('theirs', 'b2')] });
    const { run } = await readResults(BRAND, { db });
    expect(run.empty).toEqual([{ text: 'Question q1', regions: ['DE'] }]);
  });
});

describe('readPrediction', () => {
  it('explains a prediction, the same as it was written, without its coefficients', async () => {
    const db = memoryDb(tables([row('x1')]));
    const found = await readPrediction(BRAND, 'x1', { db });
    expect(found.brands[0]).toMatchObject({ name: 'Our Shop', own: true, share: found.share });
    expect(found.brands[1]).toMatchObject({ name: 'Rival Inc', facts: { answers: 1 } });
    // One customer is one percent here.
    expect(found.why.missed).toBe(100 - found.share);
    expect(JSON.stringify(found)).not.toContain('7.123');
    expect(found).not.toHaveProperty('coefficients');
  });

  it("finds nothing under another brand's id", async () => {
    const db = memoryDb(tables([row('x4', { brand_id: 'b2' })]));
    expect(await readPrediction(BRAND, 'x4', { db })).toBeNull();
  });

  it('leaves the reasons out for a prediction of older rules', async () => {
    const db = memoryDb(tables([row('x1', { engine_version: 0 })]));
    expect((await readPrediction(BRAND, 'x1', { db })).why).toBeNull();
  });
});

describe("a customer's path", () => {
  const peopleIn = async (answers, persona = {}, over = {}) => {
    const db = memoryDb(tables([row('x1', over, answers, persona)]));
    return readPrediction(BRAND, 'x1', { db });
  };

  it('adds up to the result, in words and in order, without the points', async () => {
    const found = await peopleIn([[rival(), own()], [own({ from: 0.9 })]]);
    const { personas, answers, customers } = found.people;
    expect(personas).toEqual([
      {
        name: 'Runner',
        description: '',
        reads: 'studies',
        trusts: 'high',
        convinced: 'easily',
        must: null,
        matters: ['fit', 'price'],
      },
    ]);
    expect(answers.map((a) => [a.id, a.brands.map((b) => b.name)])).toEqual([
      ['a0', ['Rival Inc', 'Our Shop']],
      ['a1', ['Our Shop']],
    ]);
    expect(customers).toHaveLength(100);
    expect(customers.map((c) => c.answer).slice(0, 3)).toEqual([0, 1, 0]);
    expect(customers.filter((c) => c.kept.includes('b1'))).toHaveLength(found.share);
    for (const c of customers) {
      const { brands } = answers[c.answer];
      expect([...c.ranked, ...c.unseen, ...c.ruledOut].sort()).toEqual(
        brands.map((b) => b.id).sort(),
      );
      // Whoever chose, chose the first; an invented budget is a round number.
      if (c.kept.length) expect(c.kept[0]).toBe(c.ranked[0]);
      expect(c.budget % 1).toBe(0);
      expect(c.next !== null).toBe(['own', 'rival', 'asked'].includes(c.outcome));
    }
    expect(JSON.stringify(found)).not.toMatch(/7\.123|threshold|aiTrust|readDepth|total|"fit":0/);
  });

  it('says whom a must-have ruled out, and what is asked next', async () => {
    const { people } = await peopleIn([[rival({ facts: { fit: false } })]], { mustHave: 'fit' });
    expect(people.personas[0].must).toBe('fit');
    expect(people.customers.every((c) => c.ruledOut[0] === 'c1' && !c.ranked.length)).toBe(true);

    const silent = rival({ tell: 'mentioned', price: null, facts: {} });
    const asking = await peopleIn([[silent]], { threshold: 10 });
    const asked = asking.people.customers.filter((c) => c.outcome === 'asked');
    expect(asked.length).toBeGreaterThan(0);
    expect(asked[0].next).toEqual({ kind: 'ask', needId: 'fit' });
  });

  it('has no next step before the purchase stage, and no customers under older rules', async () => {
    const { people } = await peopleIn([[rival(), own()]], {}, { stage: 'mofu' });
    expect(people.customers.every((c) => c.next === null)).toBe(true);
    expect((await peopleIn([[own()]], {}, { engine_version: 0 })).people).toBeNull();
  });
});

describe('readDownload', () => {
  const tried = { id: 't1', brand_id: 'b1', prediction_id: 'x1', changes: ['first'], price: null };

  it('gives every customer, adding up to the result, without the coefficients', async () => {
    const db = memoryDb({
      ...tables([row('x1'), row('x2', { run_id: 'r1' }), row('x3', { brand_id: 'b2' })]),
      simulation_tries: [
        { ...tried, result: { share: 60 } },
        { ...tried, id: 't2', brand_id: 'b2', result: { share: 1 } },
      ],
    });
    const { rows, next } = await readDownload(BRAND, 'r2', 0, { db });
    expect(next).toBeNull();
    expect(rows.map((r) => r.id)).toEqual(['x1']);
    const [found] = rows;
    expect(found.personas).toEqual([{ name: 'Runner', description: '', share: 100 }]);
    expect(found.decisions).toHaveLength(100);
    const own = found.decisions.filter((d) => d.brands.includes('b1'));
    expect(own).toHaveLength(found.share);
    expect(found.decisions.filter((d) => d.reason)).toHaveLength(found.why.missed);
    expect(own.every((d) => d.persona === 0 && d.reason === null)).toBe(true);
    expect(found.tries).toEqual([{ id: 't1', on: ['first'], price: null, after: { share: 60 } }]);
    expect(JSON.stringify(rows)).not.toMatch(/7\.123|threshold|aiTrust|readDepth/);
  });

  it('goes on where the part before ended', async () => {
    const many = Array.from({ length: DOWNLOAD_PAGE + 1 }, (_, i) =>
      row(`x${String(i).padStart(2, '0')}`),
    );
    const db = memoryDb(tables(many));
    const first = await readDownload(BRAND, 'r2', 0, { db });
    expect([first.rows.length, first.next]).toEqual([DOWNLOAD_PAGE, DOWNLOAD_PAGE]);
    const last = await readDownload(BRAND, 'r2', first.next, { db });
    expect([last.rows.map((r) => r.id), last.next]).toEqual([['x25'], null]);
  });

  it('gives a prediction of older rules without its customers', async () => {
    const db = memoryDb(tables([row('x1', { engine_version: 0 })]));
    const { rows } = await readDownload(BRAND, 'r2', 0, { db });
    expect(rows[0]).toMatchObject({ why: null, decisions: null });
  });
});
