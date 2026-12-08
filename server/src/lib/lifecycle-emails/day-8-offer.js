import { FIRST_MONTH_PERCENT_OFF, PLAN_PRICES, TRIAL_DAYS } from '../../config/plans.js';
import { appOrigin, escapeHtml } from '../notifications/email-shell.js';
import { DEFAULT_LOCALE, formatNumberIn, translator } from '../i18n.js';
import { logger } from '../logger.js';
import { PLATFORMS, scoreRows } from './day-3-competitor.js';
import {
  aiVisits,
  answersWithoutBrand,
  chatsStarted,
  promptCount,
  promptTexts,
  visibilityAggregates,
} from './reads.js';
import { COLORS, button, eyebrow, heading, lifecycleHtml, paragraph } from './shell.js';

/**
 * The day-8 e-mail, "Your free trial has ended. Your next chapter awaits
 * your move": the offer of a plan, to the admins of a workspace whose free
 * trial ended without a plan ever being paid for (audience 'ended_unpaid',
 * index.js endedUnpaid). Two versions, picked per workspace:
 *
 *   - used: the trial's 7 days of the first brand (prompts tracked, its AI
 *     Visibility Score with the change over the trial, AI visits when AI
 *     traffic is connected); with no answers at all, the offer alone;
 *   - hardly used (isHardlyUsed): what AI said without them in the trial,
 *     how often it named the competitor it named most and the brand, out of
 *     the trial's answers, and up to MISSED_SHOWN questions it answered
 *     naming that competitor and not the brand. With no competitor named,
 *     the used version.
 *
 * Then, in both, why it matters, why teams choose Ansvisor, the plans'
 * prices with the first-month offer (FIRST_MONTH_PERCENT_OFF) and the
 * yearly price, and a button to Billing. Always ready: the offer matters
 * most, so a read that fails leaves its part out rather than the mail.
 */

/** Questions answered without the brand shown. */
export const MISSED_SHOWN = 3;
/** The days at each end of the trial whose scores make the visibility change. */
export const CHANGE_DAYS = 3;
/** The fewest answers at each end of the trial for the change to be shown. */
export const MIN_CHANGE_ANSWERS = 10;
/** The plans the mail prices, in order. */
export const PRICED_PLANS = Object.freeze(['starter', 'growth']);

const GREEN = '#067647';
const RED = '#B42318';
const DAY_MS = 24 * 60 * 60 * 1000;

export const billingUrl = () => `${appOrigin()}/dashboard/settings?tab=billing`;

/**
 * The trial's span: its start to TRIAL_DAYS later, as ISO times (`to`
 * excluded) and as whole UTC days (both ends included) for the daily
 * aggregates; `first` and `last` the CHANGE_DAYS days at each end.
 * @param {Date} start trialStartOf(org)
 */
export function trialSpan(start) {
  const day = (ms) => new Date(ms).toISOString().slice(0, 10);
  const from = start.getTime();
  const to = from + TRIAL_DAYS * DAY_MS;
  return {
    times: { from: new Date(from).toISOString(), to: new Date(to).toISOString() },
    days: { from: day(from), to: day(to - 1) },
    first: { from: day(from), to: day(from + (CHANGE_DAYS - 1) * DAY_MS) },
    last: { from: day(to - CHANGE_DAYS * DAY_MS), to: day(to - 1) },
  };
}

/**
 * Whether the workspace hardly used its trial. The server can't see visits
 * (they're in PostHog), so it reads what people did after day 0, the day
 * setup ran: no prompt added to the first brand, and no Chat conversation
 * started in the workspace, from 24 hours after the trial's start.
 * @param {{ promptsAdded: number, chats: number }} activity
 */
export const isHardlyUsed = ({ promptsAdded, chats }) => promptsAdded === 0 && chats === 0;

