import supabaseAdmin from '../../config/supabase.js';
import { logger } from '../logger.js';
import { sendEmail } from '../email.js';
import { formatLocale, formatPercentIn, translator, uiLanguagesOf } from '../i18n.js';
import { readAllRpcRows } from '../rpc-pages.js';
import { emailsOf, teamChoices } from '../pulse/audience.js';
import { computePulseMetrics, dailyScores } from '../pulse/metrics.js';
import { highlightText, numbersIn, warningText } from '../pulse/email.js';
import {
  digestContent,
  digestWords,
  hasAnyTraffic,
  readDigestData,
} from '../traffic-digest/engine.js';
import { digestWeek, platformName } from '../traffic-digest/summary.js';
import { brandAudience, ofActiveWorkspaces } from './choices.js';
import { claimSend, dayKey, markSent, weekKey } from './sends.js';
import { appOrigin, escapeHtml } from './email-shell.js';
import {
  askCard,
  barList,
  bigNumber,
  columns,
  dayBars,
  outlineButton,
  paragraph,
  pill,
  scoreCard,
  sectionLabel,
  shareBar,
  tiles,
  toneRows,
  waitingRows,
  weeklyHtml,
} from './digest-html.js';
import {
  DUE_KIND,
  WEEKLY_KIND,
  actionUrl,
  actionsUrl,
  byBrand,
  dueActions,
  dueParts,
  monthDay,
  weekOf,
  weekOfActions,
  weekParts,
} from './actions-digest.js';
import { KIND as DRAFTS_KIND, draftsParts, waitingByBrand } from './drafts-review.js';

/**
 * A brand's one weekly e-mail (Mondays, UTC): every notification a person set
 * to Weekly for the brand, as sections of one e-mail instead of one e-mail
 * each, for last week (Monday to Sunday):
 *
 *   1. the Pulse (daily_pulse): the visibility score with a bar per day,
 *      mentions, citations, prompts with a mention, its wins and warnings;
 *   2. the AI Traffic digest (traffic_digest): AI visits, by platform, and
 *      the pages and queries it missed. A brand that has never had AI
 *      traffic gets a card asking to connect it instead;
 *   3. what waits for the person: their due or late actions
 *      (due_actions) and the drafts in review (drafts_review);
 *   4. the brand's week in the Action Center (weekly_actions).
 *
 * A section shows only when the person chose Weekly for it and it has
 * something to say; with nothing to say (the connect card alone included),
 * no e-mail. Daily choices keep their own daily e-mails, and the brand's
 * outside recipients keep the Pulse and the AI Traffic digest as their own.
 * Each person gets a brand's week once (notification_sends).
 */

export const KIND = 'weekly_digest';

/** The drafts a weekly e-mail names; the rest are counted. */
export const DRAFTS_LISTED = 3;

/** The wins and things to watch a weekly e-mail lists. */
export const NOTES_LISTED = 4;

const DAY_MS = 24 * 60 * 60 * 1000;

const emailReady = () => !!process.env.RESEND_API_KEY && !!process.env.RESEND_FROM_EMAIL;

const insightsUrl = () => `${appOrigin()}/dashboard/insights`;
const trafficUrl = () => `${appOrigin()}/dashboard/traffic`;
const draftsUrl = () => `${appOrigin()}/dashboard/content/library?tab=in_review`;

/** A weekday's one letter ("M"), in the reader's language. */
const weekdayLetter = (day, locale) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(formatLocale(locale), {
    weekday: 'narrow',
    timeZone: 'UTC',
  });

/** Up, down or same, from a signed change rounded as it is shown. */
const toneOf = (change) => {
  const shown = Math.round((Number(change) || 0) * 10) / 10;
  return shown > 0 ? 'up' : shown < 0 ? 'down' : 'same';
};

