import { appOrigin, escapeHtml } from '../notifications/email-shell.js';
import { DEFAULT_LOCALE, translator } from '../i18n.js';
import { newSuggestions } from './reads.js';
import { COLORS, button, eyebrow, heading, lifecycleHtml, paragraph } from './shell.js';

/**
 * The trial's prompt ideas, "Your 100 AI prompt ideas are ready". Since
 * 2026-12-17 (owner: fewer mails in the first week) they are sent inside
 * the day-3 mail (day-3-first-look.js), not on day 2 on their own; this
 * module keeps their list and their part of the mail: the five
 * prompt suggestions of the workspace's first brand with the most demand, and
 * a button to the rest in Prompts › Suggestions. Every trial gets a list of
 * 100 (suggestionTarget); until the brand has one (MIN_READY), it waits for a
 * later sweep, up to day 4.
 *
 * The estimated AI searches only pick and order the five: the e-mail shows
 * no number of them (owner, 2026-12-14: no AI search volume reaches a user).
 */

/** Suggestions shown in the e-mail. */
export const TOP = 5;
/** The fewest waiting suggestions that make a list worth an e-mail. */
export const MIN_READY = 20;

/** Where the whole list is. */
export const suggestionsUrl = () => `${appOrigin()}/dashboard/prompts/suggestions`;

/**
 * The `n` suggestions with the most demand: the highest estimated volume
 * first; one without an estimate after those with one, then in text order.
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

/**
 * @param {{ brand: string, count: number, top: Array<{ suggested_text: string, est_volume: number|null, topic_name?: string|null }> }} data
 * @param {string} [locale]
 * @returns {{ subject: string, html: string }}
 */
export function renderDay2Ideas(data, locale = DEFAULT_LOCALE) {
  const t = translator(locale);
  const { brand, count, top } = data;
  const body =
    eyebrow(t('lifecycle.day2Ideas.eyebrow', { count, brand })) +
    heading(t('lifecycle.day2Ideas.title', { brand })) +
    ideasSection(data, t);
  return {
    subject: t('lifecycle.day2Ideas.subject', { count }),
    html: lifecycleHtml({
      preheader: t('lifecycle.day2Ideas.preheader', { count, shown: top.length }),
      body,
      why: t('lifecycle.why'),
      change: t('notifications.change'),
      unsubscribe: t('lifecycle.unsubscribe'),
    }),
  };
}

/**
 * The ideas' part of a mail, after its heading: the intro, the five, how
 * many more, and the button to the list. Also the second half of the
 * day-3 mail (day-3-first-look.js).
 * @param {{ count: number, top: Array<{ suggested_text: string, topic_name?: string|null }> }} data
 * @param {(key: string, values?: object) => string} t
 */
export function ideasSection({ count, top }, t) {
  const shown = top.length;
  const cell = `padding:12px 14px;border-bottom:1px solid ${COLORS.line};`;
  const rows = top
    .map(
      (idea) =>
        `<tr><td style="${cell}"><div style="font-size:15px;color:${COLORS.ink};font-weight:600;line-height:1.35;">${escapeHtml(idea.suggested_text)}</div>` +
        (idea.topic_name
          ? `<div style="margin-top:4px;font-size:12px;color:${COLORS.muted};">${escapeHtml(idea.topic_name)}</div>`
          : '') +
        `</td></tr>`,
    )
    .join('');
  const table = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${COLORS.line};border-radius:12px;border-collapse:separate;margin:0 0 8px;"><tr><td style="padding:10px 14px;background:${COLORS.stone};border-radius:12px 12px 0 0;font-size:12px;font-weight:700;color:${COLORS.muted};text-transform:uppercase;letter-spacing:.04em;">${escapeHtml(t('lifecycle.day2Ideas.tableHead', { shown, count }))}</td></tr>${rows}</table>`;
  const more = count - shown;
  return (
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
    paragraph(t('lifecycle.day2Ideas.note'), { size: 13, color: COLORS.muted, bottom: 0 })
  );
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
