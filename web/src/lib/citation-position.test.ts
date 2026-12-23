import { describe, expect, it } from 'vitest';
import {
  citationPositionsByPrompt,
  readCitationPositionRows,
  summarizeCitationPositions,
} from './citation-position';

const row = (
  platform: string,
  answers: number,
  positionSum: number,
  prevAnswers = 0,
  prevPositionSum = 0,
  promptId: string | null = null,
) => ({ promptId, platform, answers, positionSum, prevAnswers, prevPositionSum });

describe('readCitationPositionRows', () => {
  it("reads the function's jsonb, and anything else as no rows", () => {
    expect(
      readCitationPositionRows([
        {
          prompt_id: 'p1',
          platform: 'chatgpt-web',
          answers: 2,
          position_sum: '5',
          prev_answers: 1,
          prev_position_sum: 4,
        },
        { platform: 7 },
      ]),
    ).toEqual([row('chatgpt-web', 2, 5, 1, 4, 'p1')]);
    expect(readCitationPositionRows(null)).toEqual([]);
    expect(readCitationPositionRows({})).toEqual([]);
  });
});

describe('summarizeCitationPositions', () => {
  it('averages over the cited answers, weighting platforms by them', () => {
    const s = summarizeCitationPositions([row('chatgpt-web', 3, 3), row('gemini-web', 1, 5)]);
    expect(s.avg).toBe(2);
    expect(s.answers).toBe(4);
    expect(s.platforms.map((p) => [p.platform, p.avg])).toEqual([
      ['chatgpt-web', 1],
      ['gemini-web', 5],
    ]);
  });

  it('gives the change as previous minus now: above 0 moved up', () => {
    const up = summarizeCitationPositions([row('chatgpt-web', 2, 4, 2, 8)]);
    expect(up).toMatchObject({ avg: 2, previous: 4, delta: 2 });
    const down = summarizeCitationPositions([row('chatgpt-web', 1, 3, 1, 1)]);
    expect(down.delta).toBe(-2);
  });

  it('has no average or change without cited answers', () => {
    expect(summarizeCitationPositions([])).toMatchObject({
      avg: null,
      previous: null,
      delta: null,
      answers: 0,
      platforms: [],
    });
    const onlyBefore = summarizeCitationPositions([row('chatgpt-web', 0, 0, 2, 6)]);
    expect(onlyBefore).toMatchObject({ avg: null, previous: 3, delta: null });
  });

  it('keeps only the platforms given', () => {
    const s = summarizeCitationPositions(
      [row('chatgpt-web', 1, 2), row('perplexity', 1, 8)],
      new Set(['chatgpt-web']),
    );
    expect(s.avg).toBe(2);
    expect(s.platforms).toHaveLength(1);
  });

  it('rounds to one decimal', () => {
    expect(summarizeCitationPositions([row('chatgpt-web', 3, 4)]).avg).toBe(1.3);
  });
});

describe('citationPositionsByPrompt', () => {
  it('gives each prompt its own figure, and leaves out prompts with nothing', () => {
    const byPrompt = citationPositionsByPrompt(
      [
        row('chatgpt-web', 1, 1, 0, 0, 'p1'),
        row('gemini-web', 1, 3, 0, 0, 'p1'),
        row('perplexity', 2, 2, 0, 0, 'p2'),
        row('chatgpt-web', 2, 2),
      ],
      new Set(['chatgpt-web', 'gemini-web']),
    );
    expect(Object.keys(byPrompt)).toEqual(['p1']);
    expect(byPrompt.p1.avg).toBe(2);
  });
});
