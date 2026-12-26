import type { FunnelStage } from '@/lib/funnel-stages';

/**
 * Prompt data sets (00740): prompts by industry written from Ansvisor's own
 * keyword lists. The staff's page (/dashboard/admin/prompt-data-sets) and its
 * actions share these. Plain module.
 */

/** Keywords one list may hold (the API's MAX_KEYWORDS). */
export const DATA_SET_MAX_KEYWORDS = 5_000;
/** Prompts of a set the staff's page shows, the most searched first. */
export const DATA_SET_PROMPTS_SHOWN = 200;
/** A set still being written after this long stopped with its server (the API's STALE_MS). */
export const DATA_SET_STALE_MS = 30 * 60 * 1000;

export type DataSetStatus = 'writing' | 'draft' | 'published' | 'failed';

export interface PromptDataSet {
  id: string;
  industry: string;
  language: string;
  status: DataSetStatus;
  keywords: number;
  with_volume: number;
  prompts: number;
  created_at: string;
  updated_at: string;
}

export interface PromptDataSetPrompt {
  id: string;
  text: string;
  stage: FunnelStage;
  topic: string;
  keywords: { text: string; volume: number | null }[];
  volume: number | null;
}

/** Whether a set is being written now: not one its server left behind. */
export function isBeingWritten(set: PromptDataSet, now: number): boolean {
  return set.status === 'writing' && now - Date.parse(set.updated_at) < DATA_SET_STALE_MS;
}
