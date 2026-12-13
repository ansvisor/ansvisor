import type { SupabaseClient } from '@supabase/supabase-js';
import type Stripe from 'stripe';
import { NO_CARD_TRIAL } from '@/config/plans';
import { contractPlanOfMetadata } from '@/lib/agency-plans';
import { TRIAL_DAYS } from './trial';
import { CHECKOUT_USER_METADATA_KEY } from './trial-events';

/**
 * The free trial without a card (00582; owner, 2026-12-04).
 *
 * The subscription is made with Stripe's API, not Checkout: Starter's monthly
 * price, TRIAL_DAYS of trial, and no payment method. Stripe keeps it
 * trialing, and at the trial's end cancels it unless a card was added
 * (`trial_settings.end_behavior.missing_payment_method: 'cancel'`), so the
 * workspace turns read-only as any ended trial does. While it runs without a
 * card, organizations.trial_without_card holds the smaller limits
 * (config/plans NO_CARD_TRIAL). Adding a card (api/stripe/add-card) gives the
 * plan chosen then, which Stripe charges when the trial ends. A card saved
 * for another plan switches the trial's price at once, yet the trial keeps
 * Starter and its limits until it ends (updatedSubscriptionPlan).
 *
 * Guards, as there is no card to stop a second account: one no-card trial a
 * workspace, an address, and a company's domain (an address on a public mail
 * domain counts alone); no throwaway mail domains; and at most `dailyCap`
 * started a UTC day, the others start with a card instead.
 *
 * Plain module, server only.
 */

/** The metadata key marking a subscription started without a card. */
export const NO_CARD_METADATA_KEY = 'no_card_trial';

/** The plan the visitor clicked, kept for when the card is added. */
export const INTENDED_PLAN_METADATA_KEY = 'intended_plan';

/**
 * The plan a subscription's update gives its organization: its metadata's
 * plan_id, or null to leave it. Left while a trial without a card runs: a
 * card saved for Growth names Growth at once (lib/billing/no-card-add-card),
 * but the trial keeps Starter and its smaller limits until it ends; then the
 * update that ends it gives Growth.
 *
 * Left too for an agency contract plan (00618, agency PR 1): one bought in
 * Billing opens only on a paid invoice, with its preset
 * (lib/billing/agency-open.ts), never on an update, which may come before
 * the payment; one staff assign is written by the staff page.
 */
export function updatedSubscriptionPlan(
  subscription: Pick<Stripe.Subscription, 'status' | 'metadata'>,
): string | null {
  if (
    subscription.status === 'trialing' &&
    subscription.metadata?.[NO_CARD_METADATA_KEY] === 'true'
  ) {
    return null;
  }
  if (contractPlanOfMetadata(subscription.metadata)) return null;
  return subscription.metadata?.plan_id || null;
}

// In its own module so the public plan facts read it without this one's imports.
export { noCardTrialOn } from './no-card-trial-on';

/** The most no-card trials a UTC day starts: NO_CARD_TRIAL_DAILY_CAP, else the config. */
export function noCardTrialDailyCap(env: Record<string, string | undefined> = process.env): number {
  const value = Number(env.NO_CARD_TRIAL_DAILY_CAP);
  return Number.isInteger(value) && value >= 0 ? value : NO_CARD_TRIAL.dailyCap;
}

/** Mail services anyone signs up to: there, an address counts alone, not its domain. */
export const PUBLIC_MAIL_DOMAINS: ReadonlySet<string> = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'yahoo.com',
  'ymail.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'gmx.com',
  'gmx.de',
  'web.de',
  'mail.com',
  'mail.ru',
  'yandex.com',
  'yandex.ru',
  'qq.com',
  '163.com',
  '126.com',
  'naver.com',
  'zoho.com',
  'hotmail.co.uk',
  'yahoo.co.uk',
  'outlook.com.tr',
  'hotmail.com.tr',
]);

