import { appOrigin, escapeHtml } from '../notifications/email-shell.js';
import { DEFAULT_LOCALE, formatLocale, translator } from '../i18n.js';
import { newSuggestions } from './reads.js';
import { COLORS, button, eyebrow, heading, lifecycleHtml, paragraph } from './shell.js';

/**
 * The trial's day-2 e-mail, "Your 100 AI prompt ideas are ready": the five
 * prompt suggestions of the workspace's first brand with the highest
 * estimated monthly AI searches, and a button to the rest in Prompts ›
 * Suggestions. Every trial gets a list of 100 (suggestionTarget); until the
 * brand has one (MIN_READY), it waits for a later sweep, up to day 4.
 */

/** Suggestions shown in the e-mail. */
export const TOP = 5;
/** The fewest waiting suggestions that make a list worth an e-mail. */
export const MIN_READY = 20;

/** Where the whole list is. */
export const suggestionsUrl = () => `${appOrigin()}/dashboard/prompts/suggestions`;

/**
 * The `n` suggestions with the highest estimated volume, highest first; one
 * without an estimate after those with one, then in text order.
 * @param {Array<{ suggested_text: string, est_volume: number|null, topic_name?: string|null }>} rows
 */
export function topIdeas(rows, n = TOP) {
  const volume = (row) =>
    typeof row.est_volume === 'number' && Number.isFinite(row.est_volume) ? row.est_volume : -1;
  return [...rows]
    .sort(
      (a, b) =>
        volume(b) - volume(a) || String(a.suggested_text).localeCompare(String(b.suggested_text)),
    )
    .slice(0, n);
}

/** "2.4K": a volume as the e-mail shows it. */
export function shortVolume(value, locale = DEFAULT_LOCALE) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '–';
  return new Intl.NumberFormat(formatLocale(locale), {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
}

/**
 * @param {{ brand: string, count: number, top: Array<{ suggested_text: string, est_volume: number|null, topic_name?: string|null }> }} data
 * @param {string} [locale]
 * @returns {{ subject: string, html: string }}
 */
export function renderDay2Ideas({ brand, count, top }, locale = DEFAULT_LOCALE) {
  const t = translator(locale);
  const shown = top.length;
  const cell = `padding:12px 14px;border-bottom:1px solid ${COLORS.line};`;
  const rows = top
    .map(
      (idea) =>
        `<tr><td style="${cell}"><div style="font-size:15px;color:${COLORS.ink};font-weight:600;line-height:1.35;">${escapeHtml(idea.suggested_text)}</div>` +
        (idea.topic_name
          ? `<div style="margin-top:4px;font-size:12px;color:${COLORS.muted};">${escapeHtml(idea.topic_name)}</div>`
          : '') +
        `</td><td align="right" style="${cell}white-space:nowrap;"><span style="font-size:15px;font-weight:700;color:${COLORS.ink};">${escapeHtml(shortVolume(idea.est_volume, locale))}</span><span style="font-size:12px;color:${COLORS.muted};"> ${escapeHtml(t('lifecycle.day2Ideas.perMonth'))}</span></td></tr>`,
    )
    .join('');
  const table = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${COLORS.line};border-radius:12px;border-collapse:separate;margin:0 0 8px;"><tr><td colspan="2" style="padding:10px 14px;background:${COLORS.stone};border-radius:12px 12px 0 0;font-size:12px;font-weight:700;color:${COLORS.muted};text-transform:uppercase;letter-spacing:.04em;">${escapeHtml(t('lifecycle.day2Ideas.tableHead', { shown, count }))}</td></tr>${rows}</table>`;
  const more = count - shown;
  const body =
    eyebrow(t('lifecycle.day2Ideas.eyebrow', { count, brand })) +
    heading(t('lifecycle.day2Ideas.title', { brand })) +
    paragraph(t('lifecycle.day2Ideas.intro', { count, shown })) +
    table +
    (more > 0
      ? paragraph(t('lifecycle.day2Ideas.more', { more }), {
          size: 13,
          color: COLORS.muted,
          bottom: 22,
        })
      : '') +
    button(t('lifecycle.day2Ideas.button', { count }), suggestionsUrl()) +
    paragraph(t('lifecycle.day2Ideas.note'), { size: 13, color: COLORS.muted, bottom: 0 });
  return {
    subject: t('lifecycle.day2Ideas.subject', { count }),
    html: lifecycleHtml({
      preheader: t('lifecycle.day2Ideas.preheader', { count, shown }),
      body,
      why: t('lifecycle.why'),
      change: t('notifications.change'),
      unsubscribe: t('lifecycle.unsubscribe'),
    }),
  };
}

/** The day-2 e-mail, as the sweep (index.js) runs each mail. */
export const DAY_2_IDEAS = Object.freeze({
  key: 'day2_ideas',
  firstDay: 2,
  lastDay: 4,
  /** The brand's list, or null while it isn't ready (the sweep tries again). */
  async prepare({ brand }) {
    const rows = await newSuggestions(brand.id);
    if (rows.length < MIN_READY) return null;
    return { brand: brand.name, count: rows.length, top: topIdeas(rows) };
  },
  render: renderDay2Ideas,
});
