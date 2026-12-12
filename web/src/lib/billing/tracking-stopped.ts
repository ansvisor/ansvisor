import { TRIAL_DAYS } from './trial';

/**
 * A workspace whose plan or free trial ended (the owner's mockup of 11 Dec
 * 2026, case a): nothing is tracked any more, so its data pages show one
 * card in place of their figures, "tracking stopped" with the way back (See
 * plans), and no number, chart or table. Settings, Billing and Help stay
 * open, and nothing is deleted: a plan chosen brings every page back. It
 * replaces the read-only browsing of those pages after a plan ended (27 Oct
 * 2026). A payment being retried keeps read-only browsing, and the demo
 * brand its sample data.
 */

/** The data pages the card stands in for, by the menu item that names them. */
const STOPPED_PAGES: readonly { prefix: string; page: TrackingStoppedPage }[] = [
  // Visibility's tabs, a result's page and a cited URL's.
  { prefix: '/dashboard/insights', page: 'insights' },
  { prefix: '/dashboard/mentions', page: 'insights' },
  { prefix: '/dashboard/citations', page: 'insights' },
  { prefix: '/dashboard/shopping', page: 'insights' },
  { prefix: '/dashboard/prompts', page: 'prompts' },
  { prefix: '/dashboard/competitors', page: 'competitors' },
  { prefix: '/dashboard/action-center', page: 'actionCenter' },
  { prefix: '/dashboard/content', page: 'content' },
];

/** A data page, by its menu item's name (nav.*). */
export type TrackingStoppedPage =
  | 'insights'
  | 'prompts'
  | 'competitors'
  | 'actionCenter'
  | 'content';

/** Which data page an address (without its locale) is, or null for any other page. */
export function trackingStoppedPage(pathname: string): TrackingStoppedPage | null {
  const path = pathname.replace(/\/+$/, '');
  return (
    STOPPED_PAGES.find(({ prefix }) => path === prefix || path.startsWith(`${prefix}/`))?.page ??
    null
  );
}

/** What ended, as the card says it, and when; `at` null when the day isn't known. */
export interface PlanEnd {
  /** A free trial that ended unpaid ("Your 7-day free trial ended"), else the plan. */
  trial: boolean;
  at: string | null;
}

/** The organization's columns the card's words are read from. */
export interface PlanEndRow {
  subscription_ends_at?: string | null;
  no_card_trial_started_at?: string | null;
  no_card_trial_card_at?: string | null;
}

/** A day's slack past the trial's length, for Stripe's period end. */
const TRIAL_SLACK_MS = 24 * 3600_000;

/**
 * What ended, from the organization's row. A free trial without a card
 * (00582) that ended with no card saved, by the end of its days, ended
 * unpaid: a trial. The row keeps no other trace of a trial (a trial with a
 * card, canceled), so anything else reads as the plan. The day is the
 * subscription's last period end; one still ahead (a trial canceled at once)
 * isn't when it ended, so the card leaves the day out.
 */
export function planEndOf(row: PlanEndRow | null | undefined, now: number = Date.now()): PlanEnd {
  const endsMs = row?.subscription_ends_at ? Date.parse(row.subscription_ends_at) : NaN;
  const at = Number.isFinite(endsMs) && endsMs <= now ? row!.subscription_ends_at! : null;
  const startedMs = row?.no_card_trial_started_at ? Date.parse(row.no_card_trial_started_at) : NaN;
  const trial =
    Number.isFinite(startedMs) &&
    !row?.no_card_trial_card_at &&
    (!Number.isFinite(endsMs) || endsMs - startedMs <= TRIAL_DAYS * 24 * 3600_000 + TRIAL_SLACK_MS);
  return { trial, at };
}