/** The first-month offer and yearly prices of each plan, computed from the plan config. */
export function offerPrices(prices = PLAN_PRICES, percentOff = FIRST_MONTH_PERCENT_OFF) {
  return PRICED_PLANS.map((plan) => {
    const { monthly, annual } = prices[plan];
    return {
      plan,
      monthly,
      firstMonth: Math.round(monthly * (100 - percentOff)) / 100,
      annual,
      annualPerMonth: Math.round(annual / 12),
      yearlyPercentOff: Math.round((1 - annual / (monthly * 12)) * 100),
    };
  });
}

/**
 * The questions answered without the brand that named the competitor:
 * the prompts of `answers` (answersWithoutBrand) where its mention_count
 * is above 0, the ones with most such answers first, at most `limit`.
 * @returns {string[]} prompt ids
 */
export function missedPromptIds(answers, competitorId, limit = MISSED_SHOWN) {
  const counts = new Map();
  for (const answer of answers) {
    const entry = (
      Array.isArray(answer.competitor_mentions) ? answer.competitor_mentions : []
    ).find((m) => String(m?.competitor_id) === String(competitorId));
    if (Number(entry?.mention_count ?? 0) <= 0) continue;
    counts.set(answer.prompt_id, (counts.get(answer.prompt_id) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort(([a, x], [b, y]) => y - x || String(a).localeCompare(String(b)))
    .slice(0, limit)
    .map(([id]) => id);
}

/** The competitor named in most answers, or null when none was named. */
export function topCompetitor(agg) {
  const [top] = [...(agg?.by_competitor ?? [])]
    .map((c) => ({
      id: String(c.competitor_id),
      name: c.name && String(c.name).trim() ? String(c.name) : String(c.competitor_id),
      mentions: Number(c.mention_answers ?? 0),
    }))
    .sort((a, b) => b.mentions - a.mentions || a.name.localeCompare(b.name));
  return top && top.mentions > 0 ? top : null;
}

const brandScore = (brandName, agg) =>
  Math.round(scoreRows(brandName, agg).find((row) => row.you)?.score ?? 0);

/** The used version's recap, or null when the trial left no answers. */
async function recapOf(brand, span) {
  const all = await visibilityAggregates(brand.id, span.days);
  if (Number(all?.answers ?? 0) === 0) return null;
  const [first, last, prompts, visits] = await Promise.all([
    visibilityAggregates(brand.id, span.first),
    visibilityAggregates(brand.id, span.last),
    promptCount(brand.id),
    aiVisits(brand.id, span.times),
  ]);
  const enough = (agg) => Number(agg?.answers ?? 0) >= MIN_CHANGE_ANSWERS;
  const compared = enough(first) && enough(last);
  const score = compared ? brandScore(brand.name, last) : brandScore(brand.name, all);
  return {
    prompts,
    score,
    change: compared ? score - brandScore(brand.name, first) : null,
    visits,
  };
}

/** The hardly-used version's snapshot, or null when no competitor was named. */
async function snapshotOf(brand, span) {
  const agg = await visibilityAggregates(brand.id, span.days);
  const answers = Number(agg?.answers ?? 0);
  const competitor = answers > 0 ? topCompetitor(agg) : null;
  if (!competitor) return null;
  const platforms = [];
  for (const platform of PLATFORMS) {
    const one = await visibilityAggregates(brand.id, span.days, platform);
    if (Number(one?.answers ?? 0) > 0) platforms.push(platform);
  }
  const ids = missedPromptIds(await answersWithoutBrand(brand.id, span.times), competitor.id);
  const texts = await promptTexts(brand.id, ids);
  return {
    competitor: competitor.name,
    theirs: competitor.mentions,
    yours: Number(agg.mention_answers ?? 0),
    answers,
    questions: await promptCount(brand.id),
    platforms,
    missed: ids.filter((id) => texts.has(id)).map((id) => texts.get(id)),
  };
}

/** A part of the mail that failed to read is left out: logged, null. */
async function orNull(read, what, ids) {
  try {
    return await read();
  } catch (err) {
    logger.warn({ err, ...ids }, `[lifecycle] day-8 ${what} unavailable, leaving it out`);
    return null;
  }
}

/**
 * The mail's data: the version for the workspace, with its numbers.
 * @param {{ org: { id: string }, brand: { id: string, name: string }, start: Date }} input
 */
export async function prepareDay8({ org, brand, start }) {
  const span = trialSpan(start);
  const ids = { orgId: org.id, brandId: brand.id };
  const after = new Date(start.getTime() + DAY_MS).toISOString();
  const activity = await orNull(
    async () => ({
      promptsAdded: await promptCount(brand.id, { since: after }),
      chats: await chatsStarted(org.id, after),
    }),
    'activity',
    ids,
  );
  if (activity && isHardlyUsed(activity)) {
    const snapshot = await orNull(() => snapshotOf(brand, span), 'snapshot', ids);
    if (snapshot) return { variant: 'low', brand: brand.name, days: TRIAL_DAYS, ...snapshot };
  }
  return {
    variant: 'used',
    brand: brand.name,
    days: TRIAL_DAYS,
    recap: await orNull(() => recapOf(brand, span), 'recap', ids),
  };
}

// ---------- render ----------

/** Stands in for a bold part of a line, so the rest of it is escaped. */
const MARK = '\u0001';

/** `line` escaped, with MARK replaced by `bold` (plain text) in bold. */
const withBold = (line, bold) => escapeHtml(line).replace(MARK, `<b>${escapeHtml(bold)}</b>`);

function money(amount, locale) {
  const whole = Number.isInteger(amount);
  return formatNumberIn(locale, amount, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  });
}

/** "A, B and C", in the message's words. */
const listOf = (items, k) =>
  items.length > 1
    ? k('low.list', { first: items.slice(0, -1).join(', '), last: items[items.length - 1] })
    : (items[0] ?? k('low.ai'));

function stat(label, value, sub = null) {
  const below = sub
    ? `<div style="font-size:12px;color:${sub.color};margin-top:2px;">${escapeHtml(sub.text)}</div>`
    : '';
  return (
    `<td align="center" width="25%" valign="top" style="padding:10px 4px;border:1px solid ${COLORS.line};border-radius:10px;">` +
    `<div style="font-size:20px;font-weight:700;color:${COLORS.ink};">${escapeHtml(value)}</div>` +
    `<div style="font-size:12px;color:${COLORS.muted};margin-top:2px;">${escapeHtml(label)}</div>${below}</td>`
  );
}

function recapBlock(data, k, locale) {
  const { recap } = data;
  if (!recap) return '';
  let change = null;
  if (recap.change > 0) {
    change = { text: k('used.up', { delta: recap.change, days: data.days }), color: GREEN };
  } else if (recap.change < 0) {
    change = { text: k('used.down', { delta: -recap.change, days: data.days }), color: RED };
  }
  const cells = [
    stat(k('used.promptsTracked'), formatNumberIn(locale, recap.prompts)),
    stat(k('used.visibility'), formatNumberIn(locale, recap.score), change),
    recap.visits === null ? '' : stat(k('used.aiVisits'), formatNumberIn(locale, recap.visits)),
  ].join('');
  return (
    paragraph(k('used.recapLead', { days: data.days, brand: data.brand }), {
      size: 13,
      color: COLORS.muted,
      bottom: 6,
    }) +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="6" style="border-collapse:separate;margin:0 -6px 20px;"><tr>${cells}</tr></table>`
  );
}

function barRow(label, count, answers, color, you) {
  const width = Math.min(100, Math.max(1, Math.round((count / Math.max(1, answers)) * 100)));
  return (
    `<tr><td style="padding:6px 0;font-size:14px;color:${COLORS.ink};font-weight:${you ? 600 : 700};width:120px;">${escapeHtml(label)}</td>` +
    `<td style="padding:6px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>` +
    `<td width="${width}%" style="background:${color};height:14px;border-radius:7px;font-size:0;">&nbsp;</td>` +
    `<td style="font-size:0;">&nbsp;</td></tr></table></td>` +
    `<td align="right" style="padding:6px 0 6px 10px;font-size:18px;font-weight:700;color:${COLORS.ink};width:44px;">${escapeHtml(count)}</td></tr>`
  );
}

function missedBlock(data, k) {
  if (data.missed.length === 0) return '';
  const rows = data.missed
    .map(
      (text) =>
        `<tr><td style="padding:9px 12px;border-top:1px solid ${COLORS.line};font-size:14px;color:${COLORS.ink};">“${escapeHtml(text)}”</td>` +
        `<td align="right" style="padding:9px 12px;border-top:1px solid ${COLORS.line};font-size:12px;white-space:nowrap;">` +
        `<span style="color:${RED};font-weight:700;">${escapeHtml(k('low.missedYou'))}</span> ` +
        `<span style="color:${COLORS.muted};">${escapeHtml(k('low.missedThem', { competitor: data.competitor }))}</span></td></tr>`,
    )
    .join('');
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${COLORS.line};border-radius:12px;border-collapse:separate;margin:0 0 18px;">` +
    `<tr><td colspan="2" style="padding:9px 12px;font-size:12px;font-weight:700;color:${COLORS.muted};text-transform:uppercase;letter-spacing:.04em;">${escapeHtml(k('low.missedHead'))}</td></tr>` +
    `${rows}</table>`
  );
}

function needBox(k) {
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLORS.goldSoft};border-radius:12px;margin:0 0 18px;">` +
    `<tr><td style="padding:14px 16px;font-size:15px;line-height:1.5;color:${COLORS.ink};"><b>${escapeHtml(k('needLabel'))}</b> ${escapeHtml(k('need'))}</td></tr></table>`
  );
}