/** Throwaway mail services: no no-card trial from them. */
export const DISPOSABLE_MAIL_DOMAINS: ReadonlySet<string> = new Set([
  'mailinator.com',
  'guerrillamail.com',
  'guerrillamail.net',
  'sharklasers.com',
  'grr.la',
  '10minutemail.com',
  '10minutemail.net',
  'tempmail.com',
  'temp-mail.org',
  'temp-mail.io',
  'tempmail.dev',
  'throwawaymail.com',
  'yopmail.com',
  'yopmail.net',
  'getnada.com',
  'nada.email',
  'dispostable.com',
  'maildrop.cc',
  'mailnesia.com',
  'trashmail.com',
  'fakeinbox.com',
  'mohmal.com',
  'emailondeck.com',
  'mintemail.com',
  'moakt.com',
  'tempail.com',
  'mail.tm',
  'mailpoof.com',
  'spamgourmet.com',
  'burnermail.io',
  'inboxkitten.com',
  'tempr.email',
  'discard.email',
  'linshiyouxiang.net',
]);

/** An address's domain, lowercased; null for something that isn't an address. */
export function mailDomain(email: string | null | undefined): string | null {
  const at = email?.trim().toLowerCase().lastIndexOf('@') ?? -1;
  if (!email || at < 1) return null;
  const domain = email
    .trim()
    .toLowerCase()
    .slice(at + 1);
  return domain.includes('.') ? domain : null;
}

/** Whether an address is on a throwaway mail service (its subdomains too). */
export function isDisposableMail(email: string | null | undefined): boolean {
  const domain = mailDomain(email);
  if (!domain) return false;
  return [...DISPOSABLE_MAIL_DOMAINS].some((d) => domain === d || domain.endsWith(`.${d}`));
}

/** Why a no-card trial isn't started, when it isn't. */
export type NoCardRefusal = 'bad_email' | 'disposable_email' | 'trial_unavailable' | 'daily_cap';

/** The database the guards read: the organizations table, server side. */
export type NoCardTrialDb = Pick<SupabaseClient, 'from'>;

/** The start of `now`'s UTC day. */
export function utcDayStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/** A LIKE pattern's own characters escaped, so a domain matches as written. */
function likeLiteral(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * Why `email` can't start a no-card trial now, or null when it can. A read
 * that fails refuses (as daily_cap: the card trial is the way then), so an
 * outage never opens the door.
 */
export async function noCardTrialRefusal(
  db: NoCardTrialDb,
  email: string | null | undefined,
  { now = new Date(), cap = noCardTrialDailyCap() }: { now?: Date; cap?: number } = {},
): Promise<NoCardRefusal | null> {
  const domain = mailDomain(email);
  if (!email || !domain) return 'bad_email';
  if (isDisposableMail(email)) return 'disposable_email';

  const address = email.trim().toLowerCase();
  const orgs = () => db.from('organizations').select('id', { count: 'exact', head: true });
  const same = PUBLIC_MAIL_DOMAINS.has(domain)
    ? await orgs().eq('no_card_trial_email', address)
    : await orgs().ilike('no_card_trial_email', `%@${likeLiteral(domain)}`);
  if (same.error) return 'daily_cap';
  if ((same.count ?? 0) > 0) return 'trial_unavailable';

  if (cap <= 0) return 'daily_cap';
  const today = await orgs().gte('no_card_trial_started_at', utcDayStart(now).toISOString());
  if (today.error) return 'daily_cap';
  if ((today.count ?? 0) >= cap) return 'daily_cap';
  return null;
}

/**
 * The subscription a no-card trial is: Starter's monthly price, the trial,
 * no payment method, canceled at the trial's end unless a card is added.
 */
export function noCardSubscriptionParams({
  customerId,
  priceId,
  organizationId,
  userId,
  intendedPlan,
}: {
  customerId: string;
  priceId: string;
  organizationId: string;
  userId: string;
  intendedPlan: string;
}): Stripe.SubscriptionCreateParams {
  return {
    customer: customerId,
    items: [{ price: priceId, quantity: 1 }],
    trial_period_days: TRIAL_DAYS,
    trial_settings: { end_behavior: { missing_payment_method: 'cancel' } },
    // A card added later becomes the subscription's own.
    payment_settings: { save_default_payment_method: 'on_subscription' },
    metadata: {
      organization_id: organizationId,
      plan_id: 'starter',
      [NO_CARD_METADATA_KEY]: 'true',
      [INTENDED_PLAN_METADATA_KEY]: intendedPlan,
      [CHECKOUT_USER_METADATA_KEY]: userId,
    },
  };
}
