import { describe, expect, it } from 'vitest';
import { ASSUMPTIONS } from './assumptions.js';
import {
  CHOOSE_BEHAVIOURS,
  DEFAULT_CHOOSE,
  DEFAULT_INFORM,
  INFORM_BEHAVIOURS,
} from './behaviours.js';
import {
  TRIES,
  checkOf,
  checksOf,
  effectsOf,
  exampleTry,
  makeTries,
  openChanges,
  overBudget,
  sumUp,
} from './rules.js';

const pick = (...ids) => CHOOSE_BEHAVIOURS.filter((b) => ids.includes(b.id));
const FULL = { fits: true, price: 2000, speed: 2, features: 5, rating: 4.4, returns: { days: 14 } };
const company = (id, facts = {}, rest = {}) => ({
  id,
  places: [1],
  facts: { ...FULL, ...facts },
  ...rest,
});
const own = (facts, rest) => company('us', facts, { own: true, ...rest });
const task = (candidates, rest = {}) => ({
  kind: 'choose',
  conditions: { budget: 3000, days: 3 },
  candidates,
  behaviours: pick(...DEFAULT_CHOOSE),
  seed: 41,
  ...rest,
});
const result = (research, options) => sumUp(makeTries(research, options), research.candidates);

describe('makeTries', () => {
  it('splits 100 tries evenly over the behaviours', () => {
    const tries = makeTries(task([own()], { behaviours: pick('cheapest', 'trust', 'first') }));
    expect(tries).toHaveLength(TRIES);
    const counts = Object.values(result(task([own()])).steps).map((s) => s.tries);
    expect(counts).toEqual([100, 25, 25, 25, 25]);
  });

  it('gives the same tries for the same research and seed, others for another seed', () => {
    const research = task([own(), company('a'), company('b', { price: 1500 })]);
    expect(makeTries(research)).toEqual(makeTries({ ...research }));
    expect(makeTries(research)).not.toEqual(makeTries({ ...research, seed: 42 }));
  });

  it('treats the own brand as any other', () => {
    const named = (isOwn) => [
      { ...company('us', { price: 1900 }), own: isOwn },
      company('a'),
      company('b', { rating: 4.8 }),
    ];
    expect(result(task(named(true))).chosen).toEqual(result(task(named(false))).chosen);
  });

  it('leaves a company’s own draws alone when another one joins', () => {
    const found = (research) => makeTries(research).map((t) => t.found.includes('us'));
    expect(found(task([own()]))).toEqual(found(task([own(), company('a'), company('b')])));
  });

  it('never comes across a company that was in no result', () => {
    const { steps, chosen } = result(task([own({}, { places: [] }), company('a')]));
    expect(steps['*'].reached.us).toEqual([0, 0, 0, 0]);
    expect(steps['*'].loss).toEqual({ step: 'search', lost: 100 });
    expect(chosen.us).toBe(0);
  });

  it('comes across one more often the higher and the more often it is found', () => {
    const seen = (places) => result(task([own({}, { places })])).steps['*'].reached.us[0];
    expect(seen([1])).toBeGreaterThan(seen([8]));
    expect(seen([8, 8, 8])).toBeGreaterThan(seen([8]));
    expect(seen([30])).toBeGreaterThan(0);
  });

  it('opens no closed page, and no more pages than an agent does', () => {
    const many = Array.from({ length: 12 }, (_, i) => company(`c${i}`));
    for (const t of makeTries(task(many, { behaviours: pick('cheapest', 'first') }))) {
      const most = t.behaviour === 'first' ? ASSUMPTIONS.opensFirst : ASSUMPTIONS.opens;
      expect(t.opened.length).toBeLessThanOrEqual(most);
    }
    const shut = result(task([own({}, { closed: true }), company('a')]));
    expect(shut.steps['*'].reached.us.slice(1)).toEqual([0, 0, 0]);
  });

  it('drops a company that doesn’t meet a condition, whatever else it offers', () => {
    for (const facts of [{ price: 3001 }, { speed: 4 }, { fits: false }]) {
      expect(result(task([own({ price: 1, rating: 5, ...facts }), company('a')])).chosen.us).toBe(
        0,
      );
    }
  });

  it('drops what isn’t on the page for a strict agent, and scores it lower for the others', () => {
    const silent = [own({ speed: null }), company('a', { speed: 3 })];
    const strict = result(task(silent, { behaviours: pick('strict') }));
    expect(strict.chosen.us).toBe(0);
    const others = pick('cheapest', 'trust');
    const without = result(task(silent, { behaviours: others })).chosen.us;
    const withIt = result(task([own(), silent[1]], { behaviours: others })).chosen.us;
    expect(without).toBeGreaterThan(0);
    expect(without).toBeLessThan(withIt);
  });

  it('chooses nobody when none fits', () => {
    const { nobody, chosen } = result(task([own({ fits: false }), company('a', { price: 9000 })]));
    expect(nobody).toBe(100);
    expect(chosen).toEqual({ us: 0, a: 0 });
  });

  it.each([
    ['cheapest', { price: 1000 }],
    ['fastest', { speed: 1 }],
    ['features', { features: 6, rating: 5 }],
    ['trust', { rating: 5 }],
    ['returns', { returns: { free: true } }],
  ])('%s mostly takes the best at what it looks at', (id, better) => {
    const worst = { price: 2900, speed: 3, features: 1, rating: 3.6, returns: { days: 7 } };
    const research = task([own({ ...worst, ...better }), company('a', worst)], {
      behaviours: pick(id),
    });
    expect(result(research).chosen.us).toBeGreaterThan(result(research).chosen.a * 2);
  });

  it('takes the first that fits, without comparing', () => {
    const tries = makeTries(
      task([own({ price: 2999 }), company('a', { price: 10 })], { behaviours: pick('first') }),
    );
    for (const t of tries) expect(t.chosen).toBe(t.passed[0] ?? null);
  });

  it('weighs an own behaviour’s wish for that behaviour alone', () => {
    const local = { id: 'b1', priorities: ['price'], decides: 'compare', wish: true };
    const chosen = (wish, behaviour) =>
      result(
        task([own({ wishes: { b1: wish } }), company('a', { wishes: { b1: null } })], {
          behaviours: [behaviour],
        }),
      ).chosen.us;
    expect(chosen(true, local)).toBeGreaterThan(chosen(null, local));
    expect(chosen(null, local)).toBeGreaterThan(chosen(false, local));
    expect(chosen(false, pick('cheapest')[0])).toBe(chosen(true, pick('cheapest')[0]));
    expect(chosen(null, { ...local, decides: 'strict' })).toBe(0);
  });

  it('makes none without a behaviour or a company', () => {
    expect(makeTries(task([]))).toEqual([]);
    expect(makeTries(task([own()], { behaviours: [] }))).toEqual([]);
  });
});