/** The three benefits, in order: their keys under lifecycle.day8Offer.benefits. */
export const BENEFITS = Object.freeze(['win', 'fix', 'revenue']);

function benefitsBlock(k) {
  const rows = BENEFITS.map(
    (key) =>
      `<tr><td width="28" valign="top" style="padding:10px 0;"><div style="width:22px;height:22px;border-radius:999px;background:${COLORS.goldSoft};color:${COLORS.gold};font-size:13px;font-weight:700;text-align:center;line-height:22px;">✓</div></td>` +
      `<td style="padding:10px 0 10px 8px;"><div style="font-size:15px;font-weight:700;color:${COLORS.ink};">${escapeHtml(k(`benefits.${key}.title`))}</div>` +
      `<div style="margin-top:2px;font-size:14px;line-height:1.5;color:${COLORS.body};">${escapeHtml(k(`benefits.${key}.body`))}</div></td></tr>`,
  ).join('');
  return (
    `<div style="font-size:12px;font-weight:700;color:${COLORS.muted};text-transform:uppercase;letter-spacing:.04em;margin-bottom:2px;">${escapeHtml(k('benefitsHead'))}</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;">${rows}</table>`
  );
}

function priceCell(price, k, locale) {
  return (
    `<td width="50%" valign="top" style="padding:16px;border:1px solid ${COLORS.line};border-radius:12px;background:#ffffff;">` +
    `<div style="font-size:14px;font-weight:700;color:${COLORS.ink};">${escapeHtml(k(`plans.${price.plan}`))}</div>` +
    `<div style="margin-top:8px;font-size:12px;color:${COLORS.muted};">${escapeHtml(k('firstMonth'))}</div>` +
    `<div><span style="font-size:14px;color:${COLORS.muted};"><s>${escapeHtml(money(price.monthly, locale))}</s></span> ` +
    `<span style="font-size:24px;font-weight:700;color:${COLORS.gold};">${escapeHtml(money(price.firstMonth, locale))}</span></div>` +
    `<div style="margin-top:10px;padding-top:10px;border-top:1px solid ${COLORS.line};font-size:12px;color:${COLORS.muted};">${escapeHtml(k('yearly', { percent: price.yearlyPercentOff }))}</div>` +
    `<div style="font-size:15px;font-weight:700;color:${COLORS.ink};">${escapeHtml(money(price.annualPerMonth, locale))}<span style="font-size:12px;font-weight:400;color:${COLORS.muted};">${escapeHtml(k('perMonth'))}</span></div>` +
    `<div style="font-size:12px;color:${COLORS.muted};">${escapeHtml(k('billed', { amount: money(price.annual, locale) }))}</div></td>`
  );
}