function visibilityBlock({ metrics, scores }, t, locale, first) {
  const numbers = numbersIn(locale);
  const { format } = numbers;
  const { kpis } = metrics;
  const trend = kpis.weekTrend;
  const change = format(Math.abs(Math.round(trend * 10) / 10));
  const trendTone = toneOf(trend);
  const trendPill = pill(
    trendTone === 'up'
      ? t('notifications.digest.scoreUp', { change })
      : trendTone === 'down'
        ? t('notifications.digest.scoreDown', { change })
        : t('notifications.digest.scoreSame'),
    trendTone,
  );
  const tile = (label, value, delta) => {
    const tone = toneOf(delta);
    return {
      label,
      value: format(value),
      tone,
      note:
        tone === 'same'
          ? t('notifications.digest.changeSame')
          : t(`notifications.digest.${tone === 'up' ? 'changeUp' : 'changeDown'}`, {
              change: format(Math.abs(delta)),
            }),
    };
  };
  const notes = [
    ...metrics.highlights.map((h) => ({
      tone: 'win',
      tag: t('notifications.digest.win'),
      html: highlightText(h, t, numbers),
    })),
    ...metrics.warnings.map((w) => ({
      tone: 'watch',
      tag: t('notifications.digest.watch'),
      html: warningText(w, t, numbers),
    })),
  ]
    .filter((note) => note.html)
    .slice(0, NOTES_LISTED);
  return `${sectionLabel(t('notifications.digest.visibility'), { first })}
  ${scoreCard(
    bigNumber({
      label: t('notifications.digest.score'),
      value: format(kpis.weekRate),
      unit: t('notifications.digest.outOf'),
      under: trendPill,
    }),
    dayBars(scores.map((s) => ({ label: weekdayLetter(s.day, locale), value: s.rate }))),
  )}
  ${tiles([
    tile(t('pulse.kpi.mentions'), kpis.mentions, kpis.mentionsChange),
    tile(t('pulse.kpi.citations'), kpis.citations, kpis.citationsChange),
    {
      label: t('pulse.kpi.prompts'),
      value: format(kpis.visiblePrompts),
      unit: t('notifications.digest.promptsOf', { total: format(kpis.promptCount) }),
    },
  ])}
  ${toneRows(notes)}
  ${outlineButton({ label: t('pulse.button'), url: insightsUrl() })}`;
}

function trafficBlock({ data, content }, t, locale, first) {
  const { share } = digestWords(data, locale);
  const pct = content.change === null ? null : formatPercentIn(locale, Math.abs(content.change));
  const under =
    content.change === null
      ? `<div style="font-size:12px;color:#6E685E;">${escapeHtml(
          content.prevVisits > 0
            ? t('trafficDigest.prevWeek', { count: content.prevVisits })
            : t('trafficDigest.noneWeekBefore'),
        )}</div>`
      : pill(
          t(`notifications.digest.${content.change > 0 ? 'visitsUp' : 'visitsDown'}`, { pct }),
          content.change > 0 ? 'up' : 'down',
        );
  const left = `${bigNumber({ label: '', value: String(content.visits), under: '' })}
    <div style="font-size:12px;color:#6E685E;margin:2px 0 6px;">${escapeHtml(
      [
        t('notifications.digest.aiVisits'),
        share ? t('trafficDigest.summary.shareOf', { share }) : null,
      ]
        .filter(Boolean)
        .join(' · '),
    )}</div>
    ${under}`;
  const right = content.platforms.length
    ? barList(
        content.platforms.map((p) => ({
          label: platformName(p.platform),
          value: p.visits,
          text: String(p.visits),
        })),
      )
    : '';
  const missed = [
    content.citedNotClicked
      ? t('trafficDigest.summary.cited', { count: content.citedNotClicked })
      : null,
    data.untrackedQueries
      ? t('trafficDigest.summary.untracked', { count: data.untrackedQueries })
      : null,
  ].filter(Boolean);
  return `${sectionLabel(t('notifications.digest.traffic'), { first })}
  ${columns(left, right)}
  ${missed.length ? paragraph(missed.join(' ')) : ''}
  ${outlineButton({ label: t('notifications.digest.trafficButton'), url: trafficUrl() })}`;
}

