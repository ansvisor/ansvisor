import { changeSeen } from '@/lib/action-center/since';

/**
 * Visibility › Overview's rival alerts (Plan v3 item 6): a competitor that
 * passed the brand's 7-day visibility, and one the brand overtook, by name.
 * Built from the signals the nightly pass already records
 * (server/src/lib/pulse/metrics.js → signals/record.js): `competitor_crossed`
 * (persistent: it closes when the competitor drops back) and
 * `competitor_overtaken` (an event). A pass is shown only once it lasts
 * (seen in LASTING_RUNS nightly runs in a row, up to the latest), never from
 * one day's swing; an overtake only in the week it happened, and not while
 * the same competitor is ahead again.
 */

export const RIVAL_KINDS = ['competitor_crossed', 'competitor_overtaken'] as const;
export type RivalKind = (typeof RIVAL_KINDS)[number];

/** The window both alerts look back over, and how long a dismissed one stays hidden. */
export const RIVAL_WINDOW_DAYS = 7;
const DAY_MS = 86_400_000;

/** A rival signal as the Overview reads it. */
export interface RivalSignal {
  id: string;
  kind: RivalKind;
  /** From the signal's dedup key (`competitor_crossed:<id>`); null when it has none. */
  competitorId: string | null;
  competitorName: string;
  /** The 7-day visibility rates (%) when it was found. */
  competitorRate: number | null;
  brandRate: number | null;
  detectedAt: string;
  lastDetectedAt: string;
  /** The Action Center action it raised (R07 for a pass), if any. */
  actionId: string | null;
}

/** One alert line. */
export interface RivalAlert {
  signalId: string;
  competitorId: string | null;
  name: string;
  /** The competitor's and the brand's 7-day visibility (%). */
  them: number | null;
  you: number | null;
  actionId: string | null;
  /** A pass: the nightly runs of the window it was seen in. */
  seen?: { seen: number; runs: number };
}

export interface RivalAlerts {
  /** The competitor that passed the brand by the most, lasting; null when none. */
  passed: RivalAlert | null;
  /** The other lasting passes, for "+N more". */
  morePassed: number;
  /** The latest overtake of the window; null when none. */
  overtook: RivalAlert | null;
}

/** The competitor's id in a signal's dedup key (`competitor_crossed:<id>`), or null. */
export function competitorIdOf(dedupKey: string | null | undefined): string | null {
  const id = dedupKey?.split(':')[1];
  return id ? id : null;
}

const rate = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

/** A signal row's payload as a rival signal's figures. */
export function rivalFigures(payload: Record<string, unknown> | null | undefined) {
  return {
    competitorName: typeof payload?.competitorName === 'string' ? payload.competitorName : '',
    competitorRate: rate(payload?.competitorRate),
    brandRate: rate(payload?.brandRate),
  };
}

const alertOf = (signal: RivalSignal): RivalAlert => ({
  signalId: signal.id,
  competitorId: signal.competitorId,
  name: signal.competitorName,
  them: signal.competitorRate,
  you: signal.brandRate,
  actionId: signal.actionId,
});

/**
 * The alerts to show from the brand's open rival signals and its nightly
 * runs' completion times. `dismissed` holds the signal ids the person closed.
 */
export function pickRivalAlerts(
  signals: readonly RivalSignal[],
  runs: readonly string[],
  now: Date,
  dismissed: ReadonlySet<string> = new Set(),
): RivalAlerts {
  const start = new Date(now.getTime() - RIVAL_WINDOW_DAYS * DAY_MS).toISOString();
  const named = signals.filter((signal) => signal.competitorName.trim() !== '');

  const passes = named
    .filter((signal) => signal.kind === 'competitor_crossed')
    .map((signal) => ({ signal, seen: changeSeen(signal, runs, start) }))
    .filter(({ seen }) => seen.lasting);
  const ahead = new Set(passes.map(({ signal }) => signal.competitorId ?? signal.competitorName));
  const shown = passes
    .filter(({ signal }) => !dismissed.has(signal.id))
    .sort(
      (a, b) =>
        gap(b.signal) - gap(a.signal) ||
        Date.parse(b.signal.lastDetectedAt) - Date.parse(a.signal.lastDetectedAt),
    );
  const [top] = shown;

  const from = Date.parse(start);
  const overtake = named
    .filter(
      (signal) =>
        signal.kind === 'competitor_overtaken' &&
        !dismissed.has(signal.id) &&
        Date.parse(signal.detectedAt) >= from &&
        !ahead.has(signal.competitorId ?? signal.competitorName),
    )
    .sort((a, b) => Date.parse(b.detectedAt) - Date.parse(a.detectedAt))[0];

  return {
    passed: top
      ? { ...alertOf(top.signal), seen: { seen: top.seen.seen, runs: top.seen.runs } }
      : null,
    morePassed: Math.max(0, shown.length - 1),
    overtook: overtake ? alertOf(overtake) : null,
  };
}

/** How far ahead the competitor was when the pass was found; unknown ranks last. */
function gap(signal: RivalSignal): number {
  if (signal.competitorRate === null || signal.brandRate === null) return -Infinity;
  return signal.competitorRate - signal.brandRate;
}

/** Whether a dismissal from `at` (ms) still hides its alert at `now`. */
export function stillDismissed(at: number, now: number): boolean {
  return Number.isFinite(at) && now - at < RIVAL_WINDOW_DAYS * DAY_MS;
}
