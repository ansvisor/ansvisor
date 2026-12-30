import { type BrandNote } from '@/lib/brand-notes';

/**
 * The Insights visibility trend (VIS-007), as in the v2 mockup: your line
 * and the competitors you pin (they stay the same whatever the range),
 * markers for the days prompts were added and actions were completed, and
 * the Action Center goal. Kept
 * apart from the chart so the rules are tested on their own.
 */

/** At most this many competitors can be pinned (also a check on brands, 00136). */
export const MAX_PINNED_COMPETITORS = 5;
/** Without pins, the chart shows this many: the strongest at the end of the range. */
const AUTO_COMPETITORS = 4;
/** Prompt-day markers shown at once, so the chart stays readable. */
const MAX_MARKERS = 3;
/** Days with completed actions marked at once: the latest ones. */
const MAX_ACTION_MARKERS = 3;
/** Days with your own notes marked at once: the latest ones (#4234). */
const MAX_NOTE_MARKERS = 5;
/** Completed actions read for the markers: the latest ones in the window. */
export const MAX_COMPLETED_ACTIONS = 30;

export const OWN_BRAND_COLOR = '#22c55e';
/**
 * The Visibility trend's colours (the owner's mockup, idea 7, 5 Dec 2026):
 * your line in ink, the theme's text colour, so it leads at a glance; every
 * competitor in the same muted grey, told apart by its logo at the line's
 * end and coming forward when hovered. Theme tokens, so both themes read.
 */
export const TREND_OWN_COLOR = 'var(--foreground)';
export const TREND_COMPETITOR_COLOR = 'var(--muted-foreground)';

interface Entity {
  key: string;
  name: string;
  isOwnBrand: boolean;
}

interface Point {
  date: string;
  day: string;
  values: Record<string, number>;
}

export type TrendLine<E extends Entity = Entity> = E & { color: string };

/**
 * The lines to draw: yours, then the pinned competitors in pin order, or,
 * with nothing pinned, the strongest four at the end of the range (ties
 * broken by the range average), as before pins.
 */
export function trendLines<E extends Entity>(
  entities: E[],
  points: Point[],
  pinned: string[],
): TrendLine<E>[] {
  const own = entities.filter((e) => e.isOwnBrand);
  const competitors = entities.filter((e) => !e.isOwnBrand);
  const byKey = new Map(competitors.map((e) => [e.key, e]));
  const pins = pinned.map((key) => byKey.get(key)).filter((e): e is E => e !== undefined);

  const last = (key: string) => points[points.length - 1]?.values[key] ?? 0;
  const avg = (key: string) =>
    points.reduce((sum, p) => sum + (p.values[key] ?? 0), 0) / Math.max(points.length, 1);
  const shown =
    pins.length > 0
      ? pins.slice(0, MAX_PINNED_COMPETITORS)
      : [...competitors]
          .sort((a, b) => last(b.key) - last(a.key) || avg(b.key) - avg(a.key))
          .slice(0, AUTO_COMPETITORS);

  return [
    ...own.map((e) => ({ ...e, color: TREND_OWN_COLOR })),
    ...shown.map((e) => ({ ...e, color: TREND_COMPETITOR_COLOR })),
  ];
}

/**
 * The pins after a competitor is ticked or unticked in the chart's menu.
 * Unticking drops it, but never the last one: an empty list brings back the
 * automatic four. Ticking adds it at the end, and with the chart full the
 * oldest pick leaves, so a new one needs no untick first (owner, 30 Nov 2026).
 * Null when nothing changes.
 */
export function nextPins(onChart: readonly string[], key: string): string[] | null {
  if (onChart.includes(key)) {
    return onChart.length > 1 ? onChart.filter((k) => k !== key) : null;
  }
  return [...onChart.slice(Math.max(0, onChart.length - MAX_PINNED_COMPETITORS + 1)), key];
}

/** An action completed in the charted range: what names it (actionTexts) and its day. */
export interface CompletedAction {
  id: string;
  actionNo: number;
  kind: string;
  payload: Record<string, unknown>;
  /** The UTC day it was completed. */
  day: string;
}