describe('sumUp', () => {
  it('counts each try once: a company chosen, or nobody', () => {
    const { chosen, nobody } = result(
      task([
        own({ speed: null }),
        company('a', { price: 2900 }),
        company('b', {}, { places: [9] }),
      ]),
    );
    expect(Object.values(chosen).reduce((s, n) => s + n, 0) + nobody).toBe(100);
  });

  it('never has more at a step than at the one before, for all and for each behaviour', () => {
    const { steps } = result(task([own({ speed: null }), company('a'), company('b')]));
    for (const { reached } of Object.values(steps)) {
      for (const n of Object.values(reached)) expect(n).toEqual([...n].sort((a, b) => b - a));
    }
  });

  it('marks the step where the own brand loses the most', () => {
    const { steps } = result(
      task([own({ speed: null }), company('a')], { behaviours: pick('strict') }),
    );
    expect(steps['*'].loss.step).toBe('conditions');
  });
});

describe('what-if', () => {
  const research = task([
    own({ speed: null, returns: null }, { places: [7] }),
    company('a'),
    company('b', { price: 2500 }),
  ]);

  it('offers only what wasn’t found: never a price over the budget', () => {
    expect(openChanges(research)).toEqual(['found', 'speed', 'returns']);
    expect(openChanges(task([own({ price: 9000 })]))).toEqual([]);
    expect(makeTries(task([own({ price: 9000 })]), { changes: ['price'] })).toEqual(
      makeTries(task([own({ price: 9000 })])),
    );
  });

  it('offers a page for the search alone when the brand was in no result, and opening when closed', () => {
    expect(openChanges(task([own({ speed: null }, { places: [] })]))).toEqual(['found']);
    expect(openChanges(task([own({}, { closed: true })]))).toEqual(['open']);
    expect(openChanges(task([company('a')]))).toEqual([]);
  });

  it('puts the one that brings the most first, none making it worse', () => {
    const effects = effectsOf(research);
    expect(effects.map((e) => e.change).sort()).toEqual(['found', 'returns', 'speed']);
    const most = effects.map((e) => Math.max(e.more, e.together));
    expect(most).toEqual([...most].sort((a, b) => b - a));
    expect(Math.min(...effects.map((e) => e.more))).toBeGreaterThanOrEqual(0);
    expect(effects[0]).toMatchObject({ change: 'speed', effect: 'high' });
  });

  it('counts what only helps together with the others, and nothing under a price over the budget', () => {
    const strict = { behaviours: pick('strict'), conditions: { budget: 3000, days: 3 } };
    const effects = effectsOf(task([own({ speed: null, price: null }), company('a')], strict));
    const of = (change) => effects.find((e) => e.change === change);
    expect(of('speed')).toMatchObject({ more: 0 });
    expect(of('speed').together).toBeGreaterThan(0);
    const dear = effectsOf(task([own({ speed: null, price: 9000 }), company('a')], strict));
    expect(dear.every((e) => !e.more && !e.together)).toBe(true);
  });

  it('tries a price over the budget at the budget, for those that look at it too', () => {
    const dear = task([own({ price: 9000 }), company('a')]);
    expect(overBudget(dear)).toEqual({ price: 9000, budget: 3000 });
    expect(result(dear).chosen.us).toBe(0);
    expect(makeTries(dear, { changes: ['budget'] })).toEqual(
      makeTries(task([own({ price: 3000 }), company('a')])),
    );
    for (const facts of [{ price: null }, { price: 3000 }])
      expect(overBudget(task([own(facts)]))).toBeNull();
    expect(overBudget(task([own({ price: 9000 })], { conditions: {} }))).toBeNull();
    expect(overBudget(task([company('a')]))).toBeNull();
  });

  it('changes the own brand alone', () => {
    const before = makeTries(research);
    const after = makeTries(research, { changes: ['found', 'speed', 'returns'] });
    const rivals = (tries) => tries.map((t) => t.found.filter((id) => id !== 'us').sort());
    expect(rivals(after)).toEqual(rivals(before));
  });
});

