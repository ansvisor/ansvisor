import { NO_CARD_TRIAL_LIMITS, TRIAL_DAYS, isCloud } from '../../config/plans.js';
import { sendEmail } from '../email.js';
import { uiLanguagesOf } from '../i18n.js';
import { logger } from '../logger.js';
import { effectiveTimeZone, localClock } from '../chat-suggestions/rules.js';
import { brandAudience, choosing } from '../notifications/choices.js';
import { settingsUrl, tagLinks } from '../notifications/email-shell.js';
import { claimSend, markSent } from '../notifications/sends.js';
import { emailsOf } from '../pulse/audience.js';
import { DAY_3_FIRST_LOOK } from './day-3-first-look.js';
import { DAY_5_ASK_CHAT } from './day-5-ask-chat.js';
import { DAY_8_OFFER } from './day-8-offer.js';
import { endedOrgs, orgAdmins, primaryBrand, sendsOf, timeZonesOf, trialingOrgs } from './reads.js';

/**
 * The free trial's e-mails (owner, 2026-12-08), cloud only: a few mails on
 * set days of a workspace's trial, each to its people who haven't turned off
 * Trial tips (Settings › Notifications, kind trial_tips, on by default).
 *
 * A mail (LIFECYCLE_MAILS) is
 *   { key, firstDay, lastDay, audience?, replaces?,
 *     prepare({ org, brand, day, now, start }) → its data, or null while it isn't
 *       ready (`start`: the trial's, trialStartOf),
 *     render(data, locale) → { subject, html } }.
 * `replaces`: keys of mails it took the place of; someone who had one of
 * them doesn't get it (the day-3 mail took day3_competitor's, 2026-12-17).
 * `audience` (AUDIENCES) says which workspaces it is for: 'trialing' (the
 * default), those in their trial; 'ended_unpaid', those whose trial ended
 * without a plan ever being paid for (endedUnpaid), whose mails go to the
 * workspace's admins only, as only they can choose a plan.
 * The hourly sweep (sendLifecycleEmails):
 *   1. reads the workspaces of each audience, and each one's trial day (day
 *      0 the first 24 hours from its start, trialStartOf);
 *   2. takes the first mail whose days hold today and that someone of the
 *      workspace hasn't had yet; prepare() null skips the workspace this
 *      hour, so a mail waits for its data until its lastDay, then gives up;
 *   3. sends it, once per person and workspace (notification_sends, subject
 *      "<key>:<org id>"), to everyone who can see the workspace's first brand
 *      (of an ended trial, its admins among them) and has Trial tips on, in
 *      their language, between SEND_FROM and SEND_UNTIL in their own time
 *      zone (Settings › Account, else UTC);
 *   4. never sends a workspace two different mails within ONE_A_DAY_MS.
 * A later mail joins by adding itself to LIFECYCLE_MAILS in day order.
 */

export const TRIAL_TIPS_KIND = 'trial_tips';

/** The mails, in day order. */
export const LIFECYCLE_MAILS = Object.freeze([DAY_3_FIRST_LOOK, DAY_5_ASK_CHAT, DAY_8_OFFER]);

/** Which workspaces a mail is for (its `audience`). */
export const AUDIENCES = Object.freeze({ trialing: 'trialing', endedUnpaid: 'ended_unpaid' });

/** A mail's audience: 'trialing' unless it says otherwise. */
export const audienceOf = (mail) => mail.audience ?? AUDIENCES.trialing;

/**
 * The statuses of a subscription that ended (Stripe's; the webhook writes
 * canceled when one is deleted, as a trial without a card is at its end, or
 * a card trial canceled in it). A payment still being retried (past_due,
 * unpaid) is not ended: Billing asks for a new card then, not a plan.
 */
export const ENDED_STATUSES = Object.freeze(['canceled', 'incomplete_expired']);

/**
 * How long after the workspace was made a trial with a card may have
 * started for its end to be told from a paid month's: see endedUnpaid.
 */
export const CARD_TRIAL_START_SLACK_DAYS = 14;

/** The local hours a mail goes out in: the hourly sweep at :05 sends from 10:05. */
export const SEND_FROM = 10;
export const SEND_UNTIL = 17;

/** Two different trial mails to a workspace are at least this far apart. */
export const ONE_A_DAY_MS = 20 * 60 * 60 * 1000;

const DAY_MS = 24 * 60 * 60 * 1000;

const emailReady = () => !!process.env.RESEND_API_KEY && !!process.env.RESEND_FROM_EMAIL;

/**
 * When the workspace's trial started: a trial without a card says so
 * (no_card_trial_started_at, 00582, kept when a card is added to it); any
 * other, TRIAL_DAYS before its trial ends (subscription_ends_at). Null when
 * neither is known.
 * @returns {Date|null}
 */
