import { describe, expect, it } from 'vitest';
import { briefDocBlocks } from './brief-doc';

/** A brief as a Doc (#2173): its fields, outline and keywords, in the Brief tab's order. */
describe('briefDocBlocks', () => {
  const input = {
    title: 'Brief – Flat feet',
    rows: [
      ['Goal', 'Rank for flat feet'],
      ['Angle', ''],
    ] as [string, string][],
    outlineLabel: 'Outline',
    sections: [
      {
        heading: 'What flat feet need',
        answer: 'Answer first: arch support',
        points: ['Firm arch', 'Stable heel'],
        facts: ['Study: 1 in 4 · Source to find'],
      },
      { heading: 'Top picks', answer: null, points: [], facts: [] },
    ],
    keywordsLabel: 'Keywords',
    keywords: ['flat feet', 'stability shoes'],
  };

  it('lays the brief out as headings, a table, lists of their own and the keywords', () => {
    expect(briefDocBlocks(input)).toEqual([
      { kind: 'heading', level: 1, runs: [{ text: 'Brief – Flat feet' }] },
      {
        kind: 'table',
        rows: [
          {
            header: false,
            cells: [[{ text: 'Goal', bold: true }], [{ text: 'Rank for flat feet' }]],
          },
        ],
      },
      { kind: 'heading', level: 2, runs: [{ text: 'Outline' }] },
      { kind: 'heading', level: 3, runs: [{ text: 'What flat feet need' }] },
      { kind: 'paragraph', runs: [{ text: 'Answer first: arch support', italics: true }] },
      { kind: 'item', ordered: false, level: 0, list: 1, n: 1, runs: [{ text: 'Firm arch' }] },
      { kind: 'item', ordered: false, level: 0, list: 1, n: 2, runs: [{ text: 'Stable heel' }] },
      {
        kind: 'item',
        ordered: false,
        level: 0,
        list: 2,
        n: 1,
        runs: [{ text: 'Study: 1 in 4 · Source to find' }],
      },
      { kind: 'heading', level: 3, runs: [{ text: 'Top picks' }] },
      { kind: 'heading', level: 2, runs: [{ text: 'Keywords' }] },
      { kind: 'paragraph', runs: [{ text: 'flat feet, stability shoes' }] },
    ]);
  });

  it('leaves out an empty outline, keywords and every empty field', () => {
    expect(
      briefDocBlocks({ ...input, rows: [['Angle', ' ']], sections: [], keywords: [] }),
    ).toEqual([{ kind: 'heading', level: 1, runs: [{ text: 'Brief – Flat feet' }] }]);
  });
});
