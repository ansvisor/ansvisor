import { describe, expect, it, vi } from 'vitest';

// The repeat key comes from topic-prompts-scale.js, which reads the database elsewhere.
vi.mock('../config/supabase.js', () => ({ default: {} }));

import { groupKeywords } from './keyword-groups.js';
import { MAX_NEW_TOPICS, assignTopics } from './keyword-topics.js';

/** Which topic a keyword group's prompts go under, and how few new ones a list makes. */

const kw = (...texts) => texts.map((text) => ({ text, volume: null }));
const group = (label, ...texts) => ({ label, keywords: kw(...texts) });
const topics = (...names) => names.map((name) => ({ id: `id:${name}`, name }));
const names = (assigned) => assigned.map((t) => t.name);

describe('assignTopics', () => {
  it('uses a brand topic a group mostly fits, instead of a near copy', () => {
    const groups = [
      group(
        'Running footwear',
        'running footwear men',
        'running footwear',
        'best running footwear',
      ),
    ];
    expect(assignTopics(groups, topics('Running shoes', 'Tents'))).toEqual([
      { id: 'id:Running shoes', name: 'Running shoes' },
    ]);
  });

  it('is not led by a word most of the brand’s topics hold', () => {
    const groups = [group('Tennis', 'tennis shoes', 'tennis shoes men', 'tennis shoes kids')];
    const own = topics('Running shoes', 'Trail shoes', 'Kids shoes');
    expect(assignTopics(groups, own)).toEqual([{ id: null, name: 'Tennis' }]);
  });

  it('gives groups split from one the same topic', () => {
    const groups = [
      group('Boots', 'boots a', 'boots b', 'boots c'),
      group('Boots · Leather', 'leather boots a', 'leather boots b', 'leather boots c'),
      group('Boots · Winter', 'winter boots a', 'winter boots b', 'winter boots c'),
    ];
    expect(names(assignTopics(groups, []))).toEqual(['Boots', 'Boots', 'Boots']);
  });

  it('keeps a topic already decided, and forces no group under another one past the limit', () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      group(`Word${i}x`, `word${i}x aa`, `word${i}x bb`, `word${i}x cc`),
    );
    many[20].topicName = 'Kept';
    const got = assignTopics(many, []);
    expect(got[20]).toEqual({ id: null, name: 'Kept' });
    expect(names(got).filter((_, i) => i !== 20)).toEqual(
      many.filter((_, i) => i !== 20).map((g) => g.label),
    );
  });

  it('never puts a group past the limit under a topic it has nothing to do with', () => {
    const many = Array.from({ length: MAX_NEW_TOPICS }, (_, i) =>
      group(`Word${i}x`, `word${i}x aa${i}`, `word${i}x bb${i}`, `word${i}x cc${i}`),
    );
    const late = group('Honda civic', 'honda civic', 'honda civic 2026', 'honda civic sedan');
    expect(assignTopics([...many, late], topics('Motorbikes')).at(-1)).toEqual({
      id: null,
      name: 'Honda civic',
    });
  });

  it('is not led by a word many of the list’s groups hold', () => {
    const sale = (thing) => group(thing, `sale ${thing} a`, `sale ${thing} b`, `sale ${thing} c`);
    const got = assignTopics([sale('opel'), sale('boat'), sale('land')], topics('Sale flat'));
    expect(got.some((t) => t.name === 'Sale flat')).toBe(false);
    // Split from one large group too, where they are one subject.
    const split = ['opel', 'boat', 'land'].map((thing) => ({
      ...sale(thing),
      label: `Sale · ${thing}`,
    }));
    expect(names(assignTopics(split, topics('Sale flat')))).toEqual(['Sale', 'Sale', 'Sale']);
  });

  it('puts a group past the limit with the closest topic', () => {
    const many = Array.from({ length: 10 }, (_, i) =>
      group(`Word${i}x`, `word${i}x aa${i}`, `word${i}x bb${i}`, `word${i}x cc${i}`),
    );
    const late = group('Late', 'late aa7 bb7', 'late aa7 bb7 men', 'late aa7 bb7 kids');
    expect(assignTopics([...many, late], [])[10].name).toBe('Word7x');
  });

  it('makes no wrong topic for a short list of unrelated keywords, and none beside a fitting one', () => {
    const list = kw('trail shoes', 'wool socks', 'camping stove', 'head torch', 'rain jacket');
    const alone = groupKeywords(list).groups;
    expect(names(assignTopics(alone, []))).toEqual(alone.map((g) => g.label));
    const own = topics('Socks', 'Camping', 'Shoes', 'Torch', 'Jackets');
    const { groups } = groupKeywords(list, { topics: own });
    expect(assignTopics(groups, own).every((t) => t.id)).toBe(true);
  });

  it('names no topic after the "other" group', () => {
    const list = Array.from({ length: 150 }, (_, i) => `solo${i}y thing${i}y`);
    const { groups } = groupKeywords(kw(...list, 'red boots', 'blue boots', 'green boots'));
    expect(groups.at(-1).other).toBe(true);
    expect(names(assignTopics(groups, []))).toEqual(['Boots', 'Boots']);
  });
});
