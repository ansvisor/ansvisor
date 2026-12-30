/**
 * Report template registry (US-1.1/1.3) — ready-made report shapes a user
 * can generate without building anything from scratch. A template is a
 * DEFAULT section set: the generate dialog pre-selects its sections and the
 * user can toggle any module on/off before generating (US-1.3). Since the
 * detail page and the PDF both render by payload-field presence, the chosen
 * sections are exactly what shows up in the output. Names/descriptions live
 * in the `reports` i18n namespace under `templates.<id>.*` / `sections.*`.
 *
 * Template ids are persisted in `reports.template`, so they are part of the
 * data contract: never rename an id, only add new ones. `executive_summary`
 * predates this registry (Simple Reports MVP) and stays the full report.
 * `board_report` (growth plan item 17) is the one-page report for a board:
 * KPIs, trend, share of voice, AI traffic and AI revenue, its lists kept
 * short enough for one page (lib/reports/board.ts).
 */

export type ReportTemplateId =
  | 'weekly_visibility'
  | 'executive_summary'
  | 'competitor_benchmark'
  | 'citation_sources'
  | 'board_report';

export type ReportSection =
  | 'kpis'
  | 'goal'
  | 'trend'
  | 'notes'
  | 'shareOfVoice'
  | 'competitors'
  | 'topicPerformance'
  | 'promptPerformance'
  | 'mentionEvidence'
  | 'queryFanout'
  | 'aiTraffic'
  | 'aiRevenue'
  | 'aiPipeline'
  | 'shoppingVisibility'
  | 'auditScore'
  | 'citations'
  | 'citationEvidence';

/**
 * Every pickable section, in report render order — drives the section
 * checkboxes in the generate dialog. `shoppingVisibility` is additionally
 * gated on the brand's shopping mode (hidden entirely when off, mirroring
 * the sidebar's `requiresBrandPref` rule). `aiPipeline` (HubSpot's
 * AI-sourced contacts, deals and revenue, #2140) needs the plan's
 * crm_integrations, and is left out for a brand that hasn't connected HubSpot
 * with consent to mark contacts. `aiRevenue` (growth plan item 17) is what
 * AI visits bought, from Google Analytics: left out for a brand without
 * Analytics data or purchases from AI. `notes` (#4234) are what the team wrote
 * on the period's days: left out when there are none. `goal` (#4235) is the
 * brand's goal with a date as it stood on the period's last day.
 */
export const ALL_REPORT_SECTIONS: ReportSection[] = [
  'kpis',
  'goal',
  'trend',
  'notes',
  'shareOfVoice',
  'competitors',
  'topicPerformance',
  'promptPerformance',
  'mentionEvidence',
  'queryFanout',
  'aiTraffic',
  'aiRevenue',
  'aiPipeline',
  'shoppingVisibility',
  'auditScore',
  'citations',
  'citationEvidence',
];

export interface ReportTemplateDef {
  id: ReportTemplateId;
  /** Default payload sections (AI summary is always included); user-adjustable in the dialog. */
  sections: ReportSection[];
  /** Date-range preset the generate dialog starts on (user can still override). */
  defaultPreset: '7d' | '30d' | '90d';
}

export const REPORT_TEMPLATES: ReportTemplateDef[] = [
  {
    id: 'weekly_visibility',
    sections: ['kpis', 'goal', 'trend', 'notes', 'shareOfVoice'],
    defaultPreset: '7d',
  },
  {
    id: 'executive_summary',
    sections: [
      'kpis',
      'goal',
      'trend',
      'notes',
      'shareOfVoice',
      'competitors',
      'topicPerformance',
      'promptPerformance',
      'mentionEvidence',
      'queryFanout',
      'aiTraffic',
      'aiRevenue',
      'aiPipeline',
      'shoppingVisibility',
      'auditScore',
      'citations',
      'citationEvidence',
    ],
    defaultPreset: '30d',
  },
  {
    id: 'competitor_benchmark',
    sections: ['kpis', 'shareOfVoice', 'competitors', 'topicPerformance'],
    defaultPreset: '30d',
  },
  {
    id: 'citation_sources',
    sections: ['citations', 'citationEvidence'],
    defaultPreset: '30d',
  },
  {
    id: 'board_report',
    sections: ['kpis', 'trend', 'shareOfVoice', 'aiTraffic', 'aiRevenue'],
    defaultPreset: '30d',
  },
];

/**
 * The templates the Reports page offers as cards above the list, in the
 * owner's mockup's order (2026-11-30), the board report last (growth plan
 * item 17): a card's Generate makes one over its default period with its
 * default sections. The others stay in Generate Report's window.
 */
export const REPORT_TEMPLATE_CARDS: readonly ReportTemplateId[] = [
  'weekly_visibility',
  'executive_summary',
  'citation_sources',
  'board_report',
];

/** A saved report's Type in the list (reports.types.*): its template, or Custom for one it doesn't know. */
export function reportTypeOf(template: string): ReportTemplateId | 'custom' {
  return REPORT_TEMPLATES.find((t) => t.id === template)?.id ?? 'custom';
}

/** Falls back to the full executive summary for unknown/legacy ids. */
export function getReportTemplate(id: string | null | undefined): ReportTemplateDef {
  return (
    REPORT_TEMPLATES.find((t) => t.id === id) ??
    REPORT_TEMPLATES.find((t) => t.id === 'executive_summary')!
  );
}