export function trialStartOf(org) {
  const noCard = Date.parse(org?.no_card_trial_started_at ?? '');
  if (Number.isFinite(noCard)) return new Date(noCard);
  const ends = Date.parse(org?.subscription_ends_at ?? '');
  if (Number.isFinite(ends)) return new Date(ends - TRIAL_DAYS * DAY_MS);
  return null;
}

/**
 * Whether the workspace's free trial ended without a plan ever being paid
 * for. The workspace keeps no record of a payment, so it is read from the
 * dates the billing webhook leaves (`subscription_ends_at`, the end of the
 * subscription's last period: while it trials, the trial's end; once paid,
 * the paid month's or year's, a month or more later):
 *   - its subscription ended (ENDED_STATUSES): trialing, active and a
 *     payment being retried never count;
 *   - its last period ended by the trial's end (trialStartOf + TRIAL_DAYS,
 *     a day's leeway, and the days an extension added, extraTrialDays): a
 *     trial without a card starts on its own date
 *     (no_card_trial_started_at), so a paid month, which ends 28 days or more
 *     after it, shows;
 *   - a trial with a card is dated by that same period end, so a paid month
 *     would pass for a trial that started 3 weeks or more after its real
 *     one: its start must be within CARD_TRIAL_START_SLACK_DAYS of the
 *     workspace's creation (created_at). A first subscription always starts
 *     with a trial, so a paid one can't fit; a trial started later than that
 *     gets no mail.
 */
export function endedUnpaid(org) {
  if (!ENDED_STATUSES.includes(org?.subscription_status)) return false;
  const ends = Date.parse(org?.subscription_ends_at ?? '');
  const start = trialStartOf(org);
  if (!Number.isFinite(ends) || !start) return false;
  if (ends > start.getTime() + (TRIAL_DAYS + extraTrialDays(org) + 1) * DAY_MS) return false;
  if (Number.isFinite(Date.parse(org?.no_card_trial_started_at ?? ''))) return true;
  const created = Date.parse(org?.created_at ?? '');
  return (
    Number.isFinite(created) && start.getTime() - created <= CARD_TRIAL_START_SLACK_DAYS * DAY_MS
  );
}

/**
 * The days a card added to a trial without one ran it longer (00655, the
 * one-time extension): NO_CARD_TRIAL_LIMITS.extension.days once extended,
 * else 0.
 */
export function extraTrialDays(org) {
  return org?.no_card_trial_extended_at ? NO_CARD_TRIAL_LIMITS.extension.days : 0;
}

/**
 * The day an ended trial's mails count by: its trial day, less the days an
 * extension added, so the day-8 offer comes the day after any trial's end.
 */
export function endedDay(org, now = new Date()) {
  const day = trialDay(org, now);
  return day === null ? null : day - extraTrialDays(org);
}

/** The trial's day at `now`: 0 for its first 24 hours. Null without a start. */
export function trialDay(org, now = new Date()) {
  const start = trialStartOf(org);
  if (!start) return null;
  return Math.floor((now.getTime() - start.getTime()) / DAY_MS);
}

/** The once-only key of a mail to a workspace. */
export const subjectOf = (mail, orgId) => `${mail.key}:${orgId}`;

/** Whether `now` is in the person's sending hours. */
export function inSendingHours(now, zone) {
  const { hour } = localClock(now, effectiveTimeZone(zone, null));
  return hour >= SEND_FROM && hour < SEND_UNTIL;
}

/**
 * The mails the workspace is due on `day`, in day order: those whose days
 * hold it that not everyone in `recipients` has had. `sends`: the trial mails
 * claimed for them (notification_sends rows). A mail is not due while
 * another was claimed for the workspace within ONE_A_DAY_MS. The sweep sends the first
 * one whose data is ready, so a mail still waiting doesn't hold up the next.
 * @param {{ orgId: string, day: number, recipients: string[], sends: Array<{ user_id: string, subject: string, created_at: string }>, now?: Date, mails?: readonly object[] }} input
 */
export function dueMails({
  orgId,
  day,
  recipients,
  sends,
  now = new Date(),
  mails = LIFECYCLE_MAILS,
}) {
  if (day === null || recipients.length === 0) return [];
  return mails.filter((candidate) => {
    if (day < candidate.firstDay || day > candidate.lastDay) return false;
    const subject = subjectOf(candidate, orgId);
    const hadOne = new Set([
      subject,
      ...(candidate.replaces ?? []).map((key) => subjectOf({ key }, orgId)),
    ]);
    const had = new Set(sends.filter((row) => hadOne.has(row.subject)).map((row) => row.user_id));
    if (!recipients.some((id) => !had.has(id))) return false;
    // Another trial mail went to the workspace less than ONE_A_DAY_MS ago.
    return !sends.some(
      (row) => row.subject !== subject && now.getTime() - Date.parse(row.created_at) < ONE_A_DAY_MS,
    );
  });
}

