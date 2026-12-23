import { describe, expect, it, vi } from 'vitest';

// The repeat key comes from topic-prompts-scale.js, which reads the database elsewhere.
vi.mock('../config/supabase.js', () => ({ default: {} }));

/**
 * Grouping an imported keyword file with no model (#3645,
 * lib/keyword-groups.js): words and stems, keywords tracked prompts cover,
 * the brand's topics, groups by shared terms, large and small groups, the
 * ranking, the plan's cap and the batches one call each writes.
 */

import {
  GROUPS_PER_CALL,
  MAX_GROUP_SIZE,
  OTHER_GROUP,
  callBatches,
  coveredByTracked,
  groupKeywords,
  importCaps,
  keywordTokens,
  nextGroups,
  rankGroups,
  stem,
} from './keyword-groups.js';

const kw = (text, volume = null) => ({ text, volume });

describe('keywordTokens', () => {
  it('folds case and Turkish letters, drops common words and stems plurals', () => {
    expect(keywordTokens('Best Waterproof Tents for Families')).toEqual([
      'waterproof',
      'tent',
      'family',
    ]);
    expect(keywordTokens('En iyi kamp çadırları')).toEqual(['kamp', 'cadir']);
  });

  it('keeps numbers, which tell keywords apart', () => {
    expect(keywordTokens('2 person tent')).toEqual(['2', 'person', 'tent']);
  });
});

describe('stem', () => {
  it.each([
    ['tents', 'tent'],
    ['batteries', 'battery'],
    ['boxes', 'box'],
    ['glass', 'glass'],
    ['bus', 'bus'],
    ['cadirlar', 'cadir'],
    ['gas', 'gas'],
  ])('%s → %s', (word, expected) => {
    expect(stem(word)).toBe(expected);
  });
});

describe('coveredByTracked', () => {
  it('counts a keyword covered when one tracked prompt holds every word of it', () => {
    const covered = coveredByTracked(['What is the best 2 person tent for backpacking?']);
    expect(covered(keywordTokens('2 person tents'))).toBe(true);
    expect(covered(keywordTokens('backpacking tent'))).toBe(true);
    expect(covered(keywordTokens('3 person tent'))).toBe(false);
    expect(covered([])).toBe(false);
  });

  it('needs the words in the same prompt', () => {
    const covered = coveredByTracked(['hiking boots guide', 'waterproof jackets']);
    expect(covered(keywordTokens('waterproof hiking boots'))).toBe(false);
  });
});

