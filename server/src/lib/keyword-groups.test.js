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
  withAiNames,
  keywordLabel,
  GROUPS_PER_CALL,
  MAX_GROUP_SIZE,
  OTHER_GROUP,
  callBatches,
  coveredByTracked,
  groupKeywords,
  importCaps,
  keywordTokens,
  rankGroups,
  startsTicked,
  stem,
  roundParts,
  partBatches,
  keywordKey,
  withinMost,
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

  it('leaves a broad keyword open when only a much narrower prompt holds its words', () => {
    const narrow = 'I want a clean automatic car for sale in Izmir under 900000 for a student';
    const covered = coveredByTracked([narrow]);
    expect(covered(keywordTokens('car for sale'))).toBe(false);
    expect(covered(keywordTokens('clean automatic car for sale izmir'))).toBe(true);
    expect(
      coveredByTracked([narrow, 'Find me a car for sale'])(keywordTokens('car for sale')),
    ).toBe(true);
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
      ...Array.from({ length: 100 }, (_, i) => kw(`sleeping pad ${i}`)),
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
    ['a trial without a card', { noCardTrial: true, limits: { maxPrompts: 25 } }, 50, 10, 2],
    ['a trial', { trial: true, limits: { maxPrompts: 250 } }, 50, 10, 2],
    ['Starter', { limits: { maxPrompts: 50 } }, 50, 10, 2],
    ['Growth', { limits: { maxPrompts: 250 } }, 100, 20, 4],
    ['Enterprise', { limits: { maxPrompts: 3000 } }, 250, 50, 10],
    ['self-hosted', { limits: { maxPrompts: -1 } }, 250, 50, 10],
  ])('%s', (_name, plan, prompts, groups, calls) => {
    expect(importCaps(plan)).toEqual({ prompts, groups, calls });
  });

  it('takes more groups at 3 prompts a group', () => {
    expect(importCaps({ limits: { maxPrompts: 250 } }, 3)).toEqual({
      prompts: 100,
      groups: 33,
      calls: 7,
    });
  });
});

describe('withinMost', () => {
  const part = (id, want, keywords = []) => ({ id, want, keywords });

  it('keeps the first parts whole and cuts the one the allowance ends in', () => {
    const parts = [part('a', 5), part('b', 5), part('c', 5)];
    expect(withinMost(parts, 15)).toEqual(parts);
    expect(withinMost(parts, 7)).toEqual([part('a', 5), part('b', 2)]);
    expect(withinMost(parts, 0)).toEqual([]);
  });

  it('writes whole keywords only when each gets its number', () => {
    const parts = [part('a', 9, [kw('x'), kw('y'), kw('z')])];
    expect(withinMost(parts, 7, 3)).toEqual([part('a', 6, [kw('x'), kw('y')])]);
    expect(withinMost(parts, 2, 3)).toEqual([]);
  });
});

describe('startsTicked and callBatches', () => {
  it('ticks each group but one passed over, and the other group only when it is all there is', () => {
    expect(startsTicked({ key: 'a' }, 3)).toBe(true);
    expect(startsTicked({ key: 'a', skipped: true }, 3)).toBe(false);
    expect(startsTicked({ key: OTHER_GROUP, other: true }, 3)).toBe(false);
    expect(startsTicked({ key: OTHER_GROUP, other: true }, 0)).toBe(true);
  });

  it(`batches ${GROUPS_PER_CALL} groups a call`, () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ key: String(i) }));
    expect(callBatches(many).map((b) => b.length)).toEqual([5, 5, 2]);
  });
});

