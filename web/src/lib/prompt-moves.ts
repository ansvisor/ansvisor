import type { DateRangePreset } from '@/config/date-presets';
import { periodForRange, type LostPeriod, type LostPrompts } from '@/lib/lost-prompts';

/**
 * Tracked Prompts › Performance › Lost and Won: the prompts where the brand
 * lost ground on an engine (the ones Visibility › Lost lists) and those
 * where it gained (visibility_won_period, 00649), over the pair of windows
 * closest to the page's date range.
 */

export type PromptMove = 'lost' | 'won';

export const PROMPT_MOVES: readonly PromptMove[] = ['lost', 'won'];

/** A won cell: the brand newly named there, or named at least 2 places higher. */
export type WonKind = 'new' | 'up';

export interface PromptMoves {
  /** The pair of windows compared: a day, 7 days or 30 days against the ones before. */
  period: LostPeriod;
  /** The prompts lost, and won, on at least one engine. */
  lost: string[];
  won: string[];
  /** The won read was skipped: 30 days of a brand too large to read live. */
  wonUnavailable: boolean;
  /**
   * Both windows hold answers, so the two can be compared: false with no
   * data yet, a window without answers, or 30 days still being prepared.
   */
  comparable: boolean;
}

/** Each prompt's moves, for the table's filter. */
export interface PromptMoveSets {
  lost: ReadonlySet<string>;
  won: ReadonlySet<string>;
}

/**
 * The period closest to a date range of `days` days: a day for up to 3,
 * 7 days for up to 14, else 30 days (90 days and long custom ranges too).
 * The Visibility presets map as periodForRange does: 24h, 7d and 30d. No
 * range (an empty custom one) is the table's 30-day default.
 */
export function movesPeriodForDays(days: number | null | undefined): LostPeriod {
  if (!days) return 'month';
  if (days <= 3) return 'day';
  if (days <= 14) return 'week';
  return 'month';
}

const unique = (ids: string[]) => [...new Set(ids)];

/** The won cells' prompts from visibility_won_period's answer; null when unreadable. */
export function parseWonPromptIds(raw: unknown): { ids: string[]; tooLarge: boolean } | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const cells = Array.isArray(row.cells) ? row.cells : [];
  const ids = cells.flatMap((cell) => {
    if (!cell || typeof cell !== 'object') return [];
    const c = cell as Record<string, unknown>;
    return typeof c.prompt_id === 'string' && (c.kind === 'new' || c.kind === 'up')
      ? [c.prompt_id]
      : [];
  });
  return { ids: unique(ids), tooLarge: row.too_large === true };
}

/** The moves from the lost read and the won one, either missing when it couldn't be read. */
export function buildPromptMoves(
  period: LostPeriod,
  lost:
    | (Pick<LostPrompts, 'cells'> &
        Partial<Pick<LostPrompts, 'asOf' | 'coverage' | 'preparing' | 'tooLarge'>>)
    | null,
  won: { ids: string[]; tooLarge: boolean } | null,
): PromptMoves {
  const coverage = lost?.coverage ?? null;
  return {
    period,
    lost: unique((lost?.cells ?? []).map((c) => c.promptId)),
    won: won?.ids ?? [],
    wonUnavailable: won?.tooLarge ?? false,
    comparable:
      !!lost &&
      lost.asOf !== null &&
      !lost.preparing &&
      !lost.tooLarge &&
      (!coverage || (coverage.nowDays > 0 && coverage.beforeDays > 0)),
  };
}

const DAY_MS = 86_400_000;

/**
 * The period Visibility's date range compares for Lost and Won: 24 hours a
 * day, 7 days the week, 30 and 90 days and All time 30 days; a custom range
 * by its length, as movesPeriodForDays.
 */
export function movesPeriodForPreset(
  preset: DateRangePreset,
  from?: string,
  to?: string,
): LostPeriod {
  const period = periodForRange(preset);
  if (period) return period;
  if (preset !== 'custom' || !from) return 'month';
  const end = to ? Date.parse(to) : Date.now();
  const start = Date.parse(from);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 'month';
  return movesPeriodForDays(Math.max(1, Math.ceil((end - start) / DAY_MS) + 1));
}

/**
 * Tracked Prompts opened on Lost or Won, over the date range the Overview
 * shows (All time as 90 days, the furthest it reads) and its location.
 */
export function trackedPromptsMoveHref(
  move: PromptMove,
  {
    preset,
    from,
    to,
    region,
  }: { preset: DateRangePreset; from?: string; to?: string; region?: string },
): string {
  const params = new URLSearchParams({ performance: move });
  if (preset === 'custom') {
    params.set('range', 'custom');
    if (from) params.set('from', from);
    if (to) params.set('to', to);
  } else {
    params.set('range', preset === 'all' ? '90d' : preset);
  }
  if (region) params.set('region', region);
  return `/dashboard/prompts?${params.toString()}`;
}

/** The moves as sets, for filtering rows; null while they aren't read. */
export function moveSets(moves: PromptMoves | null | undefined): PromptMoveSets | null {
  return moves ? { lost: new Set(moves.lost), won: new Set(moves.won) } : null;
}
