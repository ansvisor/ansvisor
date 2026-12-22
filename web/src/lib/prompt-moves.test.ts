import { describe, expect, it } from 'vitest';
import type { LostCell } from '@/lib/lost-prompts';
import {
  buildPromptMoves,
  moveSets,
  movesPeriodForDays,
  movesPeriodForPreset,
  parseWonPromptIds,
  trackedPromptsMoveHref,
} from './prompt-moves';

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
    ).toEqual({
      ids: ['a', 'b'],
      tooLarge: false,
      on: { a: ['chatgpt', 'gemini'], b: ['chatgpt'] },
    });
  });

  it('says when 30 days were too large to read, and null for no answer', () => {
    expect(parseWonPromptIds({ cells: [], too_large: true })).toEqual({
      ids: [],
      tooLarge: true,
      on: {},
    });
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
    expect(moves).toEqual({
      period: 'week',
      lost: ['a', 'b'],
      won: ['c'],
      wonUnavailable: false,
      comparable: true,
      lostOn: { a: ['chatgpt', 'gemini'], b: ['chatgpt'] },
      wonOn: {},
    });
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
      comparable: false,
      lostOn: {},
      wonOn: {},
    });
    expect(moveSets(null)).toBeNull();
  });
});

describe('moveSets with a platform', () => {
  const moves = buildPromptMoves(
    'week',
    { cells: [lostCell('a', 'chatgpt-web'), lostCell('b', 'gemini-web')] },
    parseWonPromptIds({
      cells: [
        { prompt_id: 'c', platform: 'chatgpt-web', kind: 'new' },
        { prompt_id: 'd', platform: 'perplexity-web', kind: 'up' },
      ],
    }),
  );

  it('keeps only the prompts lost or won on that engine', () => {
    const sets = moveSets(moves, 'chatgpt-web');
    expect([...(sets?.lost ?? [])]).toEqual(['a']);
    expect([...(sets?.won ?? [])]).toEqual(['c']);
    expect([...(moveSets(moves, 'grok-web')?.lost ?? [])]).toEqual([]);
  });

  it('keeps every prompt with no platform, or a read without the engines', () => {
    expect([...(moveSets(moves)?.lost ?? [])]).toEqual(['a', 'b']);
    const older = { ...moves, lostOn: undefined, wonOn: undefined };
    expect([...(moveSets(older, 'chatgpt-web')?.won ?? [])]).toEqual(['c', 'd']);
  });
});

describe('comparable', () => {
  const cells = { cells: [] };
  it('needs answers in both windows, and no 30 days being prepared', () => {
    const coverage = (nowDays: number, beforeDays: number) => ({
      nowDays,
      beforeDays,
      firstDay: '2026-12-01',
    });
    const won = { ids: [], tooLarge: false };
    const at = (over: object) =>
      buildPromptMoves('week', { ...cells, asOf: '2026-12-20', ...over }, won).comparable;
    expect(at({ coverage: coverage(7, 7) })).toBe(true);
    expect(at({ coverage: coverage(7, 0) })).toBe(false);
    expect(at({ asOf: null })).toBe(false);
    expect(at({ preparing: true })).toBe(false);
  });
});

describe('movesPeriodForPreset', () => {
  it('maps the Overview presets, and a custom range by its length', () => {
    expect(movesPeriodForPreset('24h')).toBe('day');
    expect(movesPeriodForPreset('7d')).toBe('week');
    expect(movesPeriodForPreset('90d')).toBe('month');
    expect(movesPeriodForPreset('all')).toBe('month');
    expect(movesPeriodForPreset('custom', '2026-12-01', '2026-12-07')).toBe('week');
    expect(movesPeriodForPreset('custom', '2026-12-01', '2026-12-02')).toBe('day');
    expect(movesPeriodForPreset('custom')).toBe('month');
  });
});

describe('trackedPromptsMoveHref', () => {
  it('opens Tracked Prompts on the filter with the range and location', () => {
    expect(trackedPromptsMoveHref('lost', { preset: '7d', region: 'de' })).toBe(
      '/dashboard/prompts?performance=lost&range=7d&region=de',
    );
    expect(trackedPromptsMoveHref('won', { preset: 'all' })).toBe(
      '/dashboard/prompts?performance=won&range=90d',
    );
    expect(
      trackedPromptsMoveHref('won', { preset: 'custom', from: '2026-12-01', to: '2026-12-07' }),
    ).toBe('/dashboard/prompts?performance=won&range=custom&from=2026-12-01&to=2026-12-07');
  });
});
