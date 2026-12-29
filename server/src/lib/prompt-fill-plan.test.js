import { describe, expect, it } from 'vitest';
import { planFill, stageCalls } from './prompt-fill-plan.js';

const plenty = { gsc: 500, fanout: 500, follow_up: 500 };
const countsOf = (plan) => Object.fromEntries(plan.sources.map((s) => [s.source, s.count]));
const stateOf = (plan, source) => plan.sources.find((s) => s.source === source).state;

describe('planFill', () => {
  it('leans a store on its catalog', () => {
    const plan = planFill({ free: 250, store: true, categories: 20, has: plenty });
    expect(countsOf(plan)).toEqual({
      catalog: 90,
      keywords: 50,
      own: 40,
      fanout: 30,
      gsc: 25,
      follow_up: 15,
    });
    expect(plan.sources[0].source).toBe('catalog');
  });

  it('leans another brand on keywords', () => {
    expect(countsOf(planFill({ free: 250, store: false, has: plenty }))).toEqual({
      keywords: 75,
      fanout: 50,
      own: 50,
      follow_up: 40,
      gsc: 35,
    });
  });

  it('gives keywords what a source does not have', () => {
    const plan = planFill({ free: 250, store: true, categories: 0, has: { ...plenty, gsc: 0 } });
    expect(countsOf(plan)).toMatchObject({ catalog: 0, gsc: 0, keywords: 165 });
    expect(stateOf(plan, 'catalog')).toBe('closed');
    expect(countsOf(planFill({ free: 250, store: true, categories: 5, has: plenty })).catalog).toBe(
      40,
    );
  });

  it("keeps a new brand's ChatGPT shares for tomorrow", () => {
    const has = { gsc: 0, fanout: 0, follow_up: 0 };
    const plan = planFill({ free: 250, store: false, has, young: true });
    expect(countsOf(plan)).toMatchObject({ keywords: 110, fanout: 50, follow_up: 40 });
    expect(stateOf(plan, 'fanout')).toBe('tomorrow');
    // One with answers for long and none of them: closed.
    expect(stateOf(planFill({ free: 250, store: false, has }), 'fanout')).toBe('closed');
  });

  it('always adds up to the free slots, at most 250', () => {
    for (const free of [0, 1, 7, 47, 99, 100, 183, 2600]) {
      for (const store of [true, false]) {
        const plan = planFill({ free, store, categories: 9, has: plenty });
        expect(plan.total).toBe(Math.min(250, free));
        expect(plan.sources.reduce((sum, s) => sum + s.count, 0)).toBe(plan.total);
      }
    }
  });
});

describe('stageCalls', () => {
  it('asks for the whole share, buying questions most', () => {
    expect(stageCalls(90, true)).toEqual([
      { stage: 'choose', count: 50 },
      { stage: 'compare', count: 27 },
      { stage: 'learn', count: 13 },
    ]);
    expect(stageCalls(1, false)).toEqual([{ stage: 'choose', count: 1 }]);
  });
});
