import { expect, it } from 'vitest';
import {
  actionKey,
  askedOf,
  comparedWith,
  silentOn,
  wayOf,
  weakestFirst,
  whoChosen,
  whoNamed,
  type AgentCompany,
  type AgentResult,
  type AgentTaskRow,
} from './agent-results';

const company = (id: string, over: Partial<AgentCompany> = {}): AgentCompany => ({
  id,
  own: id === 'b1',
  name: id,
  type: id === 'b1' ? 'own' : 'company',
  url: null,
  seen: true,
  state: null,
  facts: {},
  ...over,
});
const result = (
  chosen: Record<string, number>,
  over: Partial<AgentResult> = {},
  reached: Record<string, number[]> = {},
): AgentResult => ({
  id: 'x',
  runId: 'r',
  promptId: null,
  finishedAt: '2027-01-01',
  kind: 'choose',
  task: {
    text: 'Find boots',
    goal: 'buy',
    budget: 50,
    days: null,
    place: null,
    country: 'DE',
    currency: 'EUR',
  },
  found: true,
  reason: null,
  queries: [],
  companies: Object.keys(chosen).map((id) => company(id)),
  own: 'b1',
  behaviours: [],
  outcome: {
    tries: 100,
    chosen,
    nobody: 5,
    steps: { '*': { tries: 100, reached, loss: null } },
    names: null,
  },
  examples: null,
  changes: [],
  overBudget: null,
  ...over,
});

it('puts the brand first, then the four chosen most, and adds up the rest', () => {
  const who = whoChosen(result({ a: 1, b: 30, b1: 10, c: 20, d: 15, e: 9, f: 10, g: 0 }));
  expect(who.own).toBe(10);
  expect(who.others.map((o) => [o.company.id, o.times])).toEqual([
    ['b', 30],
    ['c', 20],
    ['d', 15],
    ['f', 10],
  ]);
  expect(who).toMatchObject({ rest: 10, nobody: 5 });
});

it('tells being named from being only linked', () => {
  const names = {
    b1: { recommended: 0, named: 0, link: 30 },
    a: { recommended: 5, named: 10, link: 1 },
    c: { recommended: 0, named: 0, link: 2 },
    d: { recommended: 0, named: 0, link: 0 },
  };
  const base = result({ b1: 30, a: 10, c: 0, d: 0 });
  const rows = whoNamed({ ...base, outcome: { ...base.outcome!, names } });
  expect(rows.map((r) => [r.company.id, r.total])).toEqual([
    ['b1', 0],
    ['a', 15],
    ['c', 0],
  ]);
  expect(whoNamed(base)).toEqual([]);
});

it('follows the brand from step to step', () => {
  const way = wayOf(result({ b1: 10 }, {}, { b1: [80, 60, 25, 10] }));
  expect(way.map((s) => [s.step, s.left, s.lost])).toEqual([
    ['search', 80, 20],
    ['page', 60, 20],
    ['conditions', 25, 35],
    ['choice', 10, 15],
  ]);
  // A behaviour that made no tries.
  expect(wayOf(result({ b1: 0 }), 'gone').map((s) => s.lost)).toEqual([0, 0, 0, 0]);
});

it('names what was asked for and isn’t on the brand’s page, unless the page wasn’t read', () => {
  const own = company('b1', { facts: { fits: true, price: null } });
  const base = result({ b1: 0 }, { companies: [own] });
  expect(askedOf(base)).toEqual(['fits', 'price']);
  expect(silentOn(base)).toEqual(['price']);
  for (const gone of [{ state: 'closed' as const }, { seen: false }])
    expect(silentOn({ ...base, companies: [{ ...own, ...gone }] })).toEqual([]);
});

it('compares the brand with those chosen, then those only read', () => {
  const shown = comparedWith(
    result({ a: 0, b: 0, c: 12, b1: 0 }, {}, { a: [9, 0, 0, 0], b: [9, 7, 0, 0], c: [9, 9, 9, 9] }),
  );
  expect(shown.map((c) => c.id)).toEqual(['b1', 'c', 'b']);
});

it('lists the weakest tasks first and those without a result last', () => {
  const row = (id: string, chosen: number, over: Partial<AgentTaskRow> = {}): AgentTaskRow => ({
    id,
    promptId: null,
    kind: 'choose',
    text: id,
    found: true,
    reason: null,
    tries: 100,
    chosen,
    named: null,
    rival: null,
    ...over,
  });
  const order = weakestFirst([row('none', 0, { found: false }), row('best', 40), row('worst', 2)]);
  expect(order.map((t) => t.id)).toEqual(['worst', 'best', 'none']);
});

it('tells two long addresses apart in the key of an action, within its length', () => {
  const long = (end: string) => actionKey(`https://shop.example/${'a'.repeat(300)}${end}`);
  expect(long('1')).not.toBe(long('2'));
  expect(long('1')).toBe(long('1'));
  expect(long('1').length).toBeLessThanOrEqual(190);
  expect(actionKey('r1:speed')).toBe('simulation:r1:speed');
});