describe('a short list', () => {
  const list = (n) =>
    Array.from({ length: n }, (_, i) => ({ text: `solo${i}y thing${i}y`, volume: null }));
  const run = (n, options) => groupKeywords(list(n), options).groups;

  it('gives every keyword a group of its own while the round has room', () => {
    expect(run(5, { maxGroups: 10, promptsPerGroup: 5 }).map((g) => g.size)).toEqual([
      1, 1, 1, 1, 1,
    ]);
  });

  it('puts a few together when it has not, never more than get a prompt each', () => {
    expect(run(40, { maxGroups: 10, promptsPerGroup: 5 }).map((g) => g.size)).toEqual(
      Array(10).fill(4),
    );
    const sizes = run(100, { maxGroups: 5, promptsPerGroup: 3 }).map((g) => g.size);
    expect(Math.max(...sizes)).toBe(3);
    expect(sizes.reduce((a, b) => a + b)).toBe(100);
  });

  it('never ends a long list of unrelated keywords with nothing to write', () => {
    const groups = run(1000, { maxGroups: 10, promptsPerGroup: 5 });
    expect(groups.filter((g) => !g.other)).toHaveLength(10);
    expect(groups.at(-1)).toEqual(expect.objectContaining({ other: true, size: 950 }));
  });
});

describe('AI assistants’ names', () => {
  it.each([
    ['Chatgpt ads', 'ChatGPT ads'],
    ['Chat gpt login', 'ChatGPT login'],
    ['Seo openai deepseek', 'Seo OpenAI DeepSeek'],
    ['Google ai mode', 'Google AI Mode'],
    ['Google ai overviews', 'Google AI Overviews'],
    ['Claude, gemini, grok', 'Claude, Gemini, Grok'],
    ['Perplexity vs copilot', 'Perplexity vs Copilot'],
    ['Meta ai · gpt 5', 'Meta AI · GPT 5'],
  ])('%s → %s', (typed, name) => {
    expect(withAiNames(typed)).toBe(name);
  });

  it('leaves words that only hold one, and "ai" alone, as they are', () => {
    for (const name of ['Scarpe ai saldi', 'Mistralian wind', 'Geminis tent'])
      expect(withAiNames(name)).toBe(name);
  });

  it('spells them in a group’s name and a single keyword’s', () => {
    const texts = ['chatgpt ads cost', 'chatgpt ads examples', 'chatgpt ads manager'];
    const { groups } = groupKeywords(texts.map((text) => ({ text, volume: null })));
    expect(groups[0].label).toBe('ChatGPT ads');
    expect(keywordLabel({ text: 'chatgpt plugins' })).toBe('ChatGPT plugins');
  });
});

describe('keywordKey', () => {
  it('is one for keywords that say the same', () => {
    expect(keywordKey('used cars')).toBe(keywordKey('car, used'));
    expect(keywordKey('used car')).not.toBe(keywordKey('new car'));
  });
});

describe('a round’s parts and calls', () => {
  const words = (n) =>
    Array.from({ length: n }, (_, i) => ({ text: `word${i} thing`, volume: null }));

  it('splits a large group, and fills calls by prompts and by groups', () => {
    const parts = roundParts([{ id: 'a', want: 30, keywords: words(40) }]);
    expect(parts.map((p) => [p.want, p.keywords.length])).toEqual([
      [15, 20],
      [15, 20],
    ]);
    expect(partBatches(parts)).toHaveLength(2);
    const small = Array.from({ length: 12 }, (_, i) => ({ id: i, want: 1, keywords: words(3) }));
    expect(partBatches(roundParts(small)).map((b) => b.length)).toEqual([10, 2]);
  });

  it('gives each keyword its number of prompts, up to the group’s', () => {
    const [part, ...more] = roundParts([{ want: 6, keywords: words(5) }], { perKeyword: 3 });
    expect(more).toEqual([]);
    expect([part.want, part.keywords.length]).toEqual([6, 2]);
  });

  it('writes many prompts of a picked keyword from the angles its stages allow', () => {
    const picked = (want, stages) =>
      roundParts([{ picked: true, want, keywords: words(1), stage: null }], { stages });
    const total = (parts) => parts.reduce((sum, p) => sum + p.want, 0);
    expect(picked(5)).toHaveLength(1);
    expect(picked(5)[0].angle).toBeUndefined();
    expect(new Set(picked(100).map((p) => p.angle)).size).toBe(7);
    expect(total(picked(100))).toBe(100);
    const learn = picked(100, ['learn']);
    expect(learn.every((p) => p.stage === 'learn' && p.want <= 15)).toBe(true);
    expect(total(learn)).toBe(100);
  });
});
