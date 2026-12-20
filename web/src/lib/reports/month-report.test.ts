import { describe, expect, it } from 'vitest';
import { monthReportRequest } from './month-report';

const BRAND = '0b8f5b8e-2f4c-4d6a-9a37-1c2d3e4f5a6b';
const params = (query: string) => new URLSearchParams(query);

describe("the monthly summary's one-page report link", () => {
  it('reads the brand and the calendar month, to its last day', () => {
    expect(monthReportRequest(params(`make=board&month=2026-11&brand=${BRAND}`))).toEqual({
      brandId: BRAND,
      month: '2026-11',
      dateFrom: '2026-11-01T00:00:00.000Z',
      dateTo: '2026-11-30T23:59:59.999Z',
    });
    expect(monthReportRequest(params(`make=board&month=2028-02&brand=${BRAND}`))?.dateTo).toBe(
      '2028-02-29T23:59:59.999Z',
    );
  });

  it('reads nothing without the request, or with a month or brand that is not one', () => {
    expect(monthReportRequest(params(''))).toBeNull();
    expect(monthReportRequest(params(`month=2026-11&brand=${BRAND}`))).toBeNull();
    expect(monthReportRequest(params(`make=board&month=2026-13&brand=${BRAND}`))).toBeNull();
    expect(monthReportRequest(params('make=board&month=2026-11&brand=acme'))).toBeNull();
  });
});
