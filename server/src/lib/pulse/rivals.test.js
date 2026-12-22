import { describe, expect, it } from 'vitest';
import { rivalLink, standing, weekRivals } from './rivals.js';

describe('weekRivals', () => {
  it('puts the passes of a weekly pulse side by side, the widest gap first', () => {
    const metrics = {
      warnings: [
        { type: 'sharp_drop', key: 'sharp_drop' },
        {
          type: 'competitor_crossed',
          key: 'competitor_crossed:c1',
          competitorName: 'Acme',
          competitorRate: 57,
          brandRate: 56,
        },
        {
          type: 'competitor_crossed',
          key: 'competitor_crossed:c2',
          competitorName: 'Bravo',
          competitorRate: 60,
          brandRate: 56,
        },
        {
          type: 'competitor_crossed',
          key: 'competitor_crossed:c4',
          competitorName: ' ',
          competitorRate: 70,
          brandRate: 56,
        },
      ],
      highlights: [
        {
          type: 'competitor_overtaken',
          key: 'competitor_overtaken:c3',
          competitorName: 'Cedar',
          competitorRate: 51,
          brandRate: 56,
        },
      ],
    };
    expect(weekRivals(metrics)).toEqual({
      passedYou: [
        { id: 'c2', name: 'Bravo', theirs: 60, yours: 56 },
        { id: 'c1', name: 'Acme', theirs: 57, yours: 56 },
      ],
      youPassed: [{ id: 'c3', name: 'Cedar', theirs: 51, yours: 56 }],
    });
    expect(weekRivals(null)).toEqual({ passedYou: [], youPassed: [] });
  });
});

describe('standing', () => {
  const comp = (brandRate, rows) => ({
    brandRate,
    competitors: new Map(rows.map(([id, name, rate]) => [id, { id, name, rate }])),
  });

  it('places the brand among its named competitors, with the one to pass next', () => {
    const week = comp(56, [
      ['c1', 'Acme', 58],
      ['c2', 'Cedar', 70],
      ['c3', 'Bravo', 51],
      ['old', null, 90],
    ]);
    const before = comp(50, [
      ['c1', 'Acme', 52],
      ['c2', 'Cedar', 60],
      ['c3', 'Bravo', 55],
    ]);
    expect(standing(week, before)).toEqual({
      rank: 3,
      of: 4,
      prevRank: 4,
      next: { id: 'c1', name: 'Acme', rank: 2, gap: 2 },
      behind: null,
    });
  });

  it('names the one behind at #1, and nothing without named competitors', () => {
    const board = standing(comp(60, [['c1', 'Acme', 56.6]]), comp(0, []));
    expect(board).toMatchObject({ rank: 1, of: 2, prevRank: null, next: null });
    expect(board.behind).toEqual({ id: 'c1', name: 'Acme', gap: 3.4 });
    expect(standing(comp(60, [['x', null, 10]]), comp(0, []))).toBeNull();
  });
});

describe('rivalLink', () => {
  const url = 'https://app.test/dashboard/insights';
  const acme = { id: 'c1', name: 'Acme', theirs: 58, yours: 56 };
  it('is Recover for a pass, to its action or else the competitor', () => {
    expect(
      rivalLink(url, { passedYou: [acme], youPassed: [], recoverActionId: 'a1' }, null),
    ).toEqual({
      kind: 'recover',
      name: 'Acme',
      url: 'https://app.test/dashboard/action-center/actions?action=a1',
    });
    expect(rivalLink(url, { passedYou: [acme], youPassed: [] }, null).url).toBe(
      'https://app.test/dashboard/competitors?competitor=c1',
    );
  });

  it('is See for the competitor you passed, chase or lead, and nothing with none', () => {
    const board = { next: { id: 'c9', name: 'Cedar' }, behind: null };
    expect(rivalLink(url, { passedYou: [], youPassed: [] }, board)).toMatchObject({
      kind: 'see',
      name: 'Cedar',
    });
    expect(rivalLink(url, { passedYou: [], youPassed: [] }, null)).toBeNull();
  });
});
