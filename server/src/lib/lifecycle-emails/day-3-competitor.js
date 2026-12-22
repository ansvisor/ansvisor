import { computeAiVisibilityScore } from '../../config/visibility-score.js';
import { loadDefinitions } from '../action-center/definitions/index.js';
import { appOrigin, escapeHtml } from '../notifications/email-shell.js';
import { DEFAULT_LOCALE, translator } from '../i18n.js';
import { logger } from '../logger.js';
import { topOpenAction, visibilityAggregates } from './reads.js';
import { COLORS, eyebrow, heading, lifecycleHtml, paragraph } from './shell.js';

/**
 * The trial's competitor comparison, "{competitor} is ahead of you in AI
 * answers", the first half of the day-3 mail (day-3-first-look.js):
 * the AI Visibility Score of the workspace's first brand and its top
 * competitors over the last WINDOW_DAYS days, the score the Competitors page
 * and Overview show (ai_visibility_aggregates_daily through
 * computeAiVisibilityScore, every competitor on the brand's answers), how
 * often each platform named the brand and the one ahead, the Action Center's
 * first move, and buttons to the Competitors page.
 *
 * Not ready (null, the sweep tries again up to day 5) while the brand has
 * fewer than MIN_ANSWERS answers in the window, or no competitor is ahead of
 * it by a whole point: a brand that leads gets no mail.
 */

/** The days the scores cover, today included. */
export const WINDOW_DAYS = 3;
/** The fewest answers in the window that make the scores worth an e-mail. */
export const MIN_ANSWERS = 20;
/** Competitors shown beside the brand. */
export const COMPETITORS_SHOWN = 3;
/** The platforms the counts are shown for, in this order, when the brand has answers on them. */
export const PLATFORMS = Object.freeze(['chatgpt-web', 'gemini-web', 'google-aio']);
/** Kinds whose own payload title is what the Action Center shows (web actionTexts). */
const SELF_TITLED = new Set(['content_opportunity', 'chat_finding', 'prompt_improve']);
const MAX_TITLE = 120;

const RED = '#B42318';
const OTHER_BAR = '#D9D2C5';
const DAY_MS = 24 * 60 * 60 * 1000;

export const competitorsUrl = () => `${appOrigin()}/dashboard/competitors`;
/** The Competitors page with its Add dialog open (?add=1). */
export const addCompetitorsUrl = () => `${competitorsUrl()}?add=1`;
export const actionCenterUrl = () => `${appOrigin()}/dashboard/action-center`;
export const actionUrl = (id) =>
  `${appOrigin()}/dashboard/action-center/actions/${encodeURIComponent(id)}`;

/** The last `length` whole UTC days, today included. */
export function windowDays(now = new Date(), length = WINDOW_DAYS) {
  const to = now.toISOString().slice(0, 10);
  const from = new Date(Date.parse(`${to}T00:00:00Z`) - (length - 1) * DAY_MS)
    .toISOString()
    .slice(0, 10);
  return { from, to };
}

const scoreOf = (answers, row) =>
  computeAiVisibilityScore({
    answers,
    mentionAnswers: Number(row?.mention_answers ?? 0),
    citationAnswers: Number(row?.citation_answers ?? 0),
    positionFactor: row?.position_factor == null ? null : Number(row.position_factor),
  }) ?? 0;

/**
 * The brand and its competitors from one ai_visibility_aggregates read,
 * each scored on the brand's answers (the Competitors page's shared
 * denominator), highest first; the brand before a competitor on a tie.
 * @returns {Array<{ id: string|null, name: string, score: number, mentions: number, you: boolean }>}
 */
export function scoreRows(brandName, agg) {
  const answers = Number(agg?.answers ?? 0);
  const rows = [
    {
      id: null,
      name: brandName,
      score: scoreOf(answers, agg),
      mentions: Number(agg?.mention_answers ?? 0),
      you: true,
    },
    ...(agg?.by_competitor ?? []).map((c) => ({
      id: String(c.competitor_id),
      name: c.name && String(c.name).trim() ? String(c.name) : String(c.competitor_id),
      score: scoreOf(answers, c),
      mentions: Number(c.mention_answers ?? 0),
      you: false,
    })),
  ];
  return rows.sort(
    (a, b) => b.score - a.score || Number(b.you) - Number(a.you) || a.name.localeCompare(b.name),
  );
}

/**
 * The competitor ahead of the brand: the highest scored, when its score
 * shows at least a whole point above the brand's. Null when the brand leads
 * or ties.
 */
export function aheadOf(rows) {
  const brand = rows.find((row) => row.you);
  const top = rows.find((row) => !row.you);
  if (!brand || !top) return null;
  return Math.round(top.score) > Math.round(brand.score) ? top : null;
}

