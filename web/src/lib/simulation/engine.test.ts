import { describe, expect, it } from 'vitest';
import { changeAnswer } from './changes';
import {
  brandShares,
  makeCustomers,
  outcomeShares,
  shareRange,
  simulate,
  type BrandReading,
  type Need,
  type Persona,
  type SimulationInput,
} from './engine';

const persona = (over: Partial<Persona> & Pick<Persona, 'id' | 'priorities'>): Persona => ({
  share: 1,
  readDepth: 0.7,
  aiTrust: 0.2,
  threshold: 52,
  ...over,
});
const brand = (id: string, over: Partial<BrandReading> = {}): BrandReading => ({
  id,
  tell: 'recommended',
  from: 0.3,
  link: true,
  facts: {},
  ...over,
});
const own = (over: Partial<BrandReading> = {}) => brand('own', { own: true, ...over });

/** One case per industry: its own needs, a rival that is told well, us barely. */
const INDUSTRIES: Record<string, { needs: Need[]; prices?: [number, number]; budget?: number }> = {
  shop: {
    needs: [{ id: 'waterproof' }, { id: 'price', kind: 'price' }, { id: 'delivery' }],
    prices: [1850, 2790],
    budget: 3000,
  },
  clinic: { needs: [{ id: 'specialists' }, { id: 'appointment' }, { id: 'insurance' }] },
  software: { needs: [{ id: 'integrations' }, { id: 'support' }, { id: 'security' }] },
  hotel: {
    needs: [{ id: 'location' }, { id: 'cancellation' }, { id: 'price', kind: 'price' }],
    prices: [90, 120],
    budget: 130,
  },
  bank: { needs: [{ id: 'fees' }, { id: 'app' }, { id: 'trust' }] },
};

function caseOf(name: string): SimulationInput {
  const { needs, prices, budget } = INDUSTRIES[name];
  const met = Object.fromEntries(needs.map((n) => [n.id, n.kind ? null : true]));
  return {
    needs,
    personas: needs.map((n) =>
      persona({
        id: n.id,
        budget,
        priorities: Object.fromEntries(needs.map((m) => [m.id, m.id === n.id ? 60 : 20])),
      }),
    ),
    customers: 200,
    answers: [
      [
        brand('rival', { tell: 'best', from: 0.1, facts: met, price: prices?.[1] }),
        own({ tell: 'mentioned', from: 0.95 }),
      ],
    ],
  };
}

describe('the customer simulation, in every industry', () => {
  it.each(Object.keys(INDUSTRIES))('%s: what the answer says decides', (name) => {
    const input = caseOf(name);
    const { needs, prices } = INDUSTRIES[name];
    const before = outcomeShares(simulate(input));
    expect(Object.values(before).reduce((s, x) => s + x, 0)).toBeCloseTo(100);
    expect(before.rival).toBeGreaterThan(before.own);

    const after = {
      ...input,
      answers: input.answers.map((a) =>
        changeAnswer(a, 'own', [
          { type: 'tell', tell: 'best' },
          { type: 'place', place: 1 },
          ...needs.map((n) =>
            n.kind
              ? ({ type: 'price', price: prices![0] } as const)
              : ({ type: 'fact', needId: n.id } as const),
          ),
        ]),
      ),
    };
    expect(outcomeShares(simulate(after)).own).toBeGreaterThan(before.own + 20);
  });
});

describe('simulate', () => {
  const input = caseOf('clinic');

  it('gives the same result for the same seed', () => {
    expect(simulate(input)).toEqual(simulate(input));
  });

  it('scores every brand alike: being the own brand changes only the label', () => {
    const swapped = input.answers.map((a) => a.map((b) => ({ ...b, own: !b.own })));
    const a = simulate(input);
    const b = simulate({ ...input, answers: swapped });
    expect(b.map((d) => d.brandId)).toEqual(a.map((d) => d.brandId));
    expect(outcomeShares(b).own).toBe(outcomeShares(a).rival);
  });

  it('does not depend on the order the brands are handed in', () => {
    const reversed = input.answers.map((a) => [...a].reverse());
    expect(simulate({ ...input, answers: reversed }).map((d) => d.brandId)).toEqual(
      simulate(input).map((d) => d.brandId),
    );
  });

  it("keeps a brand's scores when another brand joins the answer", () => {
    const joined = input.answers.map((a) => [...a, brand('newcomer')]);
    const of = (answers: BrandReading[][]) =>
      simulate({ ...input, answers }).map((d) => d.scores.find((s) => s.brandId === 'rival'));
    expect(of(joined)).toEqual(of(input.answers));
  });

  it('lets customers choose nobody when no brand comes close', () => {
    const facts = Object.fromEntries(input.needs.map((n) => [n.id, false]));
    const poor = [[brand('rival', { facts }), own({ facts })]];
    const shares = outcomeShares(simulate({ ...input, answers: poor }));
    expect(shares.nobody).toBeGreaterThan(90);
  });

  it('never picks a brand said to miss the must-have, but silence is not a no', () => {
    const strict = [persona({ id: 'p', priorities: { insurance: 1 }, mustHave: 'insurance' })];
    const run = (insurance: boolean | null) =>
      simulate({
        ...input,
        personas: strict,
        answers: [[own({ facts: { insurance } })]],
      });
    expect(run(false).every((d) => d.scores[0].ruledOut && d.outcome === 'nobody')).toBe(true);
    expect(run(null).some((d) => d.scores[0].ruledOut)).toBe(false);
  });

  it('spreads the customers over the answers', () => {
    const seven = Array.from({ length: 7 }, () => input.answers[0]);
    const read = simulate({ ...input, answers: seven, customers: 70 }).map((d) => d.answerIndex);
    for (let day = 0; day < 7; day += 1) expect(read.filter((i) => i === day)).toHaveLength(10);
  });

  it('is empty without answers, needs or personas', () => {
    expect(simulate({ ...input, answers: [] })).toEqual([]);
    expect(simulate({ ...input, needs: [] })).toEqual([]);
    expect(simulate({ ...input, personas: [] })).toEqual([]);
    expect(outcomeShares([]).own).toBe(0);
    expect(shareRange({ ...input, answers: [] }, 'bofu', 'own')).toBeNull();
  });

  it('has everyone choose nobody from an answer that names no brand', () => {
    expect(outcomeShares(simulate({ ...input, answers: [[]] })).nobody).toBeCloseTo(100);
  });
});

