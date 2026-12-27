/**
 * Change alerts (00691, Settings › Notifications): per brand, how far a
 * metric must move, the last 3 or 7 days against the 28 days before, before
 * the brand's people hear of it. The server checks every brand once a day
 * after its last run (server lib/notifications/change-alerts-send.js); a
 * brand nobody has saved has the defaults below, on. The rules the card and
 * its server actions share.
 */

export const CHANGE_METRICS = [
  'visibility',
  'share_of_voice',
  'negative_sentiment',
  'average_position',
  'citation_share',
] as const;
export type ChangeMetric = (typeof CHANGE_METRICS)[number];

/** The metrics told for a competitor too. */
export const COMPETITOR_METRICS: readonly ChangeMetric[] = [
  'visibility',
  'share_of_voice',
  'citation_share',
];

/** Each metric's settings column (00691). */
export const THRESHOLD_COLUMNS = {
  visibility: 'visibility_points',
  share_of_voice: 'share_of_voice_points',
  negative_sentiment: 'negative_sentiment_points',
  average_position: 'position_places',
  citation_share: 'citation_share_points',
} as const satisfies Record<ChangeMetric, string>;

/** The largest threshold: points out of 100, places for position. */
export const THRESHOLD_MAX: Record<ChangeMetric, number> = {
  visibility: 100,
  share_of_voice: 100,
  negative_sentiment: 100,
  average_position: 20,
  citation_share: 100,
};

export const MIN_ANSWERS_MIN = 10;
export const MIN_ANSWERS_MAX = 100000;

export interface ChangeAlertSettings {
  enabled: boolean;
  /** How far each metric must move; null: the metric is off. */
  thresholds: Record<ChangeMetric, number | null>;
  /** Also tell the tracked competitors' moves. */
  competitors: boolean;
  /** The fewest answers per platform, on each side, before a window is compared. */
  minAnswers: number;
}

/** The server's defaults (00691, DEFAULT_SETTINGS): what a brand nobody saved has. */
export const DEFAULT_CHANGE_ALERTS: ChangeAlertSettings = {
  enabled: true,
  thresholds: {
    visibility: 10,
    share_of_voice: 5,
    negative_sentiment: 10,
    average_position: 1,
    citation_share: 5,
  },
  competitors: true,
  minAnswers: 30,
};

export interface BrandChangeAlerts {
  brandId: string;
  brandName: string;
  competitorCount: number;
  settings: ChangeAlertSettings;
  /** The last day the daily check compared; null before the first. */
  lastCheckedDay: string | null;
  /** Changes found in the last 7 days. */
  recentChanges: number;
}

/**
 * A threshold as typed: a number above 0, at most one decimal, up to the
 * metric's largest. Empty (or null) gives null, the metric off; anything
 * else is invalid and gives undefined.
 */
export function parseChangeThreshold(
  metric: ChangeMetric,
  value: unknown,
): number | null | undefined {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (text === '') return null;
  if (!/^\d{1,3}(\.\d)?$/.test(text)) return undefined;
  const n = Number(text);
  return n > 0 && n <= THRESHOLD_MAX[metric] ? n : undefined;
}

/** The fewest answers as typed: a whole number from 10 to 100,000; else undefined. */
export function parseMinAnswers(value: unknown): number | undefined {
  const text = String(value ?? '').trim();
  if (!/^\d{1,6}$/.test(text)) return undefined;
  const n = Number(text);
  return n >= MIN_ANSWERS_MIN && n <= MIN_ANSWERS_MAX ? n : undefined;
}

/** Settings sent to the server, checked again there; undefined when any part is invalid. */
export function validSettings(input: unknown): ChangeAlertSettings | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const raw = input as Partial<ChangeAlertSettings>;
  if (typeof raw.enabled !== 'boolean' || typeof raw.competitors !== 'boolean') return undefined;
  const minAnswers = parseMinAnswers(raw.minAnswers);
  if (minAnswers === undefined) return undefined;
  const thresholds = {} as Record<ChangeMetric, number | null>;
  for (const metric of CHANGE_METRICS) {
    const value = parseChangeThreshold(metric, raw.thresholds?.[metric]);
    if (value === undefined) return undefined;
    thresholds[metric] = value;
  }
  return { enabled: raw.enabled, thresholds, competitors: raw.competitors, minAnswers };
}

type SettingsRow = {
  enabled: boolean;
  competitors: boolean;
  min_answers: number;
} & { [K in (typeof THRESHOLD_COLUMNS)[ChangeMetric]]: number | null };

/** A saved row as settings; no row: the defaults. */
export function settingsFromRow(row: SettingsRow | null | undefined): ChangeAlertSettings {
  if (!row) return DEFAULT_CHANGE_ALERTS;
  const thresholds = {} as Record<ChangeMetric, number | null>;
  for (const metric of CHANGE_METRICS) {
    const value = row[THRESHOLD_COLUMNS[metric]];
    thresholds[metric] = value === null || value === undefined ? null : Number(value);
  }
  return {
    enabled: row.enabled,
    thresholds,
    competitors: row.competitors,
    minAnswers: Number(row.min_answers),
  };
}