describe('groupKeywords', () => {
  const topics = [
    { id: 't1', name: 'Hiking Boots' },
    { id: 't2', name: 'Boots' },
  ];

  it('puts a keyword under the most specific topic whose words it holds', () => {
    const { groups } = groupKeywords(
      [kw('waterproof hiking boots'), kw('hiking boots for women'), kw('rain boots')],
      { topics },
    );
    const byTopic = Object.fromEntries(groups.filter((g) => g.topic).map((g) => [g.topic.id, g]));
    expect(byTopic.t1.keywords.map((k) => k.text)).toEqual([
      'hiking boots for women',
      'waterproof hiking boots',
    ]);
    expect(byTopic.t2.keywords.map((k) => k.text)).toEqual(['rain boots']);
    expect(byTopic.t1.label).toBe('Hiking Boots');
  });

  it('leaves out keywords tracked prompts already cover, and counts them', () => {
    const { groups, covered } = groupKeywords(
      [kw('camping stove'), kw('camp stove'), kw('backpacking stove'), kw('stove for camping')],
      { trackedTexts: ['Which camping stove is best?'] },
    );
    expect(covered).toBe(2); // "camping stove" and "stove for camping"
    expect(
      groups
        .flatMap((g) => g.keywords)
        .map((k) => k.text)
        .sort(),
    ).toEqual(['backpacking stove', 'camp stove']);
  });

  it('groups the other keywords by the term they share, the longest first', () => {
    const { groups } = groupKeywords([
      kw('2 person tent', 900),
      kw('2 person tent waterproof', 300),
      kw('lightweight 2 person tent', 200),
      kw('sleeping pad', 500),
      kw('insulated sleeping pad', 400),
      kw('sleeping pads for side sleepers', 100),
    ]);
    const labels = groups.filter((g) => !g.other).map((g) => g.label);
    expect(labels).toEqual(['2 person tent', 'Sleeping pad']);
    expect(groups[0].volume).toBe(1400);
    expect(groups[0].keywords[0]).toEqual({ text: '2 person tent', volume: 900 });
  });

  it('sends keywords in groups too small to an "other" group, last', () => {
    const { groups } = groupKeywords([
      kw('sleeping pad'),
      kw('insulated sleeping pad'),
      kw('sleeping pad for winter'),
      kw('headlamp'),
      kw('trekking poles'),
    ]);
    const last = groups.at(-1);
    expect(last.other).toBe(true);
    expect(last.key).toBe(OTHER_GROUP);
    expect(last.keywords.map((k) => k.text).sort()).toEqual(['headlamp', 'trekking poles']);
  });

  it(`splits a group past ${MAX_GROUP_SIZE} keywords by its next term`, () => {
    const keywords = [
      ...Array.from({ length: 40 }, (_, i) => kw(`waterproof tent model ${i}`)),
      ...Array.from({ length: 40 }, (_, i) => kw(`family tent size ${i}`)),
    ];
    const { groups } = groupKeywords(keywords, { topics: [{ id: 't', name: 'Tents' }] });
    const tentGroups = groups.filter((g) => g.topic?.id === 't');
    expect(tentGroups.length).toBeGreaterThan(1);
    expect(tentGroups.every((g) => g.size <= MAX_GROUP_SIZE)).toBe(true);
    expect(tentGroups.reduce((n, g) => n + g.size, 0)).toBe(80);
  });

  it('handles 50,000 keywords in well under the request time', () => {
    const words = ['tent', 'boot', 'stove', 'pad', 'lamp', 'pole', 'bag', 'jacket'];
    const keywords = Array.from({ length: 50_000 }, (_, i) =>
      kw(`${words[i % 8]} ${words[(i >> 3) % 8]} brand${i % 500} size ${i}`, i % 1000),
    );
    const started = Date.now();
    const { groups } = groupKeywords(keywords, {
      topics: [{ id: 'a', name: 'Tents' }],
      trackedTexts: Array.from({ length: 3000 }, (_, i) => `best ${words[i % 8]} for hiking ${i}`),
    });
    expect(groups.length).toBeGreaterThan(10);
    expect(Date.now() - started).toBeLessThan(15_000);
  });

  it('counts keywords when the file has no volumes', () => {
    const { groups, withVolume } = groupKeywords([
      kw('camp stove'),
      kw('camp stove gas'),
      kw('camp stove small'),
    ]);
    expect(withVolume).toBe(false);
    expect(groups[0].volume).toBeNull();
    expect(groups[0].size).toBe(3);
  });
});

describe('rankGroups', () => {
  it('ranks by volume, then size, then name', () => {
    const g = (label, volume, size) => ({ label, volume, size });
    expect(
      rankGroups([g('b', 10, 1), g('a', 10, 1), g('c', 50, 1), g('d', 10, 9)]).map((x) => x.label),
    ).toEqual(['c', 'd', 'a', 'b']);
  });
});

describe('importCaps', () => {
  it.each([
    ['a trial without a card', { noCardTrial: true, limits: { maxPrompts: 25 } }, 25, 5, 1],
    ['a trial', { trial: true, limits: { maxPrompts: 250 } }, 100, 20, 4],
    ['Starter', { limits: { maxPrompts: 50 } }, 50, 10, 2],
    ['Growth', { limits: { maxPrompts: 250 } }, 250, 50, 10],
    ['Enterprise', { limits: { maxPrompts: 3000 } }, 500, 100, 20],
    ['self-hosted', { limits: { maxPrompts: -1 } }, 500, 100, 20],
  ])('%s', (_name, plan, prompts, groups, calls) => {
    expect(importCaps(plan)).toEqual({ prompts, groups, calls });
  });

  it('takes more groups at 3 prompts a group', () => {
    expect(importCaps({ limits: { maxPrompts: 250 } }, 3)).toEqual({
      prompts: 250,
      groups: 83,
      calls: 17,
    });
  });
});

describe('nextGroups and callBatches', () => {
  const groups = [{ key: 'a' }, { key: 'b' }, { key: 'c' }, { key: OTHER_GROUP, other: true }];

  it('takes the best groups not written yet, never the other group', () => {
    expect(nextGroups(groups, { written: new Set(['a']), max: 5 }).map((g) => g.key)).toEqual([
      'b',
      'c',
    ]);
    expect(nextGroups(groups, { max: 1 }).map((g) => g.key)).toEqual(['a']);
  });

  it(`batches ${GROUPS_PER_CALL} groups a call`, () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ key: String(i) }));
    expect(callBatches(many).map((b) => b.length)).toEqual([5, 5, 2]);
  });
});