function connectBlock(visibility, t, first) {
  const mentions = visibility?.metrics.kpis.mentions ?? 0;
  return askCard({
    first,
    label: t('notifications.digest.traffic'),
    title: t('notifications.digest.connectTitle'),
    text:
      mentions > 0
        ? t('notifications.digest.connectNamed', { count: mentions })
        : t('notifications.digest.connectLine'),
    button: { label: t('notifications.digest.connectButton'), url: trafficUrl() },
  });
}

function waitingBlock({ due, drafts, today }, t, locale, first) {
  const rows = [];
  if (due?.length) {
    const parts = dueParts({ actions: due, today }, locale);
    due.forEach((action, i) =>
      rows.push({
        tag: t(`notifications.digest.${action.due_date < today ? 'late' : 'dueToday'}`),
        tone: action.due_date < today ? 'down' : 'same',
        text: parts.items[i],
        link: { label: t('notifications.digest.openAction'), url: actionUrl(action.id) },
      }),
    );
  }
  if (drafts?.length) {
    const parts = draftsParts({ drafts, listed: DRAFTS_LISTED }, locale);
    rows.push({
      tag: String(drafts.length),
      tone: 'same',
      text: t('notifications.drafts.title', { count: drafts.length }),
      sub: parts.items.join(' · '),
      link: { label: t('notifications.digest.reviewDrafts'), url: draftsUrl() },
    });
  }
  return `${sectionLabel(t('notifications.digest.waiting'), { first })}${waitingRows(rows)}`;
}

function weekBlock(week, t, locale, first) {
  const parts = weekParts(week, locale);
  const big = (n) => `<b style="font-size:20px;">${n}</b>`;
  const left = `<div style="font-size:13.5px;">${big(week.completed)} ${escapeHtml(t('notifications.digest.done'))} &nbsp;·&nbsp; ${big(week.open)} ${escapeHtml(t('notifications.digest.open'))}</div>
    ${shareBar(week.completed, week.completed + week.open)}`;
  const right = parts.items.length
    ? `<div style="font-size:12px;color:#6E685E;">${escapeHtml(t('notifications.weekly.next'))}</div>
       <div style="font-size:13px;color:#464442;line-height:1.7;">${parts.items.map(escapeHtml).join('<br>')}</div>`
    : '';
  return `${sectionLabel(t('notifications.digest.week'), { first })}
  ${columns(left, right, '50%')}
  ${outlineButton({ label: t('notifications.weekly.button'), url: actionsUrl() })}`;
}

/**
 * @param {{ brand: string, today: string, range: { firstDay: string, lastDay: string }, visibility?: object | null, traffic?: object | null, due?: object[] | null, drafts?: object[] | null, week?: { completed: number, open: number, next: object[] } | null }} what
 *   the sections this person gets; a missing one is left out. `traffic` is
 *   `{ data, content }`, or `{ connect: true }` for a brand without AI traffic
 * @param {string} locale
 */