function closeBlock(prices, k, locale) {
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="8" style="border-collapse:separate;margin:0 -8px 20px;"><tr>` +
    prices.map((price) => priceCell(price, k, locale)).join('') +
    `</tr></table>` +
    button(k('button'), billingUrl(), { bottom: 12 }) +
    paragraph(k('offerNote', { percent: FIRST_MONTH_PERCENT_OFF }), {
      size: 13,
      color: COLORS.muted,
      bottom: 0,
    })
  );
}

function usedBody(data, k, locale) {
  const offer = k('used.offer', { percent: FIRST_MONTH_PERCENT_OFF });
  return (
    eyebrow(k('used.eyebrow')) +
    heading(k('used.title')) +
    `<p style="margin:0 0 16px;font-size:15px;line-height:1.55;color:${COLORS.body};">${withBold(k('used.intro', { offer: MARK }), offer)}</p>` +
    recapBlock(data, k, locale)
  );
}

function lowBody(data, k) {
  const platforms = data.platforms.map((platform) => k(`low.platforms.${platform}`));
  const bars =
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 4px;">` +
    barRow(data.competitor, data.theirs, data.answers, COLORS.ink, false) +
    barRow(k('low.you', { brand: data.brand }), data.yours, data.answers, COLORS.gold, true) +
    `</table>`;
  return (
    eyebrow(k('low.eyebrow')) +
    heading(
      k('low.title', {
        competitor: data.competitor,
        theirs: data.theirs,
        brand: data.brand,
        yours: data.yours,
      }),
    ) +
    paragraph(
      k('low.intro', {
        platforms: listOf(platforms, k),
        questions: data.questions,
        answers: data.answers,
      }),
      { bottom: 10 },
    ) +
    bars +
    `<div style="height:12px;font-size:0;">&nbsp;</div>` +
    missedBlock(data, k)
  );
}

