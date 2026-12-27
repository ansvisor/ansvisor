import { resolve } from '../../config/action-engine.js';
import { computeAiVisibilityScore } from '../../config/visibility-score.js';

/**
 * Change alerts (00691): what moved sharply on a brand's day, the brand's own
 * metrics and its tracked competitors', per platform. Pure: the sums come from
 * change_alert_sums (the daily rollups), the sweep that reads and writes them
 * is change-alerts-send.js.
 *
 * Each metric is compared twice, each window against the 28 days before it:
 *
 *   * '3d': the last three days, so a sharp move is told within days;
 *   * '7d': the last seven days, so a slower slide is told too.
 *
 * A single day is never compared on its own: AI answers swing day to day,
 * and a change must hold across several runs (owner rule, 12-18).
 *
 * Like for like (00748): the sums count only the pairs (a prompt on a
 * platform in a location) asked in both windows, each weighing the same in
 * both, so adding, pausing or rescheduling prompts is no change. A platform
 * left with fewer than MIN_PAIRS pairs is not compared.
 *
 * A side is compared only on enough answers (the brand's min_answers, on
 * both sides, of those pairs). A move at or past the brand's threshold, either way, is a
 * change; of the two windows the larger move is kept. The same subject,
 * platform and metric moving the same way again within COOLDOWN_DAYS is not
 * told again. Nothing here suggests an action: the alert states the change
 * and links to the evidence (owner rule: no actions from a one-day change).
 */

export const METRICS = Object.freeze([
  'visibility',
  'share_of_voice',
  'negative_sentiment',
  'average_position',
  'citation_share',
]);

/** The metrics told for a competitor: the rollups keep no rival sentiment or mean position. */
export const COMPETITOR_METRICS = Object.freeze(['visibility', 'share_of_voice', 'citation_share']);

/** The settings column holding each metric's threshold. */
export const THRESHOLD_COLUMNS = Object.freeze({
  visibility: 'visibility_points',
  share_of_voice: 'share_of_voice_points',
  negative_sentiment: 'negative_sentiment_points',
  average_position: 'position_places',
  citation_share: 'citation_share_points',
});

/** The defaults a new row gets (00691): points out of 100, places for position. */
export const DEFAULT_SETTINGS = Object.freeze({
  enabled: true,
  visibility_points: 10,
  share_of_voice_points: 5,
  negative_sentiment_points: 10,
  citation_share_points: 5,
  position_places: 1,
  competitors: true,
  min_answers: 30,
});

/**
 * The fewest pairs asked in both windows for a platform to be compared: what
 * the pulse and the Action Center ask of a platform before its rate is a
 * rate (config/action-engine.js, platformMinPrompts).
 */
export const MIN_PAIRS = resolve().detection.platformMinPrompts;

/** The window each compared window is measured against. */
const BASELINE_OF = Object.freeze({ '3d': 'base_3d', '7d': 'base_7d' });

/** A change told once is not told again, the same way, for this many days. */
export const COOLDOWN_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

const num = (v) => (v === null || v === undefined ? 0 : Number(v) || 0);
const round1 = (n) => Math.round(n * 10) / 10;
const pct = (part, whole) => (whole > 0 ? (part / whole) * 100 : null);

/** 'YYYY-MM-DD' `n` days before `day`. */
export function daysBefore(day, n) {
  return new Date(Date.parse(`${day}T00:00:00Z`) - n * DAY_MS).toISOString().slice(0, 10);
}

/**
 * A metric's value on one side, with the sample it stands on; null when the
 * side can't say (too few pairs or answers, columns not yet written, no sentiment).
 *
 * @param {string} metric
 * @param {object} row change_alert_sums' row for the subject, platform and window
 * @param {{ allMentions: number, minAnswers: number, sentiment: boolean, links?: object|null }} ctx
 *   allMentions: the brand's and every competitor's mentions on that platform and window;
 *   links: the brand's row on that platform and window, whose citation_links count every
 *   link the answers cite (a competitor's row has none of its own)
 * @returns {{ value: number, sample: number } | null}
 */
export function metricValue(metric, row, { allMentions, minAnswers, sentiment, links = row }) {
  if (!row || num(row.pairs) < MIN_PAIRS) return null;
  const answers = num(row.answers);
  if (answers < minAnswers) return null;
  switch (metric) {
    case 'visibility': {
      const position = num(row.position_count);
      const value = computeAiVisibilityScore({
        answers,
        mentionAnswers: num(row.mention_answers),
        citationAnswers: num(row.citation_answers),
        positionFactor: position > 0 ? num(row.sum_inv_position) / position : null,
      });
      return value === null ? null : { value, sample: answers };
    }
    case 'share_of_voice': {
      const value = pct(num(row.total_mentions), allMentions);
      return value === null ? null : { value: round1(value), sample: answers };
    }
    case 'negative_sentiment': {
      if (!sentiment || row.complete === false) return null;
      const mentioned = num(row.mention_answers);
      if (mentioned < minAnswers) return null;
      return { value: round1((num(row.negative_count) / mentioned) * 100), sample: mentioned };
    }
    case 'average_position': {
      if (row.sum_position === null || row.sum_position === undefined) return null;
      const placed = num(row.position_count);
      if (placed < minAnswers) return null;
      return { value: round1(num(row.sum_position) / placed), sample: placed };
    }
    case 'citation_share': {
      if (!links || row.complete === false || links.complete === false) return null;
      const cited = num(links.citation_links);
      if (cited < minAnswers) return null;
      return { value: round1((num(row.total_citations) / cited) * 100), sample: answers };
    }
    default:
      return null;
  }
}

