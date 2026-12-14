/**
 * The staff Accounts page's usage window (00623), shared by its server reads
 * (lib/staff-accounts.ts) and its client components. A plain module with no
 * server imports, so the page's client code never pulls in the service role.
 */

/** The days the usage figures cover. */
export const USAGE_DAYS = 30;
