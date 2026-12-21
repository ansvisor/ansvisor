import { describe, expect, it } from 'vitest';
import type { LostCell } from '@/lib/lost-prompts';
import { buildPromptMoves, moveSets, movesPeriodForDays, parseWonPromptIds } from './prompt-moves';

const lostCell = (promptId: string, platform: string) => ({ promptId, platform }) as LostCell;

describe('movesPeriodForDays', () => {
  it('maps the presets as Visibility does: 24h a day, 7d 7 days, 30d 30 days', () => {
    expect(movesPeriodForDays(1)).toBe('day');
    expect(movesPeriodForDays(7)).toBe('week');
    expect(movesPeriodForDays(30)).toBe('month');
  });

  it('picks the closest period for other ranges', () => {
    expect(movesPeriodForDays(null)).toBe('month');
    expect(movesPeriodForDays(3)).toBe('day');
    expect(movesPeriodForDays(4)).toBe('week');
    expect(movesPeriodForDays(14)).toBe('week');
    expect(movesPeriodForDays(15)).toBe('month');
    expect(movesPeriodForDays(90)).toBe('month');
  });
});

describe('parseWonPromptIds', () => {
  it('keeps each won prompt once, whatever its engines', () => {
    expect(
      parseWonPromptIds({
        cells: [
          { prompt_id: 'a', platform: 'chatgpt', kind: 'new' },
          { prompt_id: 'a', platform: 'gemini', kind: 'up' },
          { prompt_id: 'b', platform: 'chatgpt', kind: 'up' },
          { prompt_id: 'c', platform: 'chatgpt', kind: 'other' },
          null,
        ],
      }),
    ).toEqual({ ids: ['a', 'b'], tooLarge: false });
  });

  it('says when 30 days were too large to read, and null for no answer', () => {
    expect(parseWonPromptIds({ cells: [], too_large: true })).toEqual({ ids: [], tooLarge: true });
    expect(parseWonPromptIds(null)).toBeNull();
    expect(parseWonPromptIds([])).toBeNull();
  });
});

describe('buildPromptMoves', () => {
  it('lists the lost cells by prompt, once each', () => {
    const moves = buildPromptMoves(
      'week',
      { cells: [lostCell('a', 'chatgpt'), lostCell('a', 'gemini'), lostCell('b', 'chatgpt')] },
      { ids: ['c'], tooLarge: false },
    );
    expect(moves).toEqual({ period: 'week', lost: ['a', 'b'], won: ['c'], wonUnavailable: false });
    const sets = moveSets(moves);
    expect(sets?.lost.has('a')).toBe(true);
    expect(sets?.won.has('a')).toBe(false);
  });

  it('keeps a read that failed empty', () => {
    expect(buildPromptMoves('month', null, { ids: [], tooLarge: true })).toEqual({
      period: 'month',
      lost: [],
      won: [],
      wonUnavailable: true,
    });
    expect(moveSets(null)).toBeNull();
  });
});