/**
 * @param {{ variant: 'used', brand: string, days: number,
 *     recap: { prompts: number, score: number, change: number|null, visits: number|null } | null }
 *   | { variant: 'low', brand: string, days: number, competitor: string, theirs: number,
 *     yours: number, answers: number, questions: number, platforms: string[], missed: string[] }} data
 * @param {string} [locale]
 * @returns {{ subject: string, html: string }}
 */
export function renderDay8Offer(data, locale = DEFAULT_LOCALE) {
  const t = translator(locale);
  const k = (key, values) => t(`lifecycle.day8Offer.${key}`, values);
  const prices = offerPrices();
  const low = data.variant === 'low';
  const body =
    (low ? lowBody(data, k) : usedBody(data, k, locale)) +
    needBox(k) +
    benefitsBlock(k) +
    closeBlock(prices, k, locale);
  const preheader = low
    ? k('low.preheader', {
        questions: data.questions,
        competitor: data.competitor,
        theirs: data.theirs,
        yours: data.yours,
      })
    : k('used.preheader', {
        offer: FIRST_MONTH_PERCENT_OFF,
        yearly: prices[0].yearlyPercentOff,
      });
  return {
    subject: k('subject'),
    html: lifecycleHtml({
      preheader,
      body,
      why: k('why'),
      change: t('notifications.change'),
      unsubscribe: t('lifecycle.unsubscribe'),
    }),
  };
}

/** The day-8 e-mail, as the sweep (index.js) runs each mail. */
export const DAY_8_OFFER = Object.freeze({
  key: 'day8_offer',
  firstDay: 8,
  lastDay: 10,
  audience: 'ended_unpaid',
  /** The version for the workspace; never null, so it goes on its first sending hour. */
  prepare: ({ org, brand, start }) => prepareDay8({ org, brand, start }),
  render: renderDay8Offer,
});
