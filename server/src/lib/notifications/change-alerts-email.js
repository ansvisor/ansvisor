import { formatLocale, formatNumberIn, translator } from '../i18n.js';
import { platformLabel } from '../pulse/format.js';
import { appOrigin, notificationHtml, tagLinks } from './email-shell.js';

/**
 * The change alerts e-mail (00691, Settings › Notifications, "Change
 * alerts"): one a day at most per brand and person, listing the day's new
 * sharp changes, the brand's and its competitors'. It states each change and
 * the numbers it stands on; it suggests no action (owner rule: no actions
 * from a short-lived change).
 */

export const KIND = 'change_alerts';

/** The most changes listed; the rest are counted. */
export const MAX_ITEMS = 8;

/** The changes a weekly or monthly summary lists; the rest are counted. */
export const SUMMARY_ITEMS = 3;

/** Metrics shown as a share of answers, with a % sign. */
const PERCENT = new Set(['share_of_voice', 'negative_sentiment', 'citation_share']);

/** Brand Visibility's Overview, where the changes show. */
export const changesUrl = () => `${appOrigin()}/dashboard/insights`;

/** A 'YYYY-MM-DD' day as the reader writes it, e.g. "Dec 24". */
export function dayLabel(day, locale) {
  return new Intl.DateTimeFormat(formatLocale(locale), {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`));
}

/** Biggest first: the brand's own changes before a rival's of the same size. */
function byWeight(a, b) {
  const size = Math.abs(b.change) - Math.abs(a.change);
  if (size !== 0) return size;
  return (a.competitorId ? 1 : 0) - (b.competitorId ? 1 : 0);
}

/**
 * Whether the change is bad news for the brand, as Overview reads it: its
 * own score, share or citations fell, its negative share or average position
 * rose, or a competitor gained.
 */
export function isBadNews(change) {
  if (change.competitorId) return change.change > 0;
  if (change.metric === 'negative_sentiment' || change.metric === 'average_position') {
    return change.change > 0;
  }
  return change.change < 0;
}

/**
 * The changes in the order Overview lists them (owner, 25 Dec 2026: showing
 * only falls makes a team think nothing works): the best rise first, the
 * biggest fall second, then the rest biggest first; with the rises ("up")
 * and falls ("down") counted.
 *
 * @param {object[]} changes
 * @returns {{ ordered: object[], up: number, down: number }}
 */
export function balanceChanges(changes) {
  const sorted = [...changes].sort(byWeight);
  const ups = sorted.filter((change) => !isBadNews(change));
  const downs = sorted.filter((change) => isBadNews(change));
  const lead = [ups[0], downs[0]].filter(Boolean);
  return {
    ordered: [...lead, ...sorted.filter((change) => !lead.includes(change))],
    up: ups.length,
    down: downs.length,
  };
}

/**
 * One line of the list, e.g. "Gemini: your Visibility score 29.8/100, down
 * from 41.2 (last 3 days, 1,240 answers)." Never "pts" (#3815).
 */
export function changeLine(change, competitors, locale) {
  const t = translator(locale);
  const n = (value) => formatNumberIn(locale, value, { maximumFractionDigits: 1 });
  const unit = PERCENT.has(change.metric) ? '%' : '';
  // A score out of 100 says so once, after the current value.
  const outOf = change.metric === 'visibility' ? '/100' : unit;
  const values = {
    platform: platformLabel(change.platform),
    subject: change.competitorId
      ? t('notifications.changeAlerts.rival', {
          name: competitors.get(change.competitorId) ?? t('notifications.changeAlerts.aRival'),
        })
      : t('notifications.changeAlerts.you'),
    metric: t(`notifications.changeAlerts.metrics.${change.metric}`),
    change: n(Math.abs(change.change)),
    baseline: `${n(change.baseline)}${unit}`,
    current: `${n(change.current)}${outOf}`,
    window: t(`notifications.changeAlerts.windows.${change.window}`),
    answers: formatNumberIn(locale, change.currentAnswers, { maximumFractionDigits: 0 }),
  };
  // A higher average position is a worse place in the answer.
  const way =
    change.metric === 'average_position'
      ? change.change > 0
        ? 'worse'
        : 'better'
      : change.change > 0
        ? 'rose'
        : 'fell';
  return t(`notifications.changeAlerts.item.${way}`, values);
}

/**
 * @param {{ brand: string, day: string, changes: object[], competitors: Map<string, string> }} what
 * @param {string} locale
 */
export function renderChangeAlertsEmail({ brand, day, changes, competitors }, locale) {
  const t = translator(locale);
  const { ordered, up, down } = balanceChanges(changes);
  const shown = ordered.slice(0, MAX_ITEMS);
  const more = ordered.length - shown.length;
  const values = { brand, count: changes.length, day: dayLabel(day, locale), up, down };
  const items = shown.map((change) => changeLine(change, competitors, locale));
  if (more > 0) items.push(t('notifications.changeAlerts.more', { count: more }));
  return {
    subject: t('notifications.changeAlerts.subject', values),
    html: tagLinks(
      notificationHtml({
        title: t('notifications.changeAlerts.title', values),
        lines: [
          t('notifications.changeAlerts.line', values),
          t('notifications.changeAlerts.counts', values),
        ],
        items,
        button: { label: t('notifications.changeAlerts.button'), url: changesUrl() },
        why: t('notifications.changeAlerts.why', values),
        change: t('notifications.change'),
      }),
      KIND,
    ),
  };
}

/**
 * The summary's lines for a brand's changes: each listed change, then the
 * rest counted, with a link to Overview after the last one (none for an
 * outside reader, who can't sign in).
 *
 * @param {{ total: number, top: object[], competitors: Map<string, string> } | null} changes
 * @returns {Array<string | { text: string, link: { label: string, url: string } }>}
 */
export function changeLines(changes, locale, { link = true } = {}) {
  if (!changes?.top?.length) return [];
  const t = translator(locale);
  const lines = changes.top.map((change) => changeLine(change, changes.competitors, locale));
  const more = changes.total - changes.top.length;
  if (more > 0) lines.push(t('notifications.changeAlerts.more', { count: more }));
  if (!link) return lines;
  const last = lines.pop();
  return [
    ...lines,
    { text: last, link: { label: t('notifications.changeAlerts.button'), url: changesUrl() } },
  ];
}
