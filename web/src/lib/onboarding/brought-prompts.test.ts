import { describe, expect, it } from 'vitest';
import { bringPrompts, waitingPicks } from './brought-prompts';

const row = (text: string, topic: string | null = null, regions: string[] = []) => ({
  text,
  topic,
  tags: [],
  regions,
});

describe('bringPrompts', () => {
  it('ticks them under their topics, known names kept, none listed twice', () => {
    const { groups, topics } = bringPrompts(
      [{ topic: 'Tea', prompts: [{ text: 'best chai', picked: false }] }],
      [row('Best chai', 'tea'), row('best oolong', 'tea'), row('best mug', 'Mugs'), row('why?')],
      ['Tea', 'Coffee'],
      'Imported',
    );
    expect(topics).toEqual(['Tea', 'Mugs', 'Imported']);
    expect(groups.map((g) => [g.topic, g.prompts.map((p) => [p.text, p.picked])])).toEqual([
      [
        'Tea',
        [
          ['best chai', false],
          ['best oolong', true],
        ],
      ],
      ['Mugs', [['best mug', true]]],
      ['Imported', [['why?', true]]],
    ]);
  });
});

describe('waitingPicks', () => {
  it('counts a place per country, and all after the first that does not fit', () => {
    const { groups } = bringPrompts(
      [],
      [row('a', 'T'), row('b', 'T', ['US', 'DE']), row('c', 'T')],
      [],
      'Imported',
    );
    expect(waitingPicks(groups, 2)).toBe(2);
    expect(waitingPicks(groups, 4)).toBe(0);
    expect(waitingPicks(groups, null)).toBe(0);
  });
});
