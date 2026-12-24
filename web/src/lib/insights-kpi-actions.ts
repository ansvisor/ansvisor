/**
 * Visibility Overview's metric cards, each linked to the Action Center KPI
 * its actions serve (the plan's item 4, "from the score card to the work",
 * 8 Dec 2026): a card shows "N open actions → View" and opens the Actions
 * list filtered to that KPI (?kpi=).
 *
 * Only a card that measures the same thing as a KPI is linked. The other
 * cards (tracked prompts, coverage, position, first place, the citation
 * rates) have no KPI of their own, and a borrowed count would repeat
 * Visibility's under each of them.
 */

import { isOpenAction, type ActionStatus } from '@/lib/action-center/registry';
import { isKpiKey as isActionKpiKey, type KpiKey as ActionKpiKey } from '@/lib/kpis/registry';
import type { KpiKey as CardKey } from '@/lib/insights-kpi-pins';

/** A card and the KPI that action rows carry for it (actions.kpi_keys). */
export const CARD_ACTION_KPI: Partial<Record<CardKey, ActionKpiKey>> = {
  visibility: 'ai_visibility',
  mentions: 'mentions',
  citations: 'citations',
  shareOfVoice: 'share_of_voice',
  // Insights' Net sentiment and the KPI read the same answers' sentiment.
  netSentiment: 'positive_sentiment',
};

export type OpenActionCounts = Partial<Record<ActionKpiKey, number>>;

/**
 * Open actions (new, in progress or on hold, as the Actions list's Open
 * filter) counted by each KPI they serve. An action serving two KPIs counts
 * under both; a key the registry doesn't know is skipped.
 */
export function countOpenActionsByKpi(
  rows: readonly { status: ActionStatus; kpi_keys: readonly string[] | null }[],
): OpenActionCounts {
  const counts: OpenActionCounts = {};
  for (const row of rows) {
    if (!isOpenAction(row.status)) continue;
    for (const key of new Set(row.kpi_keys ?? [])) {
      if (isActionKpiKey(key)) counts[key] = (counts[key] ?? 0) + 1;
    }
  }
  return counts;
}

/** The Actions list on one KPI's open actions. */
export function actionsHrefForKpi(key: ActionKpiKey): string {
  return `/dashboard/action-center/actions?kpi=${encodeURIComponent(key)}`;
}