describe('a question', () => {
  const source = (id, facts, rest) => ({
    id,
    places: [1],
    facts: { fits: true, ...facts },
    ...rest,
  });
  const question = (candidates) => ({
    kind: 'inform',
    candidates,
    behaviours: INFORM_BEHAVIOURS.filter((b) => DEFAULT_INFORM.includes(b.id)),
    seed: 7,
  });
  const us = (facts) => source('us', facts, { own: true });
  const guide = source('guide', { steps: true, expert: true, name: 'absent' });

  it('has one condition: the page answers it', () => {
    expect(checksOf({ kind: 'inform', conditions: { budget: 5 } })).toEqual(['fits']);
    const { chosen } = result(question([us({ fits: 'partly' }), source('no', { fits: false })]));
    expect(chosen.no).toBe(0);
    expect(chosen.us).toBeGreaterThan(0);
  });

  it('counts being a source apart from being named', () => {
    const { chosen, names } = result(question([us({ name: 'absent' }), guide]));
    const { recommended, named, link } = names.us;
    expect(recommended + named + link).toBeGreaterThanOrEqual(chosen.us);
    expect(link).toBeGreaterThan(recommended + named);
    expect(result(task([own()])).names).toBeNull();
  });

  it('shows what making the product part of the answer brings: the name, not the source', () => {
    const research = question([us({ steps: true, name: 'aside' }), guide]);
    const [before, after] = [[], ['name']].map((changes) => result(research, { changes }));
    expect(after.chosen).toEqual(before.chosen);
    expect(after.names.us.recommended).toBeGreaterThan(before.names.us.recommended);
    expect(effectsOf(research).find((e) => e.change === 'name').more).toBeGreaterThan(0);
  });

  it('writes the name of a brand its sources name, though that brand is no source', () => {
    const away = source('us', {}, { own: true, places: [] });
    const saying = (how) => source('guide', { steps: true, brands: { us: how } });
    const names = (how) => result(question([away, saying(how)]));
    const [praised, aside] = [names('recommended'), names('named')];
    expect(praised.chosen.us).toBe(0);
    expect(praised.names.us.link).toBe(0);
    expect(praised.names.us.recommended).toBeGreaterThan(aside.names.us.recommended);
    expect(aside.names.us.named).toBeGreaterThan(0);
    // Nothing else moves with it.
    expect(praised.names.guide).toEqual(aside.names.guide);
    expect(result(question([away, guide])).names.us).toEqual({ recommended: 0, named: 0, link: 0 });
  });

  it('rests on a few sources at most', () => {
    const many = Array.from({ length: 9 }, (_, i) => source(`s${i}`, { steps: true }));
    for (const t of makeTries(question(many))) {
      expect(Object.keys(t.names).length).toBeLessThanOrEqual(ASSUMPTIONS.sources);
      if (t.chosen) expect(t.names).toHaveProperty(t.chosen);
    }
  });
});

describe('the rest', () => {
  it('reads a condition from the facts', () => {
    const conditions = { budget: 100, days: 2, place: true };
    expect(checksOf({ kind: 'choose', conditions })).toEqual(['fits', 'price', 'speed', 'place']);
    expect(checkOf('price', { price: 100 }, conditions)).toBe(true);
    expect(checkOf('speed', { speed: 3 }, conditions)).toBe(false);
    expect(checkOf('place', {}, conditions)).toBeNull();
  });

  it('shows a try in which the own page was opened, when there is one', () => {
    const tries = makeTries(task([own({}, { places: [9] }), company('a'), company('b')]));
    expect(exampleTry(tries, 'trust', 'us').opened).toContain('us');
    expect(exampleTry(tries, 'nothing', 'us')).toBeNull();
  });

  it('has the first behaviours on, all of them real', () => {
    const ids = CHOOSE_BEHAVIOURS.map((b) => b.id);
    expect(ids).toHaveLength(8);
    expect(ids).toEqual(expect.arrayContaining(DEFAULT_CHOOSE));
    expect(DEFAULT_INFORM).toHaveLength(4);
  });
});