describe('makeCustomers', () => {
  const needs: Need[] = [{ id: 'a' }, { id: 'b' }];

  it('splits the customers by share, all of them', () => {
    const personas = [1, 1, 1].map((share, i) =>
      persona({ id: `p${i}`, share, priorities: { a: 1 } }),
    );
    const customers = makeCustomers(personas, needs, 100);
    expect(customers).toHaveLength(100);
    expect(customers.filter((c) => c.personaId === 'p0')).toHaveLength(34);
  });

  it('weighs every need alike for a persona with no priorities here', () => {
    const [customer] = makeCustomers([persona({ id: 'p', priorities: { gone: 5 } })], needs, 1);
    expect(customer.priorities).toEqual({ a: 0.5, b: 0.5 });
  });
});

describe('brandShares', () => {
  it('keeps more brands the earlier the stage', () => {
    const decisions = simulate(caseOf('software'));
    const total = (stage: 'tofu' | 'mofu' | 'bofu') =>
      Object.values(brandShares(decisions, stage)).reduce((s, x) => s + x, 0);
    expect(total('bofu')).toBeLessThanOrEqual(100);
    expect(total('mofu')).toBeGreaterThanOrEqual(total('bofu'));
    expect(total('tofu')).toBeGreaterThanOrEqual(total('mofu'));
  });

  it('puts at most three brands on a shortlist', () => {
    const facts = { specialists: true, appointment: true, insurance: true };
    const five = [['a', 'b', 'c', 'd', 'e'].map((id) => brand(id, { tell: 'best', facts }))];
    const shares = brandShares(simulate({ ...caseOf('clinic'), answers: five }), 'mofu');
    const total = Object.values(shares).reduce((s, x) => s + x, 0);
    expect(total).toBeGreaterThan(250);
    expect(total).toBeLessThanOrEqual(300.001);
  });
});

describe('shareRange', () => {
  it('holds the result', () => {
    const input = caseOf('bank');
    const now = brandShares(simulate(input), 'bofu').rival ?? 0;
    const range = shareRange(input, 'bofu', 'rival')!;
    expect(range.low).toBeLessThanOrEqual(now);
    expect(range.high).toBeGreaterThanOrEqual(now);
  });

  it('is 0 to 0 for a brand no answer names', () => {
    expect(shareRange(caseOf('bank'), 'bofu', 'unnamed')).toEqual({ low: 0, high: 0 });
  });
});

describe('changeAnswer', () => {
  const answer = [brand('x', { from: 0.1 }), brand('y', { from: 0.5 }), own({ from: 0.9 })];

  it('moves the own brand up and the others down, in the same spots', () => {
    const moved = changeAnswer(answer, 'own', [{ type: 'place', place: 1 }]);
    expect(moved.map((b) => [b.id, b.from])).toEqual([
      ['own', 0.1],
      ['x', 0.5],
      ['y', 0.9],
    ]);
  });

  it('adds a brand the answer leaves out, and leaves the original alone', () => {
    const without = answer.slice(0, 2);
    const changed = changeAnswer(without, 'own', [{ type: 'fact', needId: 'n' }]);
    expect(changed.at(-1)).toMatchObject({ id: 'own', own: true, facts: { n: true } });
    expect(without).toHaveLength(2);
    changeAnswer(answer, 'own', [{ type: 'fact', needId: 'n' }]);
    expect(answer[2].facts).toEqual({});
  });
});
