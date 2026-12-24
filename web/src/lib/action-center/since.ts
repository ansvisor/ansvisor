import type { Signal } from '@/lib/signals/map';
import { SIGNAL_KINDS, type SignalCategory } from '@/lib/signals/registry';

/**
 * Today's "Since yesterday" (simplification plan PR 8): the
 * biggest changes the nightly checks found since the person last looked,
 * read from the brand's signals. No thresholds of its own: the detectors'
 * noise rules already decide what becomes a signal, and Today shows only
 * the high and medium impact ones, at most 5, the biggest first. Pure: the
 * server action reads the rows.
 */

/** How many changes Today lists. */
export const SINCE_MAX = 5;

/** How far back "Since …" reaches at most: a week away reads "Since" that day. */
export const SINCE_DAYS = 7;

/** The menu section a signal's category belongs to: off the person's menu, it isn't listed. */
export const SIGNAL_SECTIONS: Record<SignalCategory, string> = {
  visibility: 'insights',
  mention: 'mentions',
  citation: 'citations',
  traffic: 'traffic',
  competitor: 'competitors',
  technical: 'audit',
};

/** How a change reads: good news, bad news, or a competitor's move. */
export type ChangeDirection = 'up' | 'down' | 'rival';

const DAY_MS = 86_400_000;

/**
 * Where "Since …" starts: the person's last visit to Today or the start of
 * the latest nightly run, whichever is earlier, at most a week back. So the
 * night's changes stay all day, and a Monday reads "Since Friday". With
 * neither, the last day.
 */
export function sinceStart(input: {
  seenAt: string | null;
  nightlyStart: string | null;
  now: Date;
}): string {
  const floor = input.now.getTime() - SINCE_DAYS * DAY_MS;
  const times = [input.seenAt, input.nightlyStart]
    .map((at) => (at ? Date.parse(at) : NaN))
    .filter((at) => !Number.isNaN(at));
  const start = times.length > 0 ? Math.min(...times) : input.now.getTime() - DAY_MS;
  return new Date(Math.max(start, floor)).toISOString();
}

/** Up for good news, Down for bad, Rival for a competitor gaining on the brand. */
export function changeDirection(signal: Pick<Signal, 'kind' | 'category'>): ChangeDirection {
  const positive = SIGNAL_KINDS[signal.kind]?.positive ?? false;
  if (positive) return 'up';
  return signal.category === 'competitor' ? 'rival' : 'down';
}

const IMPACT_RANK: Record<string, number> = { high: 0, medium: 1 };

/**
 * The changes to list, biggest first (impact, then the size of the change),
 * from the open signals found in the window, without those whose section is
 * off the person's menu. Changes of one kind ("Rival A is mentioned far more
 * than you", "Rival B …") count as one row (AC-06), so `items` holds every
 * change of the first 5 rows, as groupChanges groups them. `total` counts
 * every high and medium one, `small` the low ones ("Small moves are in all
 * signals").
 */
export function pickChanges(
  signals: readonly Signal[],
  hidden: ReadonlySet<string>,
  /** With it, lasting changes first (pickPeriodChanges). */
  seen?: Readonly<Record<string, { lasting: boolean }>>,
): { items: Signal[]; total: number; small: number } {
  const lasting = (signal: Signal) => Number(seen?.[signal.id]?.lasting ?? false);
  const shown = signals.filter((signal) => !hidden.has(SIGNAL_SECTIONS[signal.category]));
  const big = shown
    .filter((signal) => signal.impact in IMPACT_RANK)
    .sort(
      (a, b) =>
        lasting(b) - lasting(a) ||
        IMPACT_RANK[a.impact] - IMPACT_RANK[b.impact] ||
        Math.abs(b.changeValue ?? 0) - Math.abs(a.changeValue ?? 0) ||
        Date.parse(b.lastDetectedAt) - Date.parse(a.lastDetectedAt),
    );
  const rows = new Set<string>();
  for (const signal of big) {
    if (rows.size === SINCE_MAX) break;
    rows.add(signal.kind);
  }
  return {
    items: big.filter((signal) => rows.has(signal.kind)),
    total: big.length,
    small: shown.length - big.length,
  };
}

/** One row of Since yesterday: a change, or several of one kind. */
export interface ChangeGroup {
  kind: string;
  /** Biggest first; the first is the row's when it is alone. */
  signals: Signal[];
  /** The actions they added, each once, in their order. */
  actionIds: string[];
}

/**
 * The listed changes as rows (AC-06): one per signal kind, in the order the
 * first of each kind is listed, so five near-identical lines read as one.
 */
export function groupChanges(items: readonly Signal[]): ChangeGroup[] {
  const groups = new Map<string, ChangeGroup>();
  for (const signal of items) {
    const group = groups.get(signal.kind) ?? { kind: signal.kind, signals: [], actionIds: [] };
    group.signals.push(signal);
    if (signal.actionId && !group.actionIds.includes(signal.actionId)) {
      group.actionIds.push(signal.actionId);
    }
    groups.set(signal.kind, group);
  }
  return [...groups.values()];
}

/**
 * Signal kinds whose group has a line of its own ("5 rivals are mentioned
 * far more than you"); the others read "<first change> and 4 similar changes".
 */
export const GROUP_TITLE_KINDS: readonly string[] = [
  'competitor_leads',
  'competitor_momentum',
  'competitor_surge',
  'competitor_crossed',
  'competitor_overtaken',
];

/**
 * The competitors a rival group is about, by name, each once, in the group's
 * order (Plan v3 item 6: "Acme, Bravo and 1 more passed your visibility").
 * Null when any of its signals has no name, so the title keeps its count.
 */
