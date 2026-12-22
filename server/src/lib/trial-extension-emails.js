import supabaseAdmin from '../config/supabase.js';
import {
  NO_CARD_TRIAL_LIMITS,
  PLANS,
  TRIAL_DAYS,
  isCloud,
  noCardTrialScrapers,
} from '../config/plans.js';
import { sendEmail } from './email.js';
import { DEFAULT_LOCALE, translator, uiLanguagesOf } from './i18n.js';
import { logger } from './logger.js';
import { appOrigin, tagLinks } from './notifications/email-shell.js';
import { claimSend, markSent } from './notifications/sends.js';
import { emailsOf } from './pulse/audience.js';
import { orgAdmins, primaryBrand, visibilityAggregates } from './lifecycle-emails/reads.js';
import {
  COLORS,
  button,
  eyebrow,
  heading,
  lifecycleHtml,
  paragraph,
} from './lifecycle-emails/shell.js';

/**
 * The hybrid trial's two billing e-mails (00655; owner, 2026-12-22), to the
 * workspace's admins, who alone can cancel, in their own language:
 *
 *   - `extended`: right after a card extended the trial without a card
 *     (web lib/billing/no-card-extend.ts): the new end, the new limits, the
 *     charge's date and amount, and how to cancel;
 *   - `plan_starts`: 3 days before that charge, when Stripe sends
 *     `customer.subscription.trial_will_end` (web lib/billing/trial-ending.ts,
 *     which sends the extended trial this instead of Resend's trial.ending):
 *     the amount, the card's last 4, one measured result line and how to
 *     cancel.
 *
 * The web app asks for them (routes/internal-trial-email.js) with what
 * Stripe knows (the amount due, the card); the rest is read here by the
 * organization's id. Billing notices: they can't be turned off, and each
 * goes once per person and trial end (notification_sends, kind
 * BILLING_KIND).
 */

export const BILLING_KIND = 'trial_billing';
export const TRIAL_EMAIL_KINDS = Object.freeze(['extended', 'plan_starts']);

const DAY_MS = 24 * 60 * 60 * 1000;
/** The days compared by the result line: the last ones, and the trial's first. */
export const RESULT_DAYS = 7;

export const billingUrl = () => `${appOrigin()}/dashboard/settings/billing`;
export const dashboardUrl = () => `${appOrigin()}/dashboard`;

/** "January 5", in the person's language, in UTC (Stripe's dates are UTC). */
export function dateIn(iso, locale = DEFAULT_LOCALE) {
  try {
    return new Date(iso).toLocaleDateString(locale, {
      month: 'long',
      day: 'numeric',
      timeZone: 'UTC',
    });
  } catch {
    return new Date(iso).toLocaleDateString(DEFAULT_LOCALE, {
      month: 'long',
      day: 'numeric',
      timeZone: 'UTC',
    });
  }
}

/** The once-only key of an e-mail: its kind, the workspace and the trial's end day. */
export const subjectOf = (kind, orgId, endsAt) =>
  `${kind}:${orgId}:${String(endsAt ?? '').slice(0, 10)}`;

/**
 * The result line's numbers, measured only: answers naming the brand in the
 * last RESULT_DAYS days, and how many more than in the trial's first
 * RESULT_DAYS days (null when not more). Null with no answer naming it.
 * @param {{ last: object, first: object }} aggs visibilityAggregates' answers
 */
export function resultOf({ last, first }) {
  const now = Number(last?.mention_answers ?? 0);
  if (!(now > 0)) return null;
  const then = Number(first?.mention_answers ?? 0);
  return { mentions: now, more: now > then ? now - then : null };
}

/** The days of the result line: the last RESULT_DAYS to `now`, the trial's first RESULT_DAYS. */
export function resultSpans(start, now) {
  const day = (ms) => new Date(ms).toISOString().slice(0, 10);
  const end = now.getTime();
  return {
    last: { from: day(end - (RESULT_DAYS - 1) * DAY_MS), to: day(end) },
    first: { from: day(start.getTime()), to: day(start.getTime() + (RESULT_DAYS - 1) * DAY_MS) },
  };
}

/** The charge's sentence, with what's known of the amount and the card. */
function chargeLine(k, { plan, amount, last4 }) {
  if (amount && last4) return k('chargeCard', { plan, amount, last4 });
  if (amount) return k('chargeAmount', { plan, amount });
  return k('chargePlain', { plan });
}

/**
 * The `extended` e-mail.
 * @param {{ plan: string, endsAt: string, amount?: string|null, prompts: number, platforms: number }} data
 * @param {string} [locale]
 * @returns {{ subject: string, html: string }}
 */
export function renderTrialExtended(data, locale = DEFAULT_LOCALE) {
  const t = translator(locale);
  const k = (key, values) => t(`trialBilling.extended.${key}`, values);
  const date = dateIn(data.endsAt, locale);
  const body =
    eyebrow(k('eyebrow')) +
    heading(k('title', { days: NO_CARD_TRIAL_LIMITS.extension.days })) +
    paragraph(k('limits', { date, prompts: data.prompts, platforms: data.platforms })) +
    paragraph(
      data.amount
        ? k('charge', { plan: data.plan, date, amount: data.amount })
        : k('chargeNoAmount', { plan: data.plan, date }),
    ) +
    paragraph(k('cancel', { date }), { size: 14, color: COLORS.muted }) +
    button(t('trialBilling.manage'), billingUrl(), { bottom: 4 });
  return {
    subject: k('subject', { date }),
    html: lifecycleHtml({
      preheader: k('preheader', { date }),
      body,
      why: k('why'),
      links: [{ label: t('trialBilling.billing'), url: billingUrl() }],
    }),
  };
}

