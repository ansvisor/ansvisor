/**
 * Tracked Prompts' figures from the stored 30 days (00630). For a brand with
 * many prompts the database keeps, once a day, each prompt and engine's sums
 * over the last 30 days and the Positions sums of the 30 before
 * (prompt_summaries_30d), so the table's default view doesn't read 2.4
 * million answers. These turn those rows into exactly what the two live reads
 * give (prompt_visibility_summaries per prompt, prompt_position_summaries_json
 * per prompt and engine), so the table, its sort and its Performance filter
 * work the same.
 *
 * Pure on purpose: the server action reads the rows (lib/actions/prompt.ts).
 */

import type { ColumnRows } from '@/lib/column-rows';
import type { PlatformPositionRow } from '@/lib/prompt-position-summary';
import type { PromptVisibilitySummary } from '@/lib/actions/tracking';
import { computeAiVisibilityScore } from '@/lib/visibility-score';

/** One prompt and engine's stored sums, as prompt_summaries_30d_read returns them. */
export interface PromptSummaryRow {
  prompt_id: string;
  platform: string | null;
  runs: number;
  visible_runs: number;
  mention_answers: number;
  citation_answers: number;
  sum_visibility: number | string;
  sum_visibility_visible: number | string;
  total_mentions: number;
  total_citations: number;
  sum_inv_position: number | string | null;
  inv_position_count: number;
  last_run_at: string | null;
  position_sum: number;
  position_count: number;
  entity_sum: number;
  entity_count: number;
  prev_runs: number;
  prev_position_sum: number;
  prev_position_count: number;
  /** The 30 days before's Visibility parts (00654); absent on a database before it. */
  prev_mention_answers?: number;
  prev_citation_answers?: number;
  prev_sum_inv_position?: number | string | null;
  prev_inv_position_count?: number;
  /** Whether the row holds them: rows stored before 00654 don't, until the brand's next refresh. */
  prev_visibility_stored?: boolean;
}

/** What prompt_summaries_30d_read returns: the rows and the 30 days they cover. */
export interface StoredPromptSummaries {
  computed_at: string;
  window_from: string;
  window_to: string;
  rows: PromptSummaryRow[];
}

/** The same as prompt_summaries_30d_columns returns it (00716): an array per column. */
export interface StoredPromptSummaryColumns extends Omit<StoredPromptSummaries, 'rows'> {
  columns: ColumnRows<PromptSummaryRow>;
}

/** One prompt's figures, as prompt_visibility_summaries returns a row. */
export interface VisibilitySummaryRow {
  prompt_id: string;
  avg_visibility: number | null;
  avg_visibility_visible: number | null;
  total_mentions: number | null;
  total_citations: number | null;
  runs: number | null;
  visible_runs: number | null;
  mention_answers: number | null;
  citation_answers: number | null;
  position_factor: number | null;
  last_run_at: string;
}

/** The table's figures for one prompt, from a prompt_visibility_summaries row. */
export interface PromptVisibilityFigures {
  avgVisibility: number;
  avgVisibilityVisible: number | null;
  totalMentions: number;
  totalCitations: number;
  runs: number;
  visibleRuns: number;
  visibilityRate: number;
  score: number | null;
  mentionAnswers: number;
  citationAnswers: number;
  positionFactor: number | null;
  lastRunAt: string;
}

/** A prompt_visibility_summaries row as the table reads it (getPromptVisibilitySummaries). */
export function visibilityFigures(row: VisibilitySummaryRow): PromptVisibilityFigures {
  const runs = Number(row.runs ?? 0);
  const visibleRuns = Number(row.visible_runs ?? 0);
  const mentionAnswers = Number(row.mention_answers ?? 0);
  const citationAnswers = Number(row.citation_answers ?? 0);
  const positionFactor = row.position_factor ?? null;
  return {
    avgVisibility: row.avg_visibility ?? 0,
    avgVisibilityVisible: row.avg_visibility_visible ?? null,
    totalMentions: Number(row.total_mentions ?? 0),
    totalCitations: Number(row.total_citations ?? 0),
    runs,
    visibleRuns,
    visibilityRate: runs > 0 ? Math.round((visibleRuns / runs) * 1000) / 10 : 0,
    score: computeAiVisibilityScore({
      answers: runs,
      mentionAnswers,
      citationAnswers,
      positionFactor,
    }),
    mentionAnswers,
    citationAnswers,
    positionFactor,
    lastRunAt: row.last_run_at,
  };
}

/**
 * The stored rows summed per prompt into prompt_visibility_summaries' rows:
 * one per prompt answered in the 30 days, the averages taken over the sums.
 */