/** The bars: the brand and the COMPETITORS_SHOWN highest competitors, highest first. */
export function barsOf(rows, shown = COMPETITORS_SHOWN) {
  const competitors = rows.filter((row) => !row.you).slice(0, shown);
  return rows.filter((row) => row.you || competitors.includes(row));
}

/**
 * The Action Center title of an action, as far as the server knows it: its
 * own title for the kinds that carry one, else its definition's name; null
 * for a kind with neither.
 * @param {{ kind: string, payload?: object }} action
 * @param {Map<string, string>} names definition id → name
 */
export function actionTitle(action, names) {
  const own = action?.payload?.title;
  const title =
    SELF_TITLED.has(action?.kind) && typeof own === 'string' && own.trim()
      ? own.trim()
      : (names.get(action?.kind) ?? null);
  if (!title) return null;
  return title.length > MAX_TITLE ? `${title.slice(0, MAX_TITLE - 1).trimEnd()}…` : title;
}

/** The first move: the team's top open action with its title, or null for the generic line. */
async function firstMove(brandId, now) {
  try {
    const action = await topOpenAction(brandId, now);
    if (!action) return null;
    const names = new Map((await loadDefinitions()).map((d) => [d.id, d.name]));
    const title = actionTitle(action, names);
    return title ? { id: action.id, title } : null;
  } catch (err) {
    logger.warn(
      { err, brandId },
      '[lifecycle] day-3 first move unavailable, using the generic line',
    );
    return null;
  }
}

/**
 * The mail's data for a brand, or null while it isn't ready (above).
 * @param {{ id: string, name: string }} brand
 */
export async function prepareDay3({ brand, now = new Date() }) {
  const days = windowDays(now);
  const agg = await visibilityAggregates(brand.id, days);
  if (Number(agg?.answers ?? 0) < MIN_ANSWERS) return null;
  const rows = scoreRows(brand.name, agg);
  const ahead = aheadOf(rows);
  if (!ahead) return null;
  const you = rows.find((row) => row.you);

  const platforms = [];
  for (const platform of PLATFORMS) {
    const one = await visibilityAggregates(brand.id, days, platform);
    if (Number(one?.answers ?? 0) === 0) continue;
    const theirs = (one.by_competitor ?? []).find((c) => String(c.competitor_id) === ahead.id);
    platforms.push({
      platform,
      yours: Number(one.mention_answers ?? 0),
      theirs: Number(theirs?.mention_answers ?? 0),
    });
  }

  return {
    brand: brand.name,
    days: WINDOW_DAYS,
    competitor: ahead.name,
    mentions: { yours: you.mentions, theirs: ahead.mentions },
    bars: barsOf(rows).map((row) => ({
      name: row.name,
      score: Math.round(row.score),
      you: row.you,
      ahead: row === ahead,
    })),
    platforms,
    move: await firstMove(brand.id, now),
  };
}

function barRow(bar, t) {
  const color = bar.you ? COLORS.gold : bar.ahead ? COLORS.ink : OTHER_BAR;
  const label = bar.you ? t('lifecycle.day3Competitor.you', { brand: bar.name }) : bar.name;
  const width = Math.min(100, Math.max(1, bar.score));
  return (
    `<tr><td style="padding:6px 0;font-size:14px;color:${COLORS.ink};font-weight:${bar.you ? 600 : 700};width:120px;">${escapeHtml(label)}</td>` +
    `<td style="padding:6px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>` +
    `<td width="${width}%" style="background:${color};height:14px;border-radius:7px;font-size:0;">&nbsp;</td>` +
    `<td style="font-size:0;">&nbsp;</td></tr></table></td>` +
    `<td align="right" style="padding:6px 0 6px 10px;font-size:18px;font-weight:700;color:${COLORS.ink};width:44px;">${escapeHtml(bar.score)}</td></tr>`
  );
}

function platformCell(row, width, t) {
  const theirsColor = row.theirs > row.yours ? RED : COLORS.ink;
  return (
    `<td align="center" width="${width}%" style="padding:10px 6px;border:1px solid ${COLORS.line};border-radius:10px;">` +
    `<div style="font-size:12px;color:${COLORS.muted};">${escapeHtml(t(`lifecycle.day3Competitor.platforms.${row.platform}`))}</div>` +
    `<div style="font-size:13px;color:${COLORS.ink};margin-top:2px;"><b>${escapeHtml(row.yours)}</b> ${escapeHtml(t('lifecycle.day3Competitor.versus'))} <b style="color:${theirsColor};">${escapeHtml(row.theirs)}</b></div></td>`
  );
}

