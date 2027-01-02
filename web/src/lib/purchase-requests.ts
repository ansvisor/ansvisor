/** Asking to buy more than the plan holds (00816), as the form and the staff page share it. */

/** The API's bounds (server/src/lib/purchase-requests.js). */
export const MAX_AMOUNT = 1_000_000;
export const MAX_NOTE = 1000;

/** An area in early access someone asks to try (00846): no amount, no period. */
export type AccessKind = 'simulation_access' | 'ads_access';
/** How long one dealt with still counts as asked; the API has the same. */
export const ACCESS_AGAIN_DAYS = 30;

export type RequestPeriod = 'month' | 'year';
export const REQUEST_PERIODS: RequestPeriod[] = ['month', 'year'];

export interface PurchaseWish {
  amount: number;
  period: RequestPeriod;
  note: string;
}

/** The amount typed: a whole number the API takes; null for any other. */
export function amountOf(text: string): number | null {
  const amount = Number(text);
  return text.trim() && Number.isInteger(amount) && amount >= 1 && amount <= MAX_AMOUNT
    ? amount
    : null;
}

/** Whom a request is e-mailed to until staff set a list; the API has the same. */
export const DEFAULT_RECIPIENTS = ['support@ansvisor.com'];
export const MAX_RECIPIENTS = 20;
/** The team's own domains: customers' requests go nowhere else (00816 checks it too). */
export const RECIPIENT_DOMAINS = ['ansvisor.com', 'empler.ai'];

/** An address of the team's, lower-cased; null for any other. */
export function recipientOf(text: string): string | null {
  const email = text.trim().toLowerCase();
  const [, domain] = /^[a-z0-9._%+-]{1,64}@([a-z0-9.-]+)$/.exec(email) ?? [];
  return domain && RECIPIENT_DOMAINS.includes(domain) ? email : null;
}