export function visibilityRowsFromSummaries(rows: PromptSummaryRow[]): VisibilitySummaryRow[] {
  const byPrompt = new Map<
    string,
    {
      runs: number;
      visible: number;
      mentions: number;
      citations: number;
      sumVis: number;
      sumVisVisible: number;
      totalMentions: number;
      totalCitations: number;
      sumInv: number;
      invCount: number;
      lastRunAt: string | null;
    }
  >();
  for (const r of rows) {
    if (Number(r.runs) <= 0) continue;
    const s = byPrompt.get(r.prompt_id) ?? {
      runs: 0,
      visible: 0,
      mentions: 0,
      citations: 0,
      sumVis: 0,
      sumVisVisible: 0,
      totalMentions: 0,
      totalCitations: 0,
      sumInv: 0,
      invCount: 0,
      lastRunAt: null,
    };
    s.runs += Number(r.runs);
    s.visible += Number(r.visible_runs);
    s.mentions += Number(r.mention_answers);
    s.citations += Number(r.citation_answers);
    s.sumVis += Number(r.sum_visibility);
    s.sumVisVisible += Number(r.sum_visibility_visible);
    s.totalMentions += Number(r.total_mentions);
    s.totalCitations += Number(r.total_citations);
    s.sumInv += Number(r.sum_inv_position ?? 0);
    s.invCount += Number(r.inv_position_count);
    if (r.last_run_at && (!s.lastRunAt || Date.parse(r.last_run_at) > Date.parse(s.lastRunAt))) {
      s.lastRunAt = r.last_run_at;
    }
    byPrompt.set(r.prompt_id, s);
  }
  return [...byPrompt.entries()].map(([promptId, s]) => ({
    prompt_id: promptId,
    avg_visibility: s.sumVis / s.runs,
    avg_visibility_visible: s.visible > 0 ? s.sumVisVisible / s.visible : null,
    total_mentions: s.totalMentions,
    total_citations: s.totalCitations,
    runs: s.runs,
    visible_runs: s.visible,
    mention_answers: s.mentions,
    citation_answers: s.citations,
    position_factor: s.invCount > 0 ? s.sumInv / s.invCount : null,
    last_run_at: s.lastRunAt ?? '',
  }));
}

/**
 * The stored rows as the Positions column's per-engine sums: the 30 days
 * (`current`) and the 30 before (`previous`), each keyed by prompt, a row
 * for each engine with answers in that period, as
 * prompt_position_summaries_json returns them.
 */
export function positionRowsFromSummaries(rows: PromptSummaryRow[]): {
  current: Map<string, PlatformPositionRow[]>;
  previous: Map<string, PlatformPositionRow[]>;
} {
  const current = new Map<string, PlatformPositionRow[]>();
  const previous = new Map<string, PlatformPositionRow[]>();
  const add = (map: Map<string, PlatformPositionRow[]>, id: string, row: PlatformPositionRow) => {
    const list = map.get(id) ?? [];
    list.push(row);
    map.set(id, list);
  };
  for (const r of rows) {
    const platform = r.platform ?? '';
    if (Number(r.runs) > 0) {
      add(current, r.prompt_id, {
        platform,
        runs: Number(r.runs),
        mentionAnswers: Number(r.mention_answers),
        positionSum: Number(r.position_sum),
        positionCount: Number(r.position_count),
        entitySum: Number(r.entity_sum),
        entityCount: Number(r.entity_count),
      });
    }
    if (Number(r.prev_runs) > 0) {
      // The trend reads the average alone (buildPositionCell).
      add(previous, r.prompt_id, {
        platform,
        runs: Number(r.prev_runs),
        mentionAnswers: 0,
        positionSum: Number(r.prev_position_sum),
        positionCount: Number(r.prev_position_count),
        entitySum: 0,
        entityCount: 0,
      });
    }
  }
  return { current, previous };
}

/** The most prompts prompt_summaries_live reads in one call. */
export const LIVE_SUMMARY_PROMPTS = 500;

/**
 * The prompts added since the rows were stored: they have none yet, so the
 * page reads their own answers. Null when there are more than one live call
 * reads, and the page then reads every answer as before.
 */
export function promptsAddedSince(
  prompts: { id: string; createdAt: string }[],
  computedAt: string,
): string[] | null {
  const since = Date.parse(computedAt);
  const added = prompts.filter((p) => Date.parse(p.createdAt) > since).map((p) => p.id);
  return added.length > LIVE_SUMMARY_PROMPTS ? null : added;
}

/**
 * Each prompt's AI Visibility Score over the 30 days before, from the stored
 * rows (00654), for the Visibility column's change. A prompt with no answers
 * then is left out, and so is one with a row stored before 00654: the page
 * shows no change for it rather than a wrong one.
 */
export function previousScoresFromSummaries(rows: PromptSummaryRow[]): Map<string, number | null> {
  const byPrompt = new Map<
    string,
    { runs: number; mentions: number; citations: number; sumInv: number; invCount: number }
  >();
  const unknown = new Set<string>();
  for (const r of rows) {
    if (!r.prev_visibility_stored) {
      unknown.add(r.prompt_id);
      continue;
    }
    if (Number(r.prev_runs) <= 0) continue;
    const s = byPrompt.get(r.prompt_id) ?? {
      runs: 0,
      mentions: 0,
      citations: 0,
      sumInv: 0,
      invCount: 0,
    };
    s.runs += Number(r.prev_runs);
    s.mentions += Number(r.prev_mention_answers ?? 0);
    s.citations += Number(r.prev_citation_answers ?? 0);
    s.sumInv += Number(r.prev_sum_inv_position ?? 0);
    s.invCount += Number(r.prev_inv_position_count ?? 0);
    byPrompt.set(r.prompt_id, s);
  }
  const scores = new Map<string, number | null>();
  for (const [promptId, s] of byPrompt) {
    if (unknown.has(promptId)) continue;
    scores.set(
      promptId,
      computeAiVisibilityScore({
        answers: s.runs,
        mentionAnswers: s.mentions,
        citationAnswers: s.citations,
        positionFactor: s.invCount > 0 ? s.sumInv / s.invCount : null,
      }),
    );
  }
  return scores;
}

/**
 * Puts each prompt's previous score on its figures, for the prompts the map
 * knows; the rest keep none and show no change.
 */
export function withPreviousScores(
  summaries: Record<string, PromptVisibilitySummary>,
  previous: Map<string, number | null> | null,
): Record<string, PromptVisibilitySummary> {
  if (!previous) return summaries;
  for (const [id, summary] of Object.entries(summaries)) {
    if (previous.has(id)) summary.previousScore = previous.get(id) ?? null;
  }
  return summaries;
}