function moveBox(move, competitor, t) {
  const title = move ? move.title : t('lifecycle.day3Competitor.moveGenericTitle', { competitor });
  const line = move
    ? t('lifecycle.day3Competitor.moveTopLine')
    : t('lifecycle.day3Competitor.moveGenericLine');
  const link = move
    ? t('lifecycle.day3Competitor.moveLink')
    : t('lifecycle.day3Competitor.moveGenericLink');
  const url = move ? actionUrl(move.id) : actionCenterUrl();
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLORS.goldSoft};border-radius:12px;margin:0 0 22px;"><tr><td style="padding:16px 18px;">` +
    `<div style="font-size:12px;font-weight:700;color:${COLORS.gold};text-transform:uppercase;letter-spacing:.04em;">${escapeHtml(t('lifecycle.day3Competitor.moveHead'))}</div>` +
    `<div style="margin-top:6px;font-size:16px;font-weight:700;color:${COLORS.ink};line-height:1.35;">${escapeHtml(title)}</div>` +
    `<div style="margin-top:4px;font-size:14px;color:${COLORS.body};line-height:1.5;">${escapeHtml(line)} <a href="${escapeHtml(url)}" style="color:${COLORS.ink};font-weight:600;">${escapeHtml(link)}</a></div>` +
    `</td></tr></table>`
  );
}

/**
 * The competitor part of a mail, eyebrow to buttons. Also the first half of
 * the day-3 mail (day-3-first-look.js).
 * @param {object} data as renderDay3Competitor's
 * @param {(key: string, values?: object) => string} t
 */
export function competitorBody(data, t) {
  const { brand, competitor } = data;
  const bars =
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 6px;">` +
    data.bars.map((bar) => barRow(bar, t)).join('') +
    `</table>`;
  const width = Math.floor(100 / Math.max(1, data.platforms.length));
  const platforms =
    data.platforms.length > 0
      ? paragraph(t('lifecycle.day3Competitor.platformsLead'), {
          size: 14,
          color: COLORS.muted,
          bottom: 0,
        }) +
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="6" style="border-collapse:separate;margin:8px -6px 18px;"><tr>` +
        data.platforms.map((row) => platformCell(row, width, t)).join('') +
        `</tr></table>`
      : '';
  const buttons =
    `<table role="presentation" cellpadding="0" cellspacing="0"><tr>` +
    `<td><a href="${escapeHtml(competitorsUrl())}" style="display:inline-block;background:${COLORS.ink};color:#ffffff;text-decoration:none;padding:13px 22px;border-radius:10px;font-size:15px;font-weight:600;">${escapeHtml(t('lifecycle.day3Competitor.button'))}</a></td>` +
    `<td width="10"></td>` +
    `<td><a href="${escapeHtml(addCompetitorsUrl())}" style="display:inline-block;border:1px solid ${COLORS.ink};color:${COLORS.ink};text-decoration:none;padding:12px 20px;border-radius:10px;font-size:15px;font-weight:600;">${escapeHtml(t('lifecycle.day3Competitor.addButton'))}</a></td>` +
    `</tr></table>` +
    `<p style="margin:14px 0 0;font-size:13px;line-height:1.55;color:${COLORS.muted};">${escapeHtml(t('lifecycle.day3Competitor.addNote'))}</p>`;
  return (
    eyebrow(t('lifecycle.day3Competitor.eyebrow', { brand, days: data.days })) +
    heading(t('lifecycle.day3Competitor.title', { competitor })) +
    paragraph(t('lifecycle.day3Competitor.scoreLead'), {
      size: 14,
      color: COLORS.muted,
      bottom: 8,
    }) +
    bars +
    platforms +
    moveBox(data.move, competitor, t) +
    buttons
  );
}

/**
 * @param {{ brand: string, days: number, competitor: string,
 *   mentions: { yours: number, theirs: number },
 *   bars: Array<{ name: string, score: number, you: boolean, ahead: boolean }>,
 *   platforms: Array<{ platform: string, yours: number, theirs: number }>,
 *   move: { id: string, title: string } | null }} data
 * @param {string} [locale]
 * @returns {{ subject: string, html: string }}
 */
export function renderDay3Competitor(data, locale = DEFAULT_LOCALE) {
  const t = translator(locale);
  const { brand, competitor } = data;
  const body = competitorBody(data, t);
  return {
    subject: t('lifecycle.day3Competitor.subject', { competitor }),
    html: lifecycleHtml({
      preheader: t('lifecycle.day3Competitor.preheader', {
        competitor,
        brand,
        theirs: data.mentions.theirs,
        yours: data.mentions.yours,
      }),
      body,
      why: t('lifecycle.why'),
      change: t('notifications.change'),
      unsubscribe: t('lifecycle.unsubscribe'),
    }),
  };
}

/** The day-3 e-mail, as the sweep (index.js) runs each mail. */
export const DAY_3_COMPETITOR = Object.freeze({
  key: 'day3_competitor',
  firstDay: 3,
  lastDay: 5,
  /** The brand against its competitors, or null while none is ahead (the sweep tries again). */
  prepare: ({ brand, now }) => prepareDay3({ brand, now }),
  render: renderDay3Competitor,
});
