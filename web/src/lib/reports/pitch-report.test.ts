import { describe, expect, it } from 'vitest';
import { pitchReportBrandId, pitchReportHref, pitchReportRange } from './pitch-report';

const BRAND = '11111111-1111-4111-8111-111111111111';

describe('the pitch report request (00677, mockup D)', () => {
  it('reads the brand from the band’s link, and nothing else', () => {
    const read = (href: string) => pitchReportBrandId(new URL(href, 'https://x').searchParams);
    expect(read(pitchReportHref(BRAND))).toBe(BRAND);
    expect(read('/dashboard/reports?make=board&brand=' + BRAND)).toBeNull();
    expect(read('/dashboard/reports?make=pitch&brand=nope')).toBeNull();
  });

  it('covers its 7 days up to today, or up to its end once ended', () => {
    const now = new Date('2026-12-23T10:00:00Z');
    expect(pitchReportRange('2026-12-28T10:00:00Z', now)).toEqual({
      dateFrom: '2026-12-17T00:00:00.000Z',
      dateTo: '2026-12-23T23:59:59.999Z',
    });
    expect(pitchReportRange('2026-12-20T10:00:00Z', now)).toEqual({
      dateFrom: '2026-12-14T00:00:00.000Z',
      dateTo: '2026-12-20T23:59:59.999Z',
    });
  });
});
