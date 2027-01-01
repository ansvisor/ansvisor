import supabaseAdmin from '../../config/supabase.js';
import { logger } from '../logger.js';
import { sendEmail } from '../email.js';
import { formatPercentIn, translator, uiLanguagesOf } from '../i18n.js';
import { readAllRpcRows } from '../rpc-pages.js';
import { emailsOf, teamChoices } from '../pulse/audience.js';
import { computePulseMetrics } from '../pulse/metrics.js';
import { numbersIn } from '../pulse/email.js';
import { readLostWeek } from '../pulse/lost.js';
import { weekRivals } from '../pulse/rivals.js';
import { recoverActionId } from '../pulse/rivals-read.js';
import { digestContent, readDigestData } from '../traffic-digest/engine.js';
import { digestWeek } from '../traffic-digest/summary.js';
import { brandAudience, ofPayingWorkspaces } from './choices.js';
import { claimSend, dayKey, markSent, weekKey } from './sends.js';
import { appOrigin, tagLinks } from './email-shell.js';
import { brandBlock, noteLine, summaryHtml } from './summary-html.js';
import {
  DUE_KIND,
  WEEKLY_KIND,
  actionUrl,
  actionsUrl,
  byBrand,
  dueActions,
  monthDay,
  weekOf,
  weekOfActions,
  weekParts,
} from './actions-digest.js';
import { KIND as DRAFTS_KIND, waitingByBrand } from './drafts-review.js';
import { readGoal } from '../visibility-goal.js';
import { readProvenWeek } from './proven-week.js';
import { CREATORS_PATH, KIND as CREATORS_KIND, readCreatorsWeek } from './creators-week.js';
import { SETUP_PATH, markSetupSent, setupLineFor } from './conversion-setup.js';
import { LEDGER_PATH, readRevenueWeek, revenueLine } from './ai-revenue-week.js';
import { changeLines } from './change-alerts-email.js';
import { readChanges } from './change-alerts-summary.js';

/**
 * The Monday summary (Mondays, UTC): one e-mail per person, with all their
 * brands, instead of one e-mail per brand. Each brand the person may see gets
 * a block with what they set to Weekly for it, about last week (Monday to
 * Sunday):
 *
 *   * the brand's week in the Action Center (weekly_actions): done and open,
 *     with the change the impact ledger first proved that week (proven-week.js);
 *   * their due or late actions (due_actions);
 *   * the drafts in review (drafts_review);
 *   * the people and communities the brand follows whose new piece AI cited
 *     (creators_week; creators-week.js);
 *   * AI visits (traffic_digest) and the visibility score (daily_pulse), the
 *     Pulse's and the AI Traffic digest's Weekly choices, as before;
 *   * beside AI visits, for those who get them, what AI visitors brought that
 *     week from the Revenue ledger: orders and their revenue against the
 *     week before, forms and HubSpot deals, each on its own
 *     (ai-revenue-week.js), after the week's proven change when there is one;
 *   * beside the visibility score, the week's sharp changes of the brand and
 *     its competitors (change alerts, 00691; change-alerts-summary.js), the
 *     biggest three each on a line. They join a block and make none on
 *     their own;
 *   * beside the visibility score, the brand's goal with a date and how its
 *     pace so far compares (lib/visibility-goal.js), once it can be judged;
 *   * for its admins and managers, while AI visits come in and nothing
 *     measures customers from them, a line to set that up, at most twice per
 *     brand (conversion-setup.js). It joins a block that has news, and makes
 *     none on its own, and never goes beside the revenue line.
 *
 * A part shows only when the person chose Weekly for it and it has something
 * to say; a brand with nothing to say is left out, and with no brand left, no
 * e-mail. Daily choices keep their own daily e-mails, and a brand's outside
 * recipients keep the Pulse and the AI Traffic digest as their own. Each
 * person gets one summary a week (notification_sends, kind weekly_summary,
 * subject the ISO week).
 */

export const KIND = 'weekly_summary';

/** The per-brand weekly e-mail this summary replaced: who got one this week gets no summary. */
const OLD_KIND = 'weekly_digest';

/** The brands a summary shows; the rest are counted, so Gmail doesn't clip it. */
export const BRANDS_LISTED = 10;

const DAY_MS = 24 * 60 * 60 * 1000;

const MISSING_TABLE = new Set(['42P01', 'PGRST205']);

