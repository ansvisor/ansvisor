import { describe, expect, it } from 'vitest';
import messages from '../../../messages/en.json';
import {
  ALL_REPORT_SECTIONS,
  REPORT_TEMPLATE_CARDS,
  REPORT_TEMPLATES,
  getReportTemplate,
  reportTypeOf,
} from './templates';

describe('the template cards (the owner’s mockup, 2026-11-30)', () => {
  it('are the mockup’s three in its order, then the board report, each a template the product has', () => {
    expect(REPORT_TEMPLATE_CARDS).toEqual([
      'weekly_visibility',
      'executive_summary',
      'citation_sources',
      'board_report',
    ]);
    const ids = REPORT_TEMPLATES.map((tpl) => tpl.id);
    for (const id of REPORT_TEMPLATE_CARDS) expect(ids).toContain(id);
  });
});

describe("a report's Type", () => {
  it('is its template, and Custom for one the product doesn’t know', () => {
    expect(reportTypeOf('weekly_visibility')).toBe('weekly_visibility');
    expect(reportTypeOf('citation_sources')).toBe('citation_sources');
    expect(reportTypeOf('legacy_thing')).toBe('custom');
    expect(reportTypeOf('')).toBe('custom');
  });

  it('has a name for every template, and for Custom', () => {
    const types = messages.reports.types as Record<string, string>;
    for (const tpl of REPORT_TEMPLATES) expect(types[tpl.id]).toBeTruthy();
    expect(types.custom).toBe('Custom');
  });
});

describe('the board report (growth plan item 17)', () => {
  it('is KPIs, trend, share of voice, AI traffic and AI revenue over 30 days', () => {
    expect(getReportTemplate('board_report')).toEqual({
      id: 'board_report',
      sections: ['kpis', 'trend', 'shareOfVoice', 'aiTraffic', 'aiRevenue'],
      defaultPreset: '30d',
    });
  });

  it('puts AI revenue in the full report too, right after AI traffic', () => {
    expect(getReportTemplate('executive_summary').sections).toEqual(ALL_REPORT_SECTIONS);
    expect(ALL_REPORT_SECTIONS.indexOf('aiRevenue')).toBe(
      ALL_REPORT_SECTIONS.indexOf('aiTraffic') + 1,
    );
  });
});