/**
 * The `plan_starts` e-mail.
 * @param {{ plan: string, endsAt: string, amount?: string|null, last4?: string|null,
 *   brand?: string|null, result?: { mentions: number, more: number|null } | null }} data
 * @param {string} [locale]
 * @returns {{ subject: string, html: string }}
 */
export function renderPlanStarts(data, locale = DEFAULT_LOCALE) {
  const t = translator(locale);
  const k = (key, values) => t(`trialBilling.planStarts.${key}`, values);
  const date = dateIn(data.endsAt, locale);
  const result =
    data.result && data.brand
      ? data.result.more
        ? k('resultMore', {
            brand: data.brand,
            mentions: data.result.mentions,
            more: data.result.more,
          })
        : k('result', { brand: data.brand, mentions: data.result.mentions })
      : null;
  const body =
    eyebrow(k('eyebrow')) +
    heading(k('title', { plan: data.plan, date })) +
    paragraph(
      k('ends', { total: TRIAL_DAYS + NO_CARD_TRIAL_LIMITS.extension.days, days: 3 }) +
        ' ' +
        chargeLine(k, data),
    ) +
    (result ? paragraph(result) + button(k('see'), dashboardUrl()) : '') +
    paragraph(k('cancel', { date }), { size: 14, color: COLORS.muted, bottom: 4 });
  return {
    subject: k('subject', { plan: data.plan, date }),
    html: lifecycleHtml({
      preheader: k('preheader', { date }),
      body,
      why: k('why'),
      links: [{ label: t('trialBilling.billing'), url: billingUrl() }],
    }),
  };
}

/** The workspace's row, as the e-mails read it; null when it can't be. */
async function readOrg(orgId) {
  const { data, error } = await supabaseAdmin
    .from('organizations')
    .select(
      'id, subscription_ends_at, no_card_trial_started_at, no_card_trial_plan, no_card_trial_extended_at',
    )
    .eq('id', orgId)
    .maybeSingle();
  if (error) throw new Error(`organizations: ${error.message}`);
  return data ?? null;
}

/** The result line's data for the workspace's first brand; null when there is none. */
async function measuredResult(org, now) {
  const start = Date.parse(org.no_card_trial_started_at ?? '');
  const brand = await primaryBrand(org.id);
  if (!brand || !Number.isFinite(start)) return { brand: null, result: null };
  try {
    const spans = resultSpans(new Date(start), now);
    const [last, first] = await Promise.all([
      visibilityAggregates(brand.id, spans.last),
      visibilityAggregates(brand.id, spans.first),
    ]);
    return { brand: brand.name, result: resultOf({ last, first }) };
  } catch (err) {
    // The reminder matters more than its result line.
    logger.warn({ err, orgId: org.id }, '[trial-billing] result line left out');
    return { brand: brand.name, result: null };
  }
}

/**
 * Sends one of the two e-mails to the workspace's admins. Answers its
 * status: sent (to at least one), refused, unknown, skipped (no key, no
 * admin, sent before), or not_extended (the trial wasn't extended).
 * @param {{ orgId: string, kind: 'extended'|'plan_starts', endsAt?: string|null,
 *   amount?: string|null, last4?: string|null, now?: Date }} input
 */
export async function sendTrialBillingEmail({
  orgId,
  kind,
  endsAt = null,
  amount = null,
  last4 = null,
  now = new Date(),
}) {
  if (!isCloud() || !process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL) {
    return 'skipped';
  }
  const org = await readOrg(orgId);
  if (!org?.no_card_trial_extended_at) return 'not_extended';
  const trialEnd = endsAt ?? org.subscription_ends_at;
  if (!trialEnd) return 'skipped';

  const planId = org.no_card_trial_plan === 'growth' ? 'growth' : 'starter';
  const scrapers = noCardTrialScrapers(org) ?? [];
  const shared = { plan: PLANS[planId].name, endsAt: trialEnd, amount };
  const data =
    kind === 'extended'
      ? {
          ...shared,
          prompts: NO_CARD_TRIAL_LIMITS.extension.maxPrompts,
          platforms: scrapers.length,
        }
      : { ...shared, last4, ...(await measuredResult(org, now)) };
  const render = kind === 'extended' ? renderTrialExtended : renderPlanStarts;

  const admins = await orgAdmins(org.id);
  if (admins.length === 0) return 'skipped';
  const languages = await uiLanguagesOf(admins);
  const subject = subjectOf(kind, org.id, trialEnd);
  const results = [];
  for (const userId of admins) {
    const [address] = await emailsOf([userId]);
    if (!address) continue;
    if (!(await claimSend({ kind: BILLING_KIND, userId, subject }))) continue;
    const message = render(data, languages.get(userId));
    const ok = await sendEmail({
      to: [address],
      subject: message.subject,
      html: tagLinks(message.html, `trial_${kind}`),
    });
    if (ok) await markSent({ kind: BILLING_KIND, userId, subject });
    results.push(ok ? 'sent' : 'refused');
  }
  if (results.includes('sent')) return 'sent';
  return results.length ? 'refused' : 'skipped';
}
