/**
 * The monthly summary e-mail's button (value-prop plan item 10): one click
 * opens a brand's one-page Board Report for a calendar month, made on the
 * Reports page if it isn't there yet. The e-mail links to
 * /dashboard/reports?make=board&month=2026-11&brand=<id>; this reads it.
 */

/** The template the button makes: the one-page Board Report. */
export const MONTH_REPORT_TEMPLATE = 'board_report' as const;

export interface MonthReportRequest {
  brandId: string;
  month: string;
  /** The month's first instant and last, in UTC, as Generate Report's custom range gives them. */
  dateFrom: string;
  dateTo: string;
}

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The request in the page's address, or null when it has none or it doesn't read. */
export function monthReportRequest(params: {
  get(name: string): string | null;
}): MonthReportRequest | null {
  if (params.get('make') !== 'board') return null;
  const month = params.get('month') ?? '';
  const brandId = params.get('brand') ?? '';
  const parts = MONTH.exec(month);
  if (!parts || !UUID.test(brandId)) return null;
  const lastDay = new Date(Date.UTC(Number(parts[1]), Number(parts[2]), 0)).getUTCDate();
  return {
    brandId,
    month,
    dateFrom: `${month}-01T00:00:00.000Z`,
    dateTo: `${month}-${String(lastDay).padStart(2, '0')}T23:59:59.999Z`,
  };
}