export function renderWeeklyDigest(
  {
    brand,
    today,
    range,
    visibility = null,
    traffic = null,
    due = null,
    drafts = null,
    week = null,
  },
  locale,
) {
  const t = translator(locale);
  const { format } = numbersIn(locale);
  const blocks = [];
  const lead = [];
  const facts = [];
  if (visibility) {
    const { weekRate, weekTrend } = visibility.metrics.kpis;
    const score = format(weekRate);
    const change = format(Math.abs(Math.round(weekTrend * 10) / 10));
    const tone = toneOf(weekTrend);
    lead.push(
      t(
        `notifications.digest.${tone === 'up' ? 'leadScoreUp' : tone === 'down' ? 'leadScoreDown' : 'leadScoreSame'}`,
        { score, change },
      ),
    );
    facts.push(t('notifications.digest.factScore', { score }));
    blocks.push(visibilityBlock(visibility, t, locale, blocks.length === 0));
  }
  if (traffic?.content) {
    const { visits, change } = traffic.content;
    const pct = change === null ? null : formatPercentIn(locale, Math.abs(change));
    lead.push(
      t(
        `notifications.digest.${change === null ? 'leadTraffic' : change > 0 ? 'leadTrafficUp' : 'leadTrafficDown'}`,
        { count: visits, pct },
      ),
    );
    facts.push(t('notifications.digest.factVisits', { count: visits }));
    blocks.push(trafficBlock(traffic, t, locale, blocks.length === 0));
  } else if (traffic?.connect) {
    blocks.push(connectBlock(visibility, t, blocks.length === 0));
  }
  if (due?.length) {
    lead.push(t('notifications.digest.leadDue', { count: due.length }));
  }
  if (drafts?.length) {
    lead.push(t('notifications.digest.leadDrafts', { count: drafts.length }));
  }
  if (due?.length || drafts?.length) {
    blocks.push(waitingBlock({ due, drafts, today }, t, locale, blocks.length === 0));
  }
  if (week) {
    if (lead.length === 0) lead.push(t('notifications.digest.leadWeek', { count: week.completed }));
    blocks.push(weekBlock(week, t, locale, blocks.length === 0));
  }
  return {
    subject: facts.length
      ? t('notifications.digest.subjectWith', { brand, facts: facts.join(', ') })
      : t('notifications.digest.subject', { brand }),
    html: weeklyHtml({
      product: t('notifications.digest.product'),
      eyebrow: t('notifications.digest.eyebrow', {
        from: monthDay(range.firstDay, locale),
        to: monthDay(range.lastDay, locale),
      }),
      title: t('notifications.digest.title', { brand }),
      lead: lead.join(' '),
      body: blocks.join('\n'),
      why: t('notifications.digest.why', { brand }),
      change: t('notifications.change'),
    }),
  };
}

/** Every brand anyone may be mailed about: active, and not a demo (00380). */
async function activeBrands() {
  const { data, error } = await readAllRpcRows('brands', (from, to) =>
    supabaseAdmin
      .from('brands')
      .select('id, name, organization_id')
      .eq('is_active', true)
      .eq('is_demo', false)
      .order('id', { ascending: true })
      .range(from, to),
  );
  if (error) throw new Error(`brands: ${error.message}`);
  return data ?? [];
}

/** Each active brand, with its due actions, drafts and actions for the week. */
function brandsOf({ brands, due, drafts, week }) {
  const groups = new Map();
  const groupOf = (group) => {
    const known = groups.get(group.brandId) ?? {
      brandId: group.brandId,
      brand: group.brand,
      organizationId: group.organizationId,
      due: [],
      drafts: [],
      week: [],
    };
    groups.set(group.brandId, known);
    return known;
  };
  for (const b of brands)
    groupOf({ brandId: b.id, brand: b.name, organizationId: b.organization_id });
  for (const group of byBrand(due)) groupOf(group).due = group.rows;
  for (const group of drafts) groupOf(group).drafts = group.drafts;
  for (const group of byBrand(week)) groupOf(group).week = group.rows;
  return [...groups.values()];
}

/** The brand's Pulse for the week: null with no answers in it. */
async function readVisibility(brandId, weekEnd) {
  const metrics = await computePulseMetrics(brandId, { windowDays: 7, now: weekEnd });
  if (!metrics.kpis.totalResults) return null;
  return { metrics, scores: await dailyScores(brandId, { now: weekEnd }) };
}

/** The brand's AI traffic for the week; a connect card when it never had any; null for a quiet week. */
async function readTraffic(brandId, week) {
  const data = await readDigestData(brandId, week);
  const content = digestContent(data, week);
  if (content.visits > 0 || content.prevVisits > 0) return { data, content };
  return (await hasAnyTraffic(brandId)) ? null : { connect: true };
}

