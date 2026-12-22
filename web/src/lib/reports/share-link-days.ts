/**
 * Report share links (00599), the parts the browser needs too: how long a
 * new link lasts and where a shared report opens. The token and its hash
 * stay on the server (share-link.ts).
 */

/** How long a new link lasts, in days: the dialog's choices. */
export const SHARE_LINK_DAYS = [7, 30, 90] as const;
export type ShareLinkDays = (typeof SHARE_LINK_DAYS)[number];
export const DEFAULT_SHARE_LINK_DAYS: ShareLinkDays = 30;

/** Where a shared report opens: `${SHARE_REPORT_PATH}/<token>`. */
export const SHARE_REPORT_PATH = '/share/report';

const DAY_MS = 24 * 60 * 60 * 1000;

export function isShareLinkDays(days: unknown): days is ShareLinkDays {
  return (SHARE_LINK_DAYS as readonly unknown[]).includes(days);
}

/** When a link made at `now` for `days` days stops working. */
export function shareLinkExpiry(days: ShareLinkDays, now: Date): Date {
  return new Date(now.getTime() + days * DAY_MS);
}