/**
 * The changes on a brand's day.
 *
 * @param {{
 *   sums: object[],                 change_alert_sums rows
 *   settings: object,               the brand's brand_change_alert_settings row
 *   competitors: Map<string, string>, tracked competitor id → name
 *   sentiment?: boolean,            the brand has sentiment on
 * }} input
 * @returns {{
 *   platform: string, competitorId: string|null, metric: string,
 *   window: '3d'|'7d', current: number, baseline: number, change: number,
 *   currentAnswers: number, baselineAnswers: number,
 * }[]}
 */
export function detectChanges({ sums, settings, competitors, sentiment = true }) {
  if (!settings?.enabled) return [];
  const minAnswers = Math.max(1, num(settings.min_answers) || DEFAULT_SETTINGS.min_answers);

  // subject → platform → window → row; and every subject's mentions per platform and window.
  const bySubject = new Map();
  const mentions = new Map();
  for (const row of sums ?? []) {
    const subject = String(row.subject);
    const isBrand = subject === 'brand';
    if (!isBrand && !competitors.has(subject)) continue;
    if (!bySubject.has(subject)) bySubject.set(subject, new Map());
    const platforms = bySubject.get(subject);
    if (!platforms.has(row.platform)) platforms.set(row.platform, new Map());
    platforms.get(row.platform).set(row.time_window, row);
    const key = `${row.platform}|${row.time_window}`;
    mentions.set(key, (mentions.get(key) ?? 0) + num(row.total_mentions));
  }

  const changes = [];
  for (const [subject, platforms] of bySubject) {
    const isBrand = subject === 'brand';
    if (!isBrand && !settings.competitors) continue;
    const metrics = isBrand ? METRICS : COMPETITOR_METRICS;
    for (const [platform, windows] of platforms) {
      for (const metric of metrics) {
        const threshold = settings[THRESHOLD_COLUMNS[metric]];
        if (threshold === null || threshold === undefined || !(Number(threshold) > 0)) continue;
        let best = null;
        for (const [window, baseWindow] of Object.entries(BASELINE_OF)) {
          const side = (name) =>
            metricValue(metric, windows.get(name), {
              allMentions: mentions.get(`${platform}|${name}`) ?? 0,
              links: bySubject.get('brand')?.get(platform)?.get(name) ?? null,
              minAnswers,
              sentiment,
            });
          const current = side(window);
          const baseline = side(baseWindow);
          if (!current || !baseline) continue;
          const change = round1(current.value - baseline.value);
          if (Math.abs(change) < Number(threshold)) continue;
          if (best && Math.abs(best.change) >= Math.abs(change)) continue;
          best = {
            platform,
            competitorId: isBrand ? null : subject,
            metric,
            window,
            current: current.value,
            baseline: baseline.value,
            change,
            currentAnswers: current.sample,
            baselineAnswers: baseline.sample,
          };
        }
        if (best) changes.push(best);
      }
    }
  }
  return changes;
}

/** The key that makes two changes "the same move": subject, platform, metric and direction. */
export function moveKey({ competitorId, platform, metric, change }) {
  return [competitorId ?? 'brand', platform, metric, Math.sign(Number(change))].join('|');
}

/**
 * Of the day's changes, those not already told the same way within
 * COOLDOWN_DAYS before `day`.
 *
 * @param {ReturnType<typeof detectChanges>} changes
 * @param {{ day: string, platform: string, competitor_id: string|null, metric: string, change: number }[]} recent
 *   the brand's alerts of the last COOLDOWN_DAYS days
 * @param {string} day
 */
export function newChanges(changes, recent, day) {
  const since = daysBefore(day, COOLDOWN_DAYS);
  const told = new Set(
    (recent ?? [])
      .filter((r) => r.day > since && r.day < day)
      .map((r) =>
        moveKey({
          competitorId: r.competitor_id,
          platform: r.platform,
          metric: r.metric,
          change: r.change,
        }),
      ),
  );
  return changes.filter((c) => !told.has(moveKey(c)));
}

/**
 * The day the check compares next: the newest ready day after the last one
 * checked, of yesterday and today; null when there is none.
 *
 * @param {{ today: string, lastChecked: string|null, ready: (day: string) => boolean }} input
 */
export function dayToCheck({ today, lastChecked, ready }) {
  for (const day of [today, daysBefore(today, 1)]) {
    if (lastChecked && day <= lastChecked) return null;
    if (ready(day)) return day;
  }
  return null;
}

/** The change_alert.detected webhook event. */
export const CHANGE_ALERT_DETECTED = 'change_alert.detected';

/**
 * The webhook payload for a brand's day: every new change, the brand's and
 * its competitors', with the numbers it stands on.
 *
 * @param {{ id: string, name: string }} brand
 * @param {string} day
 * @param {ReturnType<typeof detectChanges>} changes
 * @param {Map<string, string>} competitors id → name
 */
export function changeAlertPayload(brand, day, changes, competitors) {
  return {
    event: CHANGE_ALERT_DETECTED,
    brand: { id: brand.id, name: brand.name },
    day,
    changes: changes.map((c) => ({
      subject: c.competitorId
        ? { type: 'competitor', id: c.competitorId, name: competitors.get(c.competitorId) ?? null }
        : { type: 'brand', id: brand.id, name: brand.name },
      platform: c.platform,
      metric: c.metric,
      window: c.window,
      current: c.current,
      baseline: c.baseline,
      change: c.change,
      current_answers: c.currentAnswers,
      baseline_answers: c.baselineAnswers,
    })),
  };
}