const emailReady = () => !!process.env.RESEND_API_KEY && !!process.env.RESEND_FROM_EMAIL;

const homeUrl = () => `${appOrigin()}/dashboard`;
const visibilityUrl = () => `${appOrigin()}/dashboard/insights`;
const lostUrl = () => `${appOrigin()}/dashboard/insights/lost`;
const competitorUrl = (id) =>
  `${appOrigin()}/dashboard/competitors?competitor=${encodeURIComponent(id)}`;
const draftsUrl = () => `${appOrigin()}/dashboard/content/library?tab=in_review`;
const impactUrl = () => `${appOrigin()}/dashboard/reports/impact`;
const setupUrl = () => `${appOrigin()}${SETUP_PATH}`;
const creatorsUrl = () => `${appOrigin()}${CREATORS_PATH}`;
const ledgerUrl = () => `${appOrigin()}${LEDGER_PATH}`;

/** "2026-W48": the ISO week of `at` (UTC), a summary's key. */
export function isoWeek(at = new Date()) {
  const day = new Date(at);
  day.setUTCHours(0, 0, 0, 0);
  // The ISO year and week are those of the week's Thursday.
  day.setUTCDate(day.getUTCDate() + 3 - ((day.getUTCDay() + 6) % 7));
  const year = day.getUTCFullYear();
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const week = 1 + Math.round(((day - jan4) / DAY_MS - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/** Up, down or same, from a signed change rounded as it is shown. */
const toneOf = (change) => {
  const shown = Math.round((Number(change) || 0) * 10) / 10;
  return shown > 0 ? 'up' : shown < 0 ? 'down' : 'same';
};

/** Whether a brand's sections for a person have anything to say. */
export const hasNews = (s) =>
  !!(
    s.visibility ||
    s.traffic ||
    s.revenue ||
    s.due?.length ||
    s.drafts?.length ||
    s.week ||
    s.proven ||
    s.creators?.length
  );

/** The conversion set-up line shows: never beside the revenue line, which says a source is measuring. */
const showsSetup = (s) => !!s.setup && !s.revenue;

/** What waits for the person in a brand: their due actions and the drafts. */
const waitingOf = (s) => (s.due?.length ?? 0) + (s.drafts?.length ?? 0);

/** A brand's block, from the sections the person gets. */
function blockOf(entry, t, locale) {
  const { format } = numbersIn(locale);
  const tiles = [];
  if (entry.visibility) {
    const { weekRate, weekTrend } = entry.visibility.kpis;
    const tone = toneOf(weekTrend);
    tiles.push({
      label: t('notifications.summary.visibility'),
      value: format(weekRate),
      tone,
      note:
        tone === 'same'
          ? t('notifications.summary.same')
          : // Where the score came from, never a bare difference (#3815).
            t(`notifications.summary.${tone === 'up' ? 'pointsUp' : 'pointsDown'}`, {
              before: format(Math.round((weekRate - weekTrend) * 10) / 10),
            }),
    });
  }
  if (entry.traffic) {
    const { visits, prevVisits, change } = entry.traffic;
    tiles.push({
      label: t('notifications.summary.aiVisits'),
      value: format(visits),
      tone: change === null ? 'same' : change > 0 ? 'up' : 'down',
      note:
        change === null
          ? t('notifications.summary.weekBefore', { count: prevVisits })
          : t(`notifications.summary.${change > 0 ? 'pctUp' : 'pctDown'}`, {
              pct: formatPercentIn(locale, Math.abs(change)),
            }),
    });
  }
  if (entry.due?.length) {
    tiles.push({
      label: t('notifications.summary.actions'),
      value: format(entry.due.length),
      note: t('notifications.summary.dueOrLate'),
    });
  }
  if (entry.drafts?.length) {
    tiles.push({
      label: t('notifications.summary.drafts'),
      value: format(entry.drafts.length),
      note: t('notifications.summary.toReview'),
    });
  }

  const todo = [];
  if (entry.due?.length) todo.push(t('notifications.summary.nextDue', { count: entry.due.length }));
  if (entry.drafts?.length) {
    todo.push(t('notifications.summary.nextDrafts', { count: entry.drafts.length }));
  }
  const next = todo.length
    ? {
        text: t('notifications.summary.next', { items: todo.join(' · ') }),
        link: {
          label: t('notifications.summary.open'),
          url: entry.due?.length
            ? entry.due.length === 1
              ? actionUrl(entry.due[0].id)
              : actionsUrl()
            : draftsUrl(),
        },
      }
    : null;

  const lines = [];
  // Who passed the brand and whom it passed, week over week (pulse/rivals.js).
  const rivals = rivalsLine(entry.visibility?.rivals, t, format);
  if (rivals) lines.push(rivals);
  // The brand's goal with a date (#4235), with the visibility it belongs to.
  const goal = entry.visibility ? goalLine(entry.goal, t, format, locale) : null;
  if (goal) lines.push(goal);
  // The week's lost spots, with the visibility it belongs to (pulse/lost.js).
  const lost = entry.visibility?.lost;
  if (lost?.losses) {
    lines.push({
      text: [
        t('notifications.summary.lost', { losses: lost.losses, prompts: lost.prompts }),
        lost.rival ? t('notifications.summary.lostRival', { rival: lost.rival.name }) : null,
      ]
        .filter(Boolean)
        .join(' '),
      link: { label: t('notifications.summary.lostOpen'), url: lostUrl() },
    });
  }
  // The week's sharp changes (change alerts, 00691), beside the visibility they belong to.
  if (entry.visibility && entry.changes) {
    const changes = changeLines(entry.changes, locale);
    if (changes.length) lines.push(t('notifications.changeAlerts.summaryWeek'), ...changes);
  }
  // The change the impact ledger first proved last week (Proof Engine PR 5).
  if (entry.proven) {
    const { signedIn } = numbersIn(locale);
    const p = entry.proven;
    lines.push({
      text: [
        t(
          `notifications.summary.${p.metric === 'citations' ? 'provenCitations' : 'provenVisibility'}`,
          {
            title: p.title,
            effect: format(Math.round(p.effect * 10) / 10),
          },
        ),
        p.low !== null && p.high !== null
          ? t('notifications.summary.provenInterval', {
              low: signedIn(p.low),
              high: signedIn(p.high),
            })
          : null,
        p.count > 1 ? t('notifications.summary.provenMore', { count: p.count - 1 }) : null,
      ]
        .filter(Boolean)
        .join(' '),
      link: {
        label: t('notifications.summary.provenOpen'),
        url: p.actionId ? actionUrl(p.actionId) : impactUrl(),
      },
    });
  }
  // What AI visitors brought, from the Revenue ledger (AI Revenue Ledger PR 5), after the proof.
  if (entry.revenue) {
    lines.push({
      text: revenueLine(entry.revenue, t, locale),
      link: { label: t('notifications.summary.revenueOpen'), url: ledgerUrl() },
    });
  }
  // Conversion setup, part 5: what the week's AI visits led to isn't measured yet.
  if (showsSetup(entry)) {
    lines.push({
      text: t('notifications.summary.setup', { count: entry.setup.visits }),
      link: { label: t('notifications.summary.setupOpen'), url: setupUrl() },
    });
  }
  // Those the brand follows whose new piece AI cited (Influencers, 00838).
  if (entry.creators?.length) {
    const [first] = entry.creators;
    lines.push({
      text:
        entry.creators.length === 1 && first.title
          ? t('notifications.summary.creatorsTitle', { name: first.name, title: first.title })
          : t('notifications.summary.creators', { names: peopleOf(entry.creators, locale) }),
      link: { label: t('notifications.summary.creatorsOpen'), url: creatorsUrl() },
    });
  }
  if (entry.week) {
    const { completed, open } = entry.week;
    const items = weekParts(entry.week, locale).items;
    lines.push(
      [
        t('notifications.summary.week', { completed, open }),
        // "Nothing waiting" only where the person would have been told what waits.
        !next && entry.watchesWaiting ? t('notifications.summary.nothingWaiting') : null,
        items.length ? t('notifications.summary.upNext', { items: items.join(', ') }) : null,
      ]
        .filter(Boolean)
        .join(' '),
    );
  }
  return brandBlock({ brand: entry.brand, tiles, next, lines });
}

/** The followed by name: "Ana, Bo and Cem +2". */
const PEOPLE_NAMED = 3;
function peopleOf(creators, locale) {
  const names = creators.slice(0, PEOPLE_NAMED).map((c) => c.name);
  const more = creators.length - names.length;
  const list = new Intl.ListFormat(locale || undefined, { type: 'conjunction' }).format(names);
  return more > 0 ? `${list} +${more}` : list;
}

/** The figures a goal's line is worth: too early or too few answers says nothing yet. */
const GOAL_TOLD = new Set(['on_track', 'behind', 'reached', 'ended']);

/** The goal's line: by when, from where, where now, and how the pace so far compares. */
export function goalLine(goal, t, format, locale) {
  if (!goal || goal.now === null || !GOAL_TOLD.has(goal.status)) return null;
  const figure = (value) =>
    goal.metric === 'leaderboard_rank'
      ? t('notifications.summary.goal.rank', { rank: format(value) })
      : goal.metric === 'share_of_voice'
        ? t('notifications.summary.goal.percent', { value: format(value) })
        : format(value);
  return {
    text: t('notifications.summary.goal.line', {
      goal: t(`notifications.summary.goal.label.${goal.metric}`, { target: figure(goal.target) }),
      date: monthDay(goal.endsOn, locale),
      now: figure(goal.now),
      start: figure(goal.start),
      status: t(`notifications.summary.goal.status.${goal.status}`),
    }),
    link: { label: t('notifications.summary.goal.open'), url: visibilityUrl() },
  };
}

/** "Acme and Cedar", "Acme, Cedar and 2 more": the rivals of one side, by name. */
function namesOf(rivals, t) {
  if (rivals.length === 1) return rivals[0].name;
  if (rivals.length === 2) {
    return t('notifications.summary.rivalsTwo', { first: rivals[0].name, second: rivals[1].name });
  }
  return t('notifications.summary.rivalsMore', {
    first: rivals[0].name,
    second: rivals[1].name,
    more: rivals.length - 2,
  });
}

/**
 * The Rivals line: who passed the brand last week, then whom it passed, with
 * the widest gap's figures; Recover opens the action to win it back (else the
 * competitor), See the competitor it passed. Null when neither happened.
 */
export function rivalsLine(rivals, t, format) {
  if (!rivals || (!rivals.passedYou.length && !rivals.youPassed.length)) return null;
  const parts = [t('notifications.summary.rivals')];
  const [lost] = rivals.passedYou;
  if (lost) {
    const figures = { name: lost.name, theirs: format(lost.theirs), yours: format(lost.yours) };
    parts.push(
      rivals.passedYou.length === 1
        ? t('notifications.summary.rivalsPassedOne', figures)
        : t('notifications.summary.rivalsPassedMany', {
            ...figures,
            names: namesOf(rivals.passedYou, t),
          }),
    );
  }
  const [won] = rivals.youPassed;
  if (won) {
    const figures = { name: won.name, theirs: format(won.theirs), yours: format(won.yours) };
    parts.push(
      rivals.youPassed.length === 1
        ? t('notifications.summary.rivalsYouPassedOne', figures)
        : t('notifications.summary.rivalsYouPassedMany', {
            ...figures,
            names: namesOf(rivals.youPassed, t),
          }),
    );
  }
  return {
    text: parts.join(' '),
    link: lost
      ? {
          label: t('notifications.summary.rivalsRecover'),
          url: rivals.recoverActionId ? actionUrl(rivals.recoverActionId) : competitorUrl(lost.id),
        }
      : { label: t('notifications.summary.rivalsSee'), url: competitorUrl(won.id) },
  };
}

/** The title: the week's best news, else what waits, else the week. */
function titleOf(entries, waiting, t, locale) {
  const { format } = numbersIn(locale);
  const traffic = entries
    .filter((e) => e.traffic?.change > 0)
    .sort((a, b) => b.traffic.change - a.traffic.change)[0];
  if (traffic) {
    return t('notifications.summary.titleTraffic', {
      brand: traffic.brand,
      pct: formatPercentIn(locale, traffic.traffic.change),
    });
  }
  const rose = entries
    .filter((e) => e.visibility && toneOf(e.visibility.kpis.weekTrend) === 'up')
    .sort((a, b) => b.visibility.kpis.weekTrend - a.visibility.kpis.weekTrend)[0];
  if (rose) {
    const { weekRate, weekTrend } = rose.visibility.kpis;
    return t('notifications.summary.titleVisibility', {
      brand: rose.brand,
      now: format(weekRate),
      before: format(Math.round((weekRate - weekTrend) * 10) / 10),
    });
  }
  if (waiting > 0) return t('notifications.summary.titleWaiting', { count: waiting });
  return null;
}

/**
 * @param {{ range: { firstDay: string, lastDay: string }, brands: Array<{ brand: string, brandId?: string, visibility?: object|null, traffic?: { visits: number, prevVisits: number, change: number|null }|null, revenue?: object|null, due?: object[]|null, drafts?: object[]|null, week?: { completed: number, open: number, next: object[] }|null, proven?: object|null, creators?: object[]|null, watchesWaiting?: boolean, setup?: { visits: number }|null }> }} what
 *   each brand with the sections this person gets; a missing one is left out,
 *   and so is a brand with none
 * @param {string} locale
 * @returns {{ subject: string, html: string, setupBrands: string[] } | null}
 *   null with nothing to say; setupBrands are the brands shown with the
 *   conversion set-up line
 */
export function renderWeeklySummary({ range, brands }, locale) {
  const t = translator(locale);
  const { format } = numbersIn(locale);
  const entries = brands
    .filter(hasNews)
    .sort((a, b) => waitingOf(b) - waitingOf(a) || a.brand.localeCompare(b.brand));
  if (entries.length === 0) return null;
  const shown = entries.slice(0, BRANDS_LISTED);
  const waiting = entries.reduce((sum, e) => sum + waitingOf(e), 0);
  const due = entries.reduce((sum, e) => sum + (e.due?.length ?? 0), 0);
  const drafts = entries.reduce((sum, e) => sum + (e.drafts?.length ?? 0), 0);
  const visits = entries.reduce((sum, e) => sum + (e.traffic?.visits ?? 0), 0);
  const done = entries.reduce((sum, e) => sum + (e.week?.completed ?? 0), 0);

  const title = titleOf(entries, waiting, t, locale);
  const facts = [
    entries.some((e) => e.traffic)
      ? t('notifications.summary.factVisits', { count: visits })
      : null,
    due ? t('notifications.summary.factDue', { count: due }) : null,
    drafts ? t('notifications.summary.factDrafts', { count: drafts }) : null,
    entries.some((e) => e.week) ? t('notifications.summary.factDone', { count: done }) : null,
  ].filter(Boolean);

  const body = [
    ...shown.map((entry) => blockOf(entry, t, locale)),
    entries.length > shown.length
      ? noteLine(t('notifications.summary.moreBrands', { count: entries.length - shown.length }))
      : '',
  ].join('');

  return {
    subject:
      waiting > 0
        ? t('notifications.summary.subjectWaiting', { count: waiting })
        : title
          ? t('notifications.summary.subjectWith', { title })
          : t('notifications.summary.subject'),
    html: summaryHtml({
      product: t('notifications.summary.product'),
      preheader: facts.length
        ? t('notifications.summary.preheader', { facts: facts.join(', ') })
        : '',
      eyebrow: t('notifications.summary.eyebrow', {
        from: monthDay(range.firstDay, locale),
        to: monthDay(range.lastDay, locale),
      }),
      title:
        title ??
        (entries.length === 1
          ? t('notifications.summary.titleOne', { brand: entries[0].brand })
          : t('notifications.summary.titleMany')),
      lead:
        entries.length === 1
          ? t('notifications.summary.leadOne', { brand: entries[0].brand })
          : t('notifications.summary.leadMany', { count: format(entries.length) }),
      body,
      button: { label: t('notifications.summary.button'), url: homeUrl() },
      why: t('notifications.summary.why'),
      change: t('notifications.change'),
    }),
    setupBrands: shown.filter((e) => showsSetup(e) && e.brandId).map((e) => e.brandId),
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

/**
 * The brand's Pulse for the week, with the spots it lost that week (Monday to
 * Sunday, `lastDay`): null with no answers in it.
 */
async function readVisibility(brandId, weekEnd, lastDay) {
  const metrics = await computePulseMetrics(brandId, { windowDays: 7, now: weekEnd });
  if (!metrics.kpis.totalResults) return null;
  const rivals = weekRivals(metrics);
  // The action to win back from the widest pass; without it, Recover opens the competitor.
  const recover = rivals.passedYou.length
    ? await orNull(
        () => recoverActionId(brandId, rivals.passedYou[0].id),
        'recover action',
        brandId,
      )
    : null;
  return {
    ...metrics,
    lost: await readLostWeek(brandId, { to: lastDay }),
    rivals: { ...rivals, recoverActionId: recover },
  };
}

/** The brand's AI visits for the week; null for a week with none in it or the one before. */
async function readTraffic(brandId, week) {
  const { visits, prevVisits, change } = digestContent(await readDigestData(brandId, week), week);
  return visits > 0 || prevVisits > 0 ? { visits, prevVisits, change } : null;
}

/** A section's read, or null when it fails: the rest of the e-mail still goes. */
async function orNull(read, what, brandId) {
  try {
    return await read();
  } catch (err) {
    logger.warn({ err, brandId }, `[notifications] weekly summary: ${what} left out`);
    return null;
  }
}

/**
 * Who got the per-brand weekly e-mail this summary replaced this week (sent
 * the same Monday, before this version): they get no summary on top.
 */
async function gotOldWeekly(monday) {
  const { data, error } = await readAllRpcRows('notification_sends', (from, to) =>
    supabaseAdmin
      .from('notification_sends')
      .select('user_id')
      .eq('kind', OLD_KIND)
      .like('subject', `weekly:${monday}:%`)
      .order('user_id', { ascending: true })
      .range(from, to),
  );
  if (error) {
    if (MISSING_TABLE.has(error.code)) return new Set();
    throw new Error(`notification_sends: ${error.message}`);
  }
  return new Set((data ?? []).map((row) => row.user_id));
}

/**
 * Mondays (UTC): last week, one e-mail per person with all their brands.
 * @returns {Promise<number>} e-mails sent
 */
export async function sendWeeklySummaries(now = new Date()) {
  if (!emailReady() || new Date(now).getUTCDay() !== 1) return 0;
  const today = dayKey(now);
  const since = new Date(new Date(now) - 7 * DAY_MS).toISOString();
  const range = digestWeek(new Date(now));
  // Last Sunday's last second: the Pulse reads Monday to Sunday, as the AI Traffic week.
  const weekEnd = new Date(Date.parse(range.end) - 1000);
  const subject = isoWeek(now);
  const groups = brandsOf({
    brands: await activeBrands(),
    due: await dueActions(today),
    drafts: await waitingByBrand(),
    week: await weekOfActions(since),
  });

  // Person id → their brands' sections.
  const people = new Map();
  for (const group of await ofPayingWorkspaces(groups)) {
    try {
      const { data: settings } = await supabaseAdmin
        .from('pulse_settings')
        .select('frequency, recipients, traffic_digest')
        .eq('brand_id', group.brandId)
        .maybeSingle();
      const [dueChoices, draftChoices, weekChoices, creatorChoices, team] = await Promise.all([
        brandAudience(group.organizationId, group.brandId, DUE_KIND),
        brandAudience(group.organizationId, group.brandId, DRAFTS_KIND),
        brandAudience(group.organizationId, group.brandId, WEEKLY_KIND),
        brandAudience(group.organizationId, group.brandId, CREATORS_KIND),
        teamChoices(group.organizationId, group.brandId, settings),
      ]);
      const wants = (pick) => [...team.values()].some((choice) => pick(choice) === 'weekly');
      const visibility = wants((c) => c.pulse)
        ? await orNull(
            () => readVisibility(group.brandId, weekEnd, range.lastDay),
            'visibility',
            group.brandId,
          )
        : null;
      const trafficRead = wants((c) => c.traffic);
      const traffic = trafficRead
        ? await orNull(() => readTraffic(group.brandId, range), 'AI traffic', group.brandId)
        : null;
      const week = group.week.length ? weekOf(group.week, since) : null;
      // The week's sharp changes, read once for the brand, beside its visibility.
      const changes = visibility
        ? await orNull(
            () =>
              readChanges({
                brandId: group.brandId,
                organizationId: group.organizationId,
                from: range.firstDay,
                to: range.lastDay,
              }),
            'sharp changes',
            group.brandId,
          )
        : null;
      // Its goal with a date as of last Sunday, beside its visibility.
      const goal = visibility
        ? await orNull(() => readGoal(group.brandId, range.lastDay), 'goal', group.brandId)
        : null;
      // What AI visitors brought last week (the Revenue ledger), read once for the brand:
      // for those who get AI Traffic, and to keep the set-up line from going beside it.
      let revenueRead = null;
      const revenueOfBrand = () =>
        (revenueRead ??= orNull(
          () =>
            readRevenueWeek({
              brandId: group.brandId,
              organizationId: group.organizationId,
              range,
            }),
          'AI revenue',
          group.brandId,
        ));
      const revenue = trafficRead ? await revenueOfBrand() : null;
      // Read once for the brand, and only when someone gets its week in the Action Center.
      const proven = [...weekChoices.values()].includes('weekly')
        ? await orNull(
            () => readProvenWeek(group.brandId, since, new Date(now).toISOString()),
            'proven changes',
            group.brandId,
          )
        : null;
      // Those it follows, read once and only when someone wants them.
      const creators = [...creatorChoices.values()].includes('weekly')
        ? await orNull(
            () => readCreatorsWeek(group.brandId, range),
            'followed creators',
            group.brandId,
          )
        : null;
      // Brand access is the same for every kind: anyone in one map may see the brand.
      const brandSections = new Map();
      for (const id of weekChoices.keys()) {
        const sections = {
          brand: group.brand,
          brandId: group.brandId,
          visibility: team.get(id)?.pulse === 'weekly' ? visibility : null,
          changes: team.get(id)?.pulse === 'weekly' ? changes : null,
          goal: team.get(id)?.pulse === 'weekly' ? goal : null,
          traffic: team.get(id)?.traffic === 'weekly' ? traffic : null,
          revenue: team.get(id)?.traffic === 'weekly' ? revenue : null,
          due:
            dueChoices.get(id) === 'weekly'
              ? group.due.filter((action) => action.assignee_id === id)
              : null,
          drafts: draftChoices.get(id) === 'weekly' ? group.drafts : null,
          week: weekChoices.get(id) === 'weekly' ? week : null,
          proven: weekChoices.get(id) === 'weekly' ? proven : null,
          creators: creatorChoices.get(id) === 'weekly' ? creators : null,
          watchesWaiting: dueChoices.get(id) === 'weekly' && draftChoices.get(id) === 'weekly',
          setup: null,
        };
        if (hasNews(sections)) brandSections.set(id, sections);
      }
      // The conversion set-up line, read only for a brand with a block to join.
      let setup = brandSections.size
        ? await orNull(
            () =>
              setupLineFor({
                organizationId: group.organizationId,
                brandId: group.brandId,
                readers: [...brandSections.keys()],
                monday: weekKey(now),
                visitsOf: async () =>
                  (trafficRead ? traffic : await readTraffic(group.brandId, range))?.visits ?? 0,
              }),
            'conversion setup',
            group.brandId,
          )
        : null;
      // Never beside the revenue line: a brand whose ledger has last week's figures measures customers.
      if (setup && (await revenueOfBrand())) setup = null;
      for (const [id, sections] of brandSections) {
        if (setup?.managers.has(id)) sections.setup = { visits: setup.visits };
        people.set(id, [...(people.get(id) ?? []), sections]);
      }
    } catch (err) {
      logger.error(
        { err, brandId: group.brandId },
        '[notifications] weekly summary failed for a brand',
      );
    }
  }
  if (people.size === 0) return 0;

  const already = await gotOldWeekly(weekKey(now));
  const ids = [...people.keys()].filter((id) => !already.has(id));
  const languages = await uiLanguagesOf(ids);
  let sent = 0;
  for (const id of ids) {
    try {
      const mail = renderWeeklySummary({ range, brands: people.get(id) }, languages.get(id));
      if (!mail) continue;
      const [address] = await emailsOf([id]);
      if (!address) continue;
      if (!(await claimSend({ kind: KIND, userId: id, subject }))) continue;
      if (
        await sendEmail({
          to: [address],
          subject: mail.subject,
          html: tagLinks(mail.html, 'weekly_summary'),
        })
      ) {
        await markSent({ kind: KIND, userId: id, subject });
        sent += 1;
        for (const brandId of mail.setupBrands) {
          await markSetupSent({ userId: id, brandId, monday: weekKey(now) }).catch((err) =>
            logger.warn(
              { err, brandId },
              '[notifications] could not keep a conversion set-up line',
            ),
          );
        }
      }
    } catch (err) {
      logger.error({ err, userId: id }, '[notifications] weekly summary failed for a person');
    }
  }
  return sent;
}
