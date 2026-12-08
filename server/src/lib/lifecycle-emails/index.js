import { TRIAL_DAYS, isCloud } from '../../config/plans.js';
import { sendEmail } from '../email.js';
import { uiLanguagesOf } from '../i18n.js';
import { logger } from '../logger.js';
import { effectiveTimeZone, localClock } from '../chat-suggestions/rules.js';
import { brandAudience, choosing } from '../notifications/choices.js';
import { settingsUrl } from '../notifications/email-shell.js';
import { claimSend, markSent } from '../notifications/sends.js';
import { emailsOf } from '../pulse/audience.js';
import { DAY_2_IDEAS } from './day-2-ideas.js';
import { DAY_3_COMPETITOR } from './day-3-competitor.js';
import { primaryBrand, sendsOf, timeZonesOf, trialingOrgs } from './reads.js';

/**
 * The free trial's e-mails (owner, 2026-12-08), cloud only: a few mails on
 * set days of a workspace's trial, each to its people who haven't turned off
 * Trial tips (Settings › Notifications, kind trial_tips, on by default).
 *
 * A mail (LIFECYCLE_MAILS) is
 *   { key, firstDay, lastDay,
 *     prepare({ org, brand, day, now }) → its data, or null while it isn't ready,
 *     render(data, locale) → { subject, html } }.
 * The hourly sweep (sendLifecycleEmails):
 *   1. reads the workspaces in their trial, and each one's trial day (day 0
 *      the first 24 hours from its start, trialStartOf);
 *   2. takes the first mail whose days hold today and that someone of the
 *      workspace hasn't had yet; prepare() null skips the workspace this
 *      hour, so a mail waits for its data until its lastDay, then gives up;
 *   3. sends it, once per person and workspace (notification_sends, subject
 *      "<key>:<org id>"), to everyone who can see the workspace's first brand
 *      and has Trial tips on, in their language, between SEND_FROM and
 *      SEND_UNTIL in their own time zone (Settings › Account, else UTC);
 *   4. never sends a workspace two different mails within ONE_A_DAY_MS.
 * A later mail joins by adding itself to LIFECYCLE_MAILS in day order.
 */

export const TRIAL_TIPS_KIND = 'trial_tips';

/** The mails, in day order. */
export const LIFECYCLE_MAILS = Object.freeze([DAY_2_IDEAS, DAY_3_COMPETITOR]);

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
 * The mail the workspace is due on `day`, or null: the first whose days hold
 * it that not everyone in `recipients` has had. `sends`: the trial mails
 * claimed for them (notification_sends rows). None while another mail was
 * claimed for the workspace within ONE_A_DAY_MS.
 * @param {{ orgId: string, day: number, recipients: string[], sends: Array<{ user_id: string, subject: string, created_at: string }>, now?: Date, mails?: readonly object[] }} input
 */
export function dueMail({
  orgId,
  day,
  recipients,
  sends,
  now = new Date(),
  mails = LIFECYCLE_MAILS,
}) {
  if (day === null || recipients.length === 0) return null;
  const mail = mails.find((candidate) => {
    if (day < candidate.firstDay || day > candidate.lastDay) return false;
    const subject = subjectOf(candidate, orgId);
    const had = new Set(sends.filter((row) => row.subject === subject).map((row) => row.user_id));
    return recipients.some((id) => !had.has(id));
  });
  if (!mail) return null;
  const subject = subjectOf(mail, orgId);
  const recent = sends.some(
    (row) => row.subject !== subject && now.getTime() - Date.parse(row.created_at) < ONE_A_DAY_MS,
  );
  return recent ? null : mail;
}

/** One workspace's turn of the sweep: e-mails sent. */
async function sendForOrg(org, now, mails) {
  const day = trialDay(org, now);
  if (day === null || !mails.some((mail) => day >= mail.firstDay && day <= mail.lastDay)) return 0;
  const brand = await primaryBrand(org.id);
  if (!brand) return 0;
  const recipients = choosing(await brandAudience(org.id, brand.id, TRIAL_TIPS_KIND), 'on');
  const sends = await sendsOf(TRIAL_TIPS_KIND, recipients);
  const mail = dueMail({ orgId: org.id, day, recipients, sends, now, mails });
  if (!mail) return 0;

  const subject = subjectOf(mail, org.id);
  const had = new Set(sends.filter((row) => row.subject === subject).map((row) => row.user_id));
  const zones = await timeZonesOf(recipients.filter((id) => !had.has(id)));
  const due = [...zones.keys()].filter((id) => inSendingHours(now, zones.get(id)));
  if (due.length === 0) return 0;

  const data = await mail.prepare({ org, brand, day, now });
  if (!data) {
    logger.info({ orgId: org.id, mail: mail.key, day }, '[lifecycle] mail not ready yet');
    return 0;
  }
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
      html: message.html,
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
  let sent = 0;
  for (const org of await trialingOrgs()) {
    try {
      sent += await sendForOrg(org, now, mails);
    } catch (err) {
      logger.error({ err, orgId: org.id }, '[lifecycle] trial e-mail failed for a workspace');
    }
  }
  return sent;
}