/** The first of dueMails (above), or null. */
export const dueMail = (input) => dueMails(input)[0] ?? null;

/**
 * One workspace's turn of the sweep: e-mails sent. `mails`: its audience's;
 * `adminsOnly`: to its admins alone (an ended trial's).
 */
async function sendForOrg(org, now, mails, { adminsOnly = false } = {}) {
  // An ended trial's mails count from its end, an extended one's too.
  const day = adminsOnly ? endedDay(org, now) : trialDay(org, now);
  if (day === null || !mails.some((mail) => day >= mail.firstDay && day <= mail.lastDay)) return 0;
  const brand = await primaryBrand(org.id);
  if (!brand) return 0;
  let recipients = choosing(await brandAudience(org.id, brand.id, TRIAL_TIPS_KIND), 'on');
  if (adminsOnly) {
    const admins = new Set(await orgAdmins(org.id));
    recipients = recipients.filter((id) => admins.has(id));
  }
  const sends = await sendsOf(TRIAL_TIPS_KIND, recipients);
  for (const mail of dueMails({ orgId: org.id, day, recipients, sends, now, mails })) {
    const subject = subjectOf(mail, org.id);
    const hadOne = new Set([
      subject,
      ...(mail.replaces ?? []).map((key) => subjectOf({ key }, org.id)),
    ]);
    const had = new Set(sends.filter((row) => hadOne.has(row.subject)).map((row) => row.user_id));
    const zones = await timeZonesOf(recipients.filter((id) => !had.has(id)));
    const due = [...zones.keys()].filter((id) => inSendingHours(now, zones.get(id)));
    if (due.length === 0) continue;

    const data = await mail.prepare({ org, brand, day, now, start: trialStartOf(org) });
    if (!data) {
      logger.info({ orgId: org.id, mail: mail.key, day }, '[lifecycle] mail not ready yet');
      continue;
    }
    return sendMail({ mail, data, brand, subject, due });
  }
  return 0;
}

/** Sends a mail that is ready to the people it is due to: e-mails sent. */
async function sendMail({ mail, data, brand, subject, due }) {
  const languages = await uiLanguagesOf(due);
  let sent = 0;
  for (const userId of due) {
    const [address] = await emailsOf([userId]);
    if (!address) continue;
    if (!(await claimSend({ kind: TRIAL_TIPS_KIND, userId, brandId: brand.id, subject }))) continue;
    const message = mail.render(data, languages.get(userId));
    const ok = await sendEmail({
      to: [address],
      subject: message.subject,
      html: tagLinks(message.html, mail.key),
      headers: { 'List-Unsubscribe': `<${settingsUrl()}>` },
    });
    if (ok) {
      await markSent({ kind: TRIAL_TIPS_KIND, userId, subject });
      sent += 1;
    }
  }
  return sent;
}

/**
 * Hourly: the trial mails due now (above). Never throws for one workspace: a
 * failure is logged and the next goes on.
 * @returns {Promise<number>} e-mails sent
 */
export async function sendLifecycleEmails(now = new Date(), { mails = LIFECYCLE_MAILS } = {}) {
  if (!isCloud() || !emailReady()) return 0;
  const trialing = mails.filter((mail) => audienceOf(mail) === AUDIENCES.trialing);
  const ended = mails.filter((mail) => audienceOf(mail) === AUDIENCES.endedUnpaid);
  const groups = [{ orgs: await trialingOrgs(), mails: trialing, adminsOnly: false }];
  if (ended.length > 0) {
    // Their trial ended by the last ended mail's last day: its period end is no earlier.
    const lastDay = Math.max(...ended.map((mail) => mail.lastDay));
    const since = new Date(now.getTime() - (lastDay - TRIAL_DAYS + 2) * DAY_MS);
    const orgs = (await endedOrgs(ENDED_STATUSES, since)).filter(endedUnpaid);
    groups.push({ orgs, mails: ended, adminsOnly: true });
  }
  let sent = 0;
  for (const group of groups) {
    if (group.mails.length === 0) continue;
    for (const org of group.orgs) {
      try {
        sent += await sendForOrg(org, now, group.mails, { adminsOnly: group.adminsOnly });
      } catch (err) {
        logger.error({ err, orgId: org.id }, '[lifecycle] trial e-mail failed for a workspace');
      }
    }
  }
  return sent;
}
