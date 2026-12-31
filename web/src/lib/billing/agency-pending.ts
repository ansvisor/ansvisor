/**
 * The mark the Checkout return page leaves on Billing's address when an
 * agency plan's first payment isn't confirmed yet (a bank debit): Billing
 * says the plan opens once Stripe confirms it. Plain module: the return page
 * and the plan cards read it.
 */
export const AGENCY_PENDING_PARAM = 'agency_pending';

/** The same mark for a plan staff offered a handed-over account (lib/billing/offer-purchase.ts). */
export const OFFER_PENDING_PARAM = 'offer_pending';

/** Back in the app with that plan open: said once (HandedOverTrialBanner). */
export const OFFER_STARTED_PARAM = 'plan_started';
