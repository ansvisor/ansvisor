import { PITCH_DAYS } from '@/lib/pitch-projects';

/**
 * Share with prospect (00677, the owner's mockup D): the pitch band's button
 * opens /dashboard/reports?make=pitch&brand=<id>, where the pitch's ready
 * report (the Executive Summary over its days) is opened, made first if it
 * isn't there yet, with the share dialog open.
 */

/** The template the button makes: the Executive Summary. */
export const PITCH_REPORT_TEMPLATE = 'executive_summary' as const;

/** The query that opens a report's share dialog on its page. */
export const OPEN_SHARE_QUERY = 'share=1';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Where the band's Share with prospect goes. */
export const pitchReportHref = (brandId: string) =>
  `/dashboard/reports?make=pitch&brand=${brandId}`;

/** The pitch brand the address asks a report for, or null. */
export function pitchReportBrandId(params: { get(name: string): string | null }): string | null {
  if (params.get('make') !== 'pitch') return null;
  const brandId = params.get('brand') ?? '';
  return UUID.test(brandId) ? brandId : null;
}

/**
 * The report's days: the PITCH_DAYS up to today, or up to its end once it
 * has ended, in UTC as Generate Report's custom range gives them.
 */
export function pitchReportRange(
  pitchExpiresAt: string,
  now = new Date(),
): { dateFrom: string; dateTo: string } {
  const last = new Date(Math.min(now.getTime(), new Date(pitchExpiresAt).getTime()));
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const first = new Date(last.getTime() - (PITCH_DAYS - 1) * DAY_MS);
  return { dateFrom: `${day(first)}T00:00:00.000Z`, dateTo: `${day(last)}T23:59:59.999Z` };
}