/** A section's read, or null when it fails: the rest of the e-mail still goes. */
async function orNull(read, what, brandId) {
  try {
    return await read();
  } catch (err) {
    logger.warn({ err, brandId }, `[notifications] weekly e-mail: ${what} left out`);
    return null;
  }
}

/**
 * Mondays (UTC): each brand's week, one e-mail per person.
 * @returns {Promise<number>} e-mails sent
 */
export async function sendWeeklyDigests(now = new Date()) {
  if (!emailReady() || new Date(now).getUTCDay() !== 1) return 0;
  const today = dayKey(now);
  const since = new Date(new Date(now) - 7 * DAY_MS).toISOString();
  const range = digestWeek(new Date(now));
  // Last Sunday's last second: the Pulse reads Monday to Sunday, as the AI Traffic week.
  const weekEnd = new Date(Date.parse(range.end) - 1000);
  const key = `weekly:${weekKey(now)}`;
  const groups = brandsOf({
    brands: await activeBrands(),
    due: await dueActions(today),
    drafts: await waitingByBrand(),
    week: await weekOfActions(since),
  });
  let sent = 0;
  for (const group of await ofActiveWorkspaces(groups)) {
    try {
      const { data: settings } = await supabaseAdmin
        .from('pulse_settings')
        .select('frequency, recipients, traffic_digest')
        .eq('brand_id', group.brandId)
        .maybeSingle();
      const [dueChoices, draftChoices, weekChoices, team] = await Promise.all([
        brandAudience(group.organizationId, group.brandId, DUE_KIND),
        brandAudience(group.organizationId, group.brandId, DRAFTS_KIND),
        brandAudience(group.organizationId, group.brandId, WEEKLY_KIND),
        teamChoices(group.organizationId, group.brandId, settings),
      ]);
      const wants = (pick) => [...team.values()].some((choice) => pick(choice) === 'weekly');
      const visibility = wants((c) => c.pulse)
        ? await orNull(() => readVisibility(group.brandId, weekEnd), 'visibility', group.brandId)
        : null;
      const traffic = wants((c) => c.traffic)
        ? await orNull(() => readTraffic(group.brandId, range), 'AI traffic', group.brandId)
        : null;
      const week = group.week.length ? weekOf(group.week, since) : null;
      const sectionsOf = (id) => ({
        visibility: team.get(id)?.pulse === 'weekly' ? visibility : null,
        traffic: team.get(id)?.traffic === 'weekly' ? traffic : null,
        due:
          dueChoices.get(id) === 'weekly'
            ? group.due.filter((action) => action.assignee_id === id)
            : null,
        drafts: draftChoices.get(id) === 'weekly' ? group.drafts : null,
        week: weekChoices.get(id) === 'weekly' ? week : null,
      });
      // Brand access is the same for every kind: anyone in one map may see the brand.
      // The connect card alone is nothing to say.
      const ids = [...weekChoices.keys()].filter((id) => {
        const s = sectionsOf(id);
        return !!(
          s.visibility ||
          s.traffic?.content ||
          s.due?.length ||
          s.drafts?.length ||
          s.week
        );
      });
      const languages = await uiLanguagesOf(ids);
      for (const id of ids) {
        const [address] = await emailsOf([id]);
        if (!address) continue;
        const subject = `${key}:${group.brandId}`;
        if (!(await claimSend({ kind: KIND, userId: id, brandId: group.brandId, subject })))
          continue;
        const mail = renderWeeklyDigest(
          { brand: group.brand, today, range, ...sectionsOf(id) },
          languages.get(id),
        );
        if (await sendEmail({ to: [address], subject: mail.subject, html: mail.html })) {
          await markSent({ kind: KIND, userId: id, subject });
          sent += 1;
        }
      }
    } catch (err) {
      logger.error(
        { err, brandId: group.brandId },
        '[notifications] weekly e-mail failed for a brand',
      );
    }
  }
  return sent;
}