/** Settings as the row's columns. */
export function rowFromSettings(settings: ChangeAlertSettings): SettingsRow {
  const row = {
    enabled: settings.enabled,
    competitors: settings.competitors,
    min_answers: settings.minAnswers,
  } as SettingsRow;
  for (const metric of CHANGE_METRICS) {
    row[THRESHOLD_COLUMNS[metric]] = settings.thresholds[metric];
  }
  return row;
}

/** A change the daily check found (brand_change_alerts, 00691), as Overview lists it. */
export interface ChangeAlert {
  id: string;
  day: string;
  platform: string;
  /** null: the brand's own change. */
  competitorId: string | null;
  competitorName: string | null;
  metric: ChangeMetric;
  window: '3d' | '7d';
  current: number;
  baseline: number;
  change: number;
  currentAnswers: number;
}

/** The days a change was measured over: the 3 or 7 that end on the day it was found. */
export function changeWindowDays({ day, window }: Pick<ChangeAlert, 'day' | 'window'>): {
  from: string;
  to: string;
} {
  const days = window === '3d' ? 3 : 7;
  const from = new Date(Date.parse(`${day}T00:00:00Z`) - (days - 1) * 86_400_000);
  return { from: from.toISOString().slice(0, 10), to: day };
}

/** Overview lists the changes of this many days, today included. */
export const CHANGE_ALERT_DAYS = 7;

/** A change closed with × stays hidden in this browser for this long. */
export const CHANGE_DISMISS_MS = 7 * 86_400_000;

/** Metrics read as a share of answers, with a % sign. */
export const PERCENT_METRICS: readonly ChangeMetric[] = [
  'share_of_voice',
  'negative_sentiment',
  'citation_share',
];

/**
 * Whether the change is bad news for the brand: its own score, share or
 * citations fell, its negative share rose, its average position rose (a
 * worse place), or a competitor gained.
 */
export function isBadNews(alert: Pick<ChangeAlert, 'competitorId' | 'metric' | 'change'>): boolean {
  if (alert.competitorId) return alert.change > 0;
  if (alert.metric === 'negative_sentiment' || alert.metric === 'average_position') {
    return alert.change > 0;
  }
  return alert.change < 0;
}

/**
 * The changes to list: not closed (within CHANGE_DISMISS_MS), newest day
 * first, then bad news, then the biggest move, the brand's own before a
 * competitor's.
 */
export function pickChangeAlerts(
  alerts: readonly ChangeAlert[],
  dismissed: Record<string, number>,
  now: number,
): ChangeAlert[] {
  return alerts
    .filter((alert) => {
      const at = dismissed[alert.id];
      return !(typeof at === 'number' && now - at < CHANGE_DISMISS_MS);
    })
    .sort(
      (a, b) =>
        b.day.localeCompare(a.day) ||
        Number(isBadNews(b)) - Number(isBadNews(a)) ||
        Math.abs(b.change) - Math.abs(a.change) ||
        Number(a.competitorId !== null) - Number(b.competitorId !== null),
    );
}

/**
 * The listed changes split the way Overview tells them (owner, 25 Dec 2026:
 * showing only falls makes a team think nothing works): good news ("up")
 * and bad news ("down") counted apart, and the best rise listed first with
 * the biggest fall right under it, the rest after in `picked`'s order.
 * `picked` is pickChangeAlerts' list.
 */
export function balanceChangeAlerts(picked: readonly ChangeAlert[]): {
  ordered: ChangeAlert[];
  up: number;
  down: number;
} {
  const ups = picked.filter((alert) => !isBadNews(alert));
  const downs = picked.filter((alert) => isBadNews(alert));
  const lead = [ups[0], downs[0]].filter((alert): alert is ChangeAlert => Boolean(alert));
  return {
    ordered: [...lead, ...picked.filter((alert) => !lead.includes(alert))],
    up: ups.length,
    down: downs.length,
  };
}

/** A platform whose visibility moved less than this held, for the steady line. */
export const STEADY_MAX_CHANGE = 5;

/**
 * The platform to name when nothing rose ("Held at 18/100 on ChatGPT"): of
 * the platforms with enough answers and a visibility above 0, the one whose
 * visibility moved least on the period (under STEADY_MAX_CHANGE), the higher
 * score on a tie; null when none held.
 */
export function steadiestPlatform<
  T extends { status: string; visibility: number | null; change: number | null },
>(rows: readonly T[] | null | undefined): (T & { visibility: number; change: number }) | null {
  let best: (T & { visibility: number; change: number }) | null = null;
  for (const row of rows ?? []) {
    const { visibility, change } = row;
    if (row.status !== 'ok' || visibility === null || change === null) continue;
    if (!(visibility >= 1) || !(Math.abs(change) < STEADY_MAX_CHANGE)) continue;
    if (
      !best ||
      Math.abs(change) < Math.abs(best.change) ||
      (Math.abs(change) === Math.abs(best.change) && visibility > best.visibility)
    ) {
      best = row as T & { visibility: number; change: number };
    }
  }
  return best;
}
