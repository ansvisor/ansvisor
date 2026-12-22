import type { User } from '@supabase/supabase-js';
import { PLANS } from '@/config/plans';
import { GA4_EVENTS_SINCE, GA4_SIGN_UP_KEY, GA4_TRIAL_START_KEY, GA_CLIENT_ID_KEY } from './config';

/**
 * The browser's GA4 conversions, once per account: `sign_up` and
 * `trial_start`. PostHog's signed_up and trial_started are sent by the
 * server (lib/signup-event.ts, the Stripe webhook and the trial route), so
 * GA4's are sent from the account's next page in the browser, where the
 * `_ga` cookie joins them to the ad click (Ga4Events, actions/ga4-events.ts).
 *
 * The account's app_metadata keeps when each was handed out (GA4_SIGN_UP_KEY,
 * GA4_TRIAL_START_KEY), written before the browser sends it: a page that
 * didn't send it (an ad blocker) misses it, never sends it twice.
 *
 * Plain module: the rules, without reads or writes.
 */

export type Ga4BrowserEvent =
  | { name: 'sign_up'; params: { method: string } }
  | {
      name: 'trial_start';
      params: { plan: 'starter' | 'growth'; value: number; currency: 'USD' };
    };

type Meta = Record<string, unknown>;

export type OwedInput = {
  user: Pick<User, 'created_at' | 'invited_at' | 'app_metadata'>;
  /** The person's role in their workspace, or null without one yet. */
  role: string | null;
  /** The workspace's subscription, or null without one yet. */
  org: {
    subscription_status: string | null;
    plan: string | null;
    trial_without_card: boolean | null;
    no_card_trial_plan: string | null;
  } | null;
  /** The GA client id in the browser's `_ga` cookie now, if any. */
  gaClientId: string | null;
};

export type Owed = {
  events: Ga4BrowserEvent[];
  /** The app_metadata keys to write before the events go (claims, and a missing client id). */
  write: Meta;
  /** Nothing is owed now or later: the browser can stop asking in this tab. */
  done: boolean;
};

/** sign_up's method: the way the account was made (email, google, github). */
function methodOf(meta: Meta): string {
  const provider = meta.provider;
  return typeof provider === 'string' && /^[a-z]{1,20}$/.test(provider) ? provider : 'email';
}

/** The trial's plan, as Starter or Growth, or null for anything else. */
function trialPlanOf(org: NonNullable<OwedInput['org']>): 'starter' | 'growth' | null {
  const plan = org.trial_without_card ? (org.no_card_trial_plan ?? org.plan) : org.plan;
  return plan === 'starter' || plan === 'growth' ? plan : null;
}

/** Which events the account is owed now, and what to write first. */
export function owedGa4Events({ user, role, org, gaClientId }: OwedInput): Owed {
  const meta: Meta = user.app_metadata ?? {};
  const made = Date.parse(user.created_at ?? '');
  // An older account, or one invited to a workspace: never a sign-up's conversions.
  if (Number.isNaN(made) || made < GA4_EVENTS_SINCE || user.invited_at) {
    return { events: [], write: {}, done: true };
  }

  const at = new Date().toISOString();
  const events: Ga4BrowserEvent[] = [];
  const write: Meta = {};
  if (gaClientId && !meta[GA_CLIENT_ID_KEY]) write[GA_CLIENT_ID_KEY] = gaClientId;

  if (!meta[GA4_SIGN_UP_KEY]) {
    events.push({ name: 'sign_up', params: { method: methodOf(meta) } });
    write[GA4_SIGN_UP_KEY] = at;
  }

  let trialDone = Boolean(meta[GA4_TRIAL_START_KEY]);
  if (!trialDone && role === 'admin' && org?.subscription_status === 'trialing') {
    const plan = trialPlanOf(org);
    const price = plan ? PLANS[plan].pricing?.monthly : undefined;
    if (plan && price) {
      events.push({
        name: 'trial_start',
        params: { plan, value: price, currency: 'USD' },
      });
    }
    // Claimed either way: a trial on another plan isn't one of these.
    write[GA4_TRIAL_START_KEY] = at;
    trialDone = true;
  }

  // A member who isn't the admin never starts the trial.
  const done = trialDone || (role !== null && role !== 'admin');
  return { events, write, done };
}