export interface TrendMarkerData {
  promptsAdded: { day: string; count: number }[];
  /**
   * Actions completed in the range, latest first (development plan 03).
   * Absent from a read cached before it was added.
   */
  actionsCompleted?: CompletedAction[];
  /**
   * The brand's own notes on the range's days, latest first (#4234). Absent
   * from a read cached before they were added.
   */
  notes?: BrandNote[];
  /** The charted days, 'YYYY-MM-DD'; an open end for All time. Notes outside them aren't marked. */
  range?: { from: string | null; to: string | null };
  /** The active "AI visibility" Action Center KPI's target; null without one. */
  goal: number | null;
}

/** The completed actions as the actions table gives them (id, action_no, kind, payload, completed_at). */
export function parseCompletedActions(rows: unknown): CompletedAction[] {
  if (!Array.isArray(rows)) return [];
  return (rows as Record<string, unknown>[]).flatMap((r) => {
    const at = typeof r.completed_at === 'string' ? r.completed_at : null;
    if (!at || typeof r.id !== 'string') return [];
    const payload =
      r.payload && typeof r.payload === 'object' && !Array.isArray(r.payload)
        ? (r.payload as Record<string, unknown>)
        : {};
    return [
      {
        id: r.id,
        actionNo: Number(r.action_no ?? 0),
        kind: String(r.kind ?? ''),
        payload,
        day: new Date(at).toISOString().slice(0, 10),
      },
    ];
  });
}

/** The insights_trend_markers payload (00136); its actions_sent isn't shown. */
export function parseTrendMarkers(raw: unknown): Omit<TrendMarkerData, 'goal'> {
  const r = (raw ?? {}) as Record<string, unknown>;
  const rows = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  return {
    promptsAdded: rows(r.prompts_added).map((d) => ({
      day: String(d.day),
      count: Number(d.count ?? 0),
    })),
  };
}

export type TrendMarker =
  | { kind: 'prompts'; day: string; date: string | null; count: number }
  | { kind: 'actions'; day: string; date: string | null; actions: CompletedAction[] }
  | { kind: 'notes'; day: string; date: string | null; notes: BrandNote[] };

/**
 * The markers, each on the chart point of its day (or the next day with a
 * point): the days the most prompts were added, three at most, the latest
 * days actions were completed, three at most, and the latest days with your
 * own notes, five at most, in day order, a day's prompts before its actions
 * and its notes last. A day after the last point (the latest run
 * hasn't landed yet) gets no `date`: it is listed under the chart but not
 * drawn on a day it didn't happen.
 */
export function trendMarkers(data: TrendMarkerData, points: Point[]): TrendMarker[] {
  const dateOf = (day: string) => points.find((p) => p.day >= day)?.date ?? null;

  const prompts: TrendMarker[] = [...data.promptsAdded]
    .sort((a, b) => b.count - a.count || b.day.localeCompare(a.day))
    .slice(0, MAX_MARKERS)
    .map((d) => ({ kind: 'prompts' as const, day: d.day, date: dateOf(d.day), count: d.count }));

  const byDay = new Map<string, CompletedAction[]>();
  for (const action of data.actionsCompleted ?? []) {
    byDay.set(action.day, [...(byDay.get(action.day) ?? []), action]);
  }
  const actions: TrendMarker[] = [...byDay.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, MAX_ACTION_MARKERS)
    .map(([day, done]) => ({
      kind: 'actions' as const,
      day,
      date: dateOf(day),
      actions: [...done].sort((a, b) => a.actionNo - b.actionNo),
    }));

  const notesByDay = new Map<string, BrandNote[]>();
  for (const note of data.notes ?? []) {
    notesByDay.set(note.day, [...(notesByDay.get(note.day) ?? []), note]);
  }
  const notes: TrendMarker[] = [...notesByDay.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, MAX_NOTE_MARKERS)
    .map(([day, written]) => ({ kind: 'notes' as const, day, date: dateOf(day), notes: written }));

  const order = { prompts: 0, actions: 1, notes: 2 };
  return [...prompts, ...actions, ...notes].sort(
    (a, b) => a.day.localeCompare(b.day) || order[a.kind] - order[b.kind],
  );
}

/**
 * The Y axis top: ticks run 5, 15, 25, … and the top one sits just above
 * the highest value in view, the goal included, so the goal line is never
 * cut off.
 */
export function trendAxisTop(values: number[], goal: number | null): number {
  const max = Math.max(0, ...values, goal ?? 0);
  let top = 5;
  while (top <= max) top += 10;
  return top;
}
