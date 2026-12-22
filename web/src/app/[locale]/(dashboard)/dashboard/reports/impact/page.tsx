import { ImpactReportView } from '@/components/reports/impact-report';

/**
 * Reports › "What Ansvisor did for you" (CHAT-22 feature 2 item 5, mockup
 * signature #f-impact): the month's shipped changes on the brand on screen,
 * measured against untouched similar prompts. Every workspace, Chat on or
 * not: the impact ledger is kept for each one.
 */
export default function ImpactReportPage() {
  return <ImpactReportView />;
}
