import { describe, expect, it } from 'vitest';
import type { CellCounts, WhyCell, WhyMetric } from './explain';
import { whereMoved } from './moved';

/** Which prompts a why answer calls lost or gained: only those whose silence says something. */

const counts = (hits: number, answers: number): CellCounts => ({
  runs: answers,
  visibleRuns: hits,
  answers,
  mentionAnswers: hits,
  citationAnswers: hits,
  brandMentions: hits,
  competitorMentions: 0,
  sumPosition: 0,
  sumInvPosition: 0,
  positionCount: 0,
});

type Period = [hits: number, answers: number];

function moved(rows: Record<string, [Period, Period]>, metric: WhyMetric = 'mention_rate') {
  const cells: WhyCell[] = Object.entries(rows).map(([id, [a, b]]) => ({
    key: `${id}|gemini-web|US`,
    promptId: id,
    engine: 'gemini-web',
    a: counts(...a),
    b: counts(...b),
  }));
  const prompts = new Map(Object.keys(rows).map((id) => [id, { text: id, topic: null }]));
  const { lost, gained } = whereMoved({ metric, cells, prompts, evidence: new Map() });
  const names = (list: typeof lost) => ({
    total: list.total,
    prompts: list.prompts.map((row) => row.prompt),
  });
  return { lost: names(lost), gained: names(gained) };
}

const none = { total: 0, prompts: [] };

describe('whereMoved, prompts lost and gained', () => {
  it('3 days against 28: a rarely named prompt isn’t lost, an often named one is', () => {
    expect(
      moved({
        rare: [
          [2, 28],
          [0, 3],
        ],
        often: [
          [20, 28],
          [0, 3],
        ],
      }),
    ).toEqual({
      lost: { total: 1, prompts: ['often'] },
      gained: none,
    });
  });

  it('counts none of a long list of rarely named prompts', () => {
    const list = Object.fromEntries(
      Array.from({ length: 120 }, (_, i) => [
        `p${i}`,
        [
          [2, 28],
          [0, 3],
        ] as [Period, Period],
      ]),
    );
    expect(moved(list)).toEqual({ lost: none, gained: none });
  });

  it('the mirror: a longer later period doesn’t make a rarely named prompt gained', () => {
    expect(
      moved({
        rare: [
          [0, 3],
          [2, 28],
        ],
        often: [
          [0, 3],
          [20, 28],
        ],
      }),
    ).toEqual({
      lost: none,
      gained: { total: 1, prompts: ['often'] },
    });
  });

  it('equal periods: one naming gone is chance, two or more are listed, most named first', () => {
    const rows: Record<string, [Period, Period]> = {
      once: [
        [1, 7],
        [0, 7],
      ],
      twice: [
        [2, 7],
        [0, 7],
      ],
      always: [
        [7, 7],
        [0, 7],
      ],
      won: [
        [0, 7],
        [5, 7],
      ],
      still: [
        [7, 7],
        [1, 7],
      ],
    };
    const expected = {
      lost: { total: 2, prompts: ['always', 'twice'] },
      gained: { total: 1, prompts: ['won'] },
    };
    expect(moved(rows)).toEqual(expected);
    // Cited or not, for the citation rate, by the same rule.
    expect(moved(rows, 'citations')).toEqual(expected);
  });
});
