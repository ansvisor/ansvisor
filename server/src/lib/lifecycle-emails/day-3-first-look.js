import { DEFAULT_LOCALE, translator } from '../i18n.js';
import { logger } from '../logger.js';
import { DAY_2_IDEAS, ideasSection } from './day-2-ideas.js';
import { DAY_3_COMPETITOR, competitorBody } from './day-3-competitor.js';
import { COLORS, eyebrow, heading, lifecycleHtml } from './shell.js';

/**
 * The trial's day-3 e-mail (owner, 2026-12-17: fewer mails in the first
 * week): the competitor comparison (day-3-competitor.js) and the prompt
 * ideas (day-2-ideas.js) in one mail, where they were two on days 2 and 3.
 *
 * Either half may be missing: a brand no competitor is ahead of gets only
 * the ideas, a brand whose list isn't ready only the comparison. Not ready
 * (null, the sweep tries again up to day 5) while both are.
 *
 * It replaces "day3_competitor": a workspace that had that mail before this
 * change doesn't get this one too (index.js dueMails, `replaces`).
 */

const divider = `<div style="height:1px;background:${COLORS.line};margin:28px 0 24px;"></div>`;

/**
 * @param {{ competitor: object | null, ideas: object | null }} data
 *   each half as its own mail's prepare() gives it
 * @param {string} [locale]
 * @returns {{ subject: string, html: string }}
 */
export function renderDay3FirstLook({ competitor, ideas }, locale = DEFAULT_LOCALE) {
  const t = translator(locale);
  const ideasPart = ideas
    ? (competitor
        ? divider
        : eyebrow(t('lifecycle.day2Ideas.eyebrow', { count: ideas.count, brand: ideas.brand }))) +
      heading(t('lifecycle.day2Ideas.title', { brand: ideas.brand })) +
      ideasSection(ideas, t)
    : '';
  const body = (competitor ? competitorBody(competitor, t) : '') + ideasPart;
  const subject = competitor
    ? t('lifecycle.day3Competitor.subject', { competitor: competitor.competitor })
    : t('lifecycle.day2Ideas.subject', { count: ideas.count });
  const preheader = competitor
    ? t('lifecycle.day3Competitor.preheader', {
        competitor: competitor.competitor,
        brand: competitor.brand,
        theirs: competitor.mentions.theirs,
        yours: competitor.mentions.yours,
      })
    : t('lifecycle.day2Ideas.preheader', { count: ideas.count, shown: ideas.top.length });
  return {
    subject,
    html: lifecycleHtml({
      preheader,
      body,
      why: t('lifecycle.why'),
      change: t('notifications.change'),
      unsubscribe: t('lifecycle.unsubscribe'),
    }),
  };
}

/** A half that fails to read is left out; the other still goes. */
async function half(mail, input) {
  try {
    return await mail.prepare(input);
  } catch (err) {
    logger.warn({ err, mail: mail.key }, '[lifecycle] part of the day-3 mail not read');
    return null;
  }
}

/** The day-3 e-mail, as the sweep (index.js) runs each mail. */
export const DAY_3_FIRST_LOOK = Object.freeze({
  key: 'day3_first_look',
  replaces: Object.freeze(['day3_competitor']),
  firstDay: 3,
  lastDay: 5,
  async prepare(input) {
    const [competitor, ideas] = await Promise.all([
      half(DAY_3_COMPETITOR, input),
      half(DAY_2_IDEAS, input),
    ]);
    if (!competitor && !ideas) return null;
    return { competitor, ideas };
  },
  render: renderDay3FirstLook,
});