export function rivalNames(signals: readonly Pick<Signal, 'payload'>[]): string[] | null {
  const names: string[] = [];
  for (const signal of signals) {
    const name = signal.payload?.competitorName;
    if (typeof name !== 'string' || name.trim() === '') return null;
    if (!names.includes(name)) names.push(name);
  }
  return names.length > 0 ? names : null;
}

/** The largest move of a competitor since the run before, in points; 0 with none. */
export function largestRivalMove(competitors: readonly { change: number | null }[]): number {
  return competitors.reduce((max, c) => Math.max(max, Math.abs(c.change ?? 0)), 0);
}

/**
 * A change's line as a sentence, so "An action was added." reads as the
 * next one: a period after it unless it already ends with one, "!" or "?".
 * Signal titles are headlines and mostly have none.
 */
export function asSentence(text: string): string {
  const line = text.trimEnd();
  return /[.!?]$/.test(line) ? line : `${line}.`;
}

/**
 * Changes in the last 7 days (Plan v3, item 8; owner decision 18 Dec 2026):
 * a single day's swing in AI answers is normal, so Today lists changes over
 * a period the person picks, each with how many of the period's runs it was
 * seen in, and marks those that held across runs as lasting.
 */
export type ChangePeriod = 'yesterday' | '7d' | '30d';

export const CHANGE_PERIODS: readonly ChangePeriod[] = ['yesterday', '7d', '30d'];

/** Days each period reaches back; "Yesterday" starts where "Since …" always did. */
export const PERIOD_DAYS: Record<ChangePeriod, number> = { yesterday: 1, '7d': 7, '30d': 30 };

/** A brand's first days, counted from its first completed run: Today then opens on Yesterday. */
export const FIRST_WEEK_DAYS = 7;

/** Runs a change must be seen in, up to the latest, to count as lasting. */
export const LASTING_RUNS = 3;

export function isChangePeriod(value: unknown): value is ChangePeriod {
  return typeof value === 'string' && (CHANGE_PERIODS as readonly string[]).includes(value);
}

/**
 * The period Today opens on without a choice of the person's: Yesterday in
 * the brand's first 7 days (from its first completed run, or with none), 7
 * days after that.
 */
export function defaultPeriod(firstRunAt: string | null, now: Date): ChangePeriod {
  const first = firstRunAt ? Date.parse(firstRunAt) : NaN;
  if (Number.isNaN(first)) return 'yesterday';
  return now.getTime() - first < FIRST_WEEK_DAYS * DAY_MS ? 'yesterday' : '7d';
}

/** Where a period starts: Yesterday as sinceStart; 7 and 30 days back from now. */
export function periodStart(
  period: ChangePeriod,
  input: { seenAt: string | null; nightlyStart: string | null; now: Date },
): string {
  if (period === 'yesterday') return sinceStart(input);
  return new Date(input.now.getTime() - PERIOD_DAYS[period] * DAY_MS).toISOString();
}

/** How often a change was seen: in the period's runs, and whether it lasts. */
export interface ChangeSeen {
  /** The period's runs it was seen in. */
  seen: number;
  /** The period's runs. */
  runs: number;
  /** Seen in at least LASTING_RUNS runs in a row, up to the latest. */
  lasting: boolean;
}

/**
 * How many runs a change was seen in, from when its runs completed. A signal
 * is checked after each completed run: it was raised by the latest run
 * completed by `detectedAt`, and found again by every run until
 * `lastDetectedAt` (an open condition a run doesn't find closes; see
 * server/src/lib/signals/record.js). `runs` are completion times, any order.
 * Lasting counts all of its runs, not only the period's, and needs the latest.
 */
export function changeSeen(
  signal: Pick<Signal, 'detectedAt' | 'lastDetectedAt'>,
  runs: readonly string[],
  start: string,
): ChangeSeen {
  const times = runs
    .map((at) => Date.parse(at))
    .filter((at) => !Number.isNaN(at))
    .sort((a, b) => a - b);
  const from = Date.parse(start);
  const detected = Date.parse(signal.detectedAt);
  const last = Date.parse(signal.lastDetectedAt);
  const raisedBy = times.filter((at) => at <= detected).pop() ?? detected;
  const seenIn = times.filter((at) => at >= raisedBy && at <= last);
  const inPeriod = times.filter((at) => at >= from);
  const latest = times[times.length - 1];
  return {
    seen: seenIn.filter((at) => at >= from).length,
    runs: inPeriod.length,
    lasting: latest !== undefined && last >= latest && seenIn.length >= LASTING_RUNS,
  };
}

/**
 * The changes to list for a period, as pickChanges, with how often each was
 * seen. Over 7 or 30 days, lasting changes come first: those are the ones
 * worth acting on. Yesterday keeps pickChanges' order.
 */
export function pickPeriodChanges(
  signals: readonly Signal[],
  hidden: ReadonlySet<string>,
  period: ChangePeriod,
  runs: readonly string[],
  start: string,
): { items: Signal[]; total: number; small: number; seen: Record<string, ChangeSeen> } {
  const seen: Record<string, ChangeSeen> = {};
  for (const signal of signals) seen[signal.id] = changeSeen(signal, runs, start);
  const picked = pickChanges(signals, hidden, period === 'yesterday' ? undefined : seen);
  return {
    ...picked,
    seen: Object.fromEntries(picked.items.map((signal) => [signal.id, seen[signal.id]])),
  };
}

/** The brand over a period against the one before: average score and rank. */
export interface PeriodStanding {
  /** The period's average visibility score. */
  score: number;
  /** Against the period before; null without one. */
  change: number | null;
  rank: number;
  /** The rank over the period before; null without one. */
  rankBefore: number | null;
}
