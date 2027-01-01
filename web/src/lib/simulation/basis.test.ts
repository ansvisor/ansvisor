import { expect, it } from 'vitest';
import { PROMPT_ORIGIN_IDS } from '@/lib/prompt-origin';
import {
  askedFirst,
  basisGroups,
  levelOf,
  MIN_SEARCHES,
  plainBasis,
  promptBasis,
  type BasisById,
} from './basis';

const high = (total: number) => ({ bars: 5, level: 'high' as const, total });

it('takes what people wrote or searched as a basis, and nothing else by its source', () => {
  const asked = PROMPT_ORIGIN_IDS.filter((id) => promptBasis(id, undefined).asked);
  expect([...asked].sort()).toEqual(
    ['ga', 'gsc', 'import', 'keyword_import', 'manual', 'paa'].sort(),
  );
});

it('takes a suggestion with a high Demand as a basis only when it is searched enough', () => {
  expect(promptBasis('agents', high(MIN_SEARCHES)).asked).toBe(true);
  // High only ranks it among the brand's own prompts.
  expect(promptBasis('agents', high(MIN_SEARCHES - 1))).toEqual({
    asked: false,
    source: 'agents',
    demand: { level: 'high', bars: 5 },
  });
  expect(promptBasis('library', { bars: 3, level: 'medium', total: 9000 }).asked).toBe(false);
});

it('tells no searches from none measured, and a source not recorded from a suggestion', () => {
  const none = promptBasis('unknown', { bars: 0, level: 'low', total: 0 });
  const unmeasured = promptBasis('unknown', undefined);
  expect([none.demand, unmeasured.demand]).toEqual(['none', 'unmeasured']);
  expect([levelOf(none), levelOf(unmeasured), levelOf(undefined)]).toEqual([
    'low',
    undefined,
    undefined,
  ]);
  expect(plainBasis(unmeasured)).toEqual({
    asked_for: 'guess',
    source: 'not recorded',
    google_demand: 'not measured yet',
  });
  expect(plainBasis(undefined)).toBeUndefined();
});

it('puts those with a basis first and leaves the rest in order', () => {
  const one = (id: string, source?: 'gsc' | 'agents') => ({
    id,
    basis: source && promptBasis(source, undefined),
  });
  const list = [one('a', 'agents'), one('b'), one('c', 'gsc'), one('d', 'gsc')];
  expect(list.sort(askedFirst).map((p) => p.id)).toEqual(['c', 'd', 'a', 'b']);
});

it('averages prompts with a basis and guesses apart, each prompt once', () => {
  const bases: BasisById = {
    a: promptBasis('gsc', undefined),
    b: promptBasis('manual', undefined),
    c: promptBasis('agents', undefined),
  };
  const row = (promptId: string | null, share: number) => ({
    promptKey: `${promptId}@TR`,
    promptId,
    share,
  });
  const asked = [row('a', 10), row('a', 30), row('b', 50)];
  expect(basisGroups([...asked, row('c', 8), row(null, 90)], bases)).toEqual([
    { asked: true, prompts: 2, share: 35 },
    { asked: false, prompts: 1, share: 8 },
  ]);
  // One kind alone has nothing to be weighed against.
  expect(basisGroups(asked, bases)).toEqual([]);
  expect(basisGroups(asked, {})).toEqual([]);
});
