import { addMonthsUtc } from './add-ons';

/**
 * The end of the monthly quota window `now` is in, as the server counts it
 * (server/src/lib/quota-period.js, anchoredPeriodStart): months counted back
 * from the subscription's period end, a shorter month ending on its last day;
 * the calendar month (UTC) without one. A content pack counts until then: on
 * a monthly plan that is the renewal, on a yearly one the billing month's end.
 */
export function quotaWindowEnd(endsAt: string | null | undefined, now = new Date()): Date {
  let end = endsAt ? new Date(endsAt) : null;
  if (!end || Number.isNaN(end.getTime())) {
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  }
  let start = addMonthsUtc(end, -1);
  for (let i = 0; start > now && i < 24; i++) {
    end = start;
    start = addMonthsUtc(end, -1);
  }
  // Just renewed and not heard of yet: the window after.
  for (let i = 0; end <= now && i < 24; i++) end = addMonthsUtc(end, 1);
  return end;
}
