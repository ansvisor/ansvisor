/**
 * What "+ New" (CONTENT-003) can still write for, read when its dialog opens.
 *
 * A need (prompt cluster) gets one opportunity (coveredClusterIds), and only
 * a need with tracked answers in the window has anything to write from. The
 * dialog shows, per topic and in all, how many needs are still open, so a
 * request that would write nothing isn't sent; and which prompts' needs have
 * an open opportunity, so it can offer that one instead. The run's own
 * duplicate checks (CONTENT-004, same question) may still take a few more.
 * `angles` counts the covered needs a request may write another angle on
 * once the open ones run out (opportunity-angles.js). In a brand's first
 * week (opportunity-preview.js) a need is written from demand, so every one
 * without an opportunity is open, and none has an angle yet: an angle is for
 * a need the brand is barely seen for, which answers haven't shown.
 * `stages` splits the same counts by funnel stage, in all and per topic, as
 * a need's stage is its question's (opportunity-stage.js), for a request
 * at one stage (owner, 2026-12-13); a need at no stage counts in none.
 */

import supabaseAdmin from '../config/supabase.js';
import { loadClusterOpportunities } from './open-opportunities.js';
import { loadClusters } from './prompt-clusters.js';
import {
  OPPORTUNITY_WINDOW_DAYS,
  mainIntent,
  coveredClusterIds,
  openOpportunityOn,
} from './opportunity-limits.js';
import { angleCandidates } from './opportunity-angles.js';
import { round } from './priority-core.js';
import { loadBrandAnswerDays } from './brand-answer-days.js';
import { isPreview, opportunityMaturity } from './opportunity-preview.js';
import { logger } from './logger.js';
import { stageOfIntent } from './opportunity-stage.js';
import { selectInChunks } from './chunked-in.js';

/** The no-topic scope's key in `topics`. */
export const NO_TOPIC = 'none';

/**
 * @param {{
 *   clusters: { id: string, topic_id: string | null, prompt_ids: string[] }[],
 *   opportunities: { id: string, status: string, cluster_id: string, related_cluster_ids?: string[] }[],
 *   promptMetrics: Map<string, { cells: number, visibility: number }>,
 *   now?: number,
 *   preview?: boolean,
 *   intents?: Map<string, string>,
 * }} input - `promptMetrics`: each prompt's answers in the window
 *   (brand_prompt_opportunity_metrics); `preview`: the brand's first week;
 *   `intents`: each prompt's intent (prompt_volumes)
 * @returns {{
 *   needs: number, open: number, covered: number, noAnswers: number, angles: number,
 *   stages: Record<string, { open: number, covered: number, noAnswers: number, angles: number }>,
 *   topics: Record<string, { open: number, covered: number, noAnswers: number, angles: number, stages: Record<string, { open: number, covered: number, noAnswers: number, angles: number }> }>,
 *   promptOpportunity: Record<string, string>,
 * }}
 */
export function needAvailability({
  clusters,
  opportunities,
  promptMetrics,
  now = Date.now(),
  preview = false,
  intents = new Map(),
}) {
  const covered = coveredClusterIds(opportunities, now);
  // Each need's answers and visibility, weighted by answers, as the generator's.
  const candidates = clusters.map((c) => {
    const tested = c.prompt_ids.map((p) => promptMetrics.get(p)).filter((m) => m?.cells > 0);
    const cells = tested.reduce((sum, m) => sum + m.cells, 0);
    // Rounded to one place, as clusterMetrics rounds it: 19.96 is 20, no angle.
    const visibility = cells
      ? round(tested.reduce((sum, m) => sum + m.visibility * m.cells, 0) / cells, 1)
      : 0;
    return { id: c.id, score: 0, metrics: { tested: tested.length, visibility } };
  });
  const angleIds = new Set(
    preview ? [] : angleCandidates(candidates, opportunities, { covered, now }).map((c) => c.id),
  );

  const counts = () => ({ open: 0, covered: 0, noAnswers: 0, angles: 0 });
  const total = { ...counts(), stages: {} };
  const topics = {};
  const promptOpportunity = {};
  clusters.forEach((c, i) => {
    const topic = (topics[c.topic_id ?? NO_TOPIC] ??= { ...counts(), stages: {} });
    // Its question's stage, as the generator reads it (clusterMetrics).
    const stage = stageOfIntent(mainIntent(c.prompt_ids.map((p) => intents.get(p))));
    const scopes = [total, topic];
    if (stage) scopes.push((total.stages[stage] ??= counts()), (topic.stages[stage] ??= counts()));
    let state = 'noAnswers';
    if (covered.has(c.id)) {
      state = 'covered';
      const id = openOpportunityOn(opportunities, c.id);
      if (id) for (const p of c.prompt_ids) promptOpportunity[p] = id;
    } else if (preview || candidates[i].metrics.tested > 0) {
      state = 'open';
    }
    for (const scope of scopes) {
      scope[state] += 1;
      if (angleIds.has(c.id)) scope.angles += 1;
    }
  });
  return { needs: clusters.length, ...total, topics, promptOpportunity };
}

/** A brand's needAvailability, from its clusters, opportunities and tracked answers. */
export async function loadNeedAvailability(brandId) {
  const since = new Date(Date.now() - OPPORTUNITY_WINDOW_DAYS * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const clusters = await loadClusters(brandId);
  const [opportunities, metrics, answerDays, volumes] = await Promise.all([
    loadClusterOpportunities(brandId),
    supabaseAdmin.rpc('brand_prompt_opportunity_metrics', {
      p_brand_id: brandId,
      p_since: since,
    }),
    // Unread, the counts are as they always were (firm).
    loadBrandAnswerDays(brandId).catch((err) => {
      logger.warn({ err, brandId }, '[opportunities] answer days unread for availability');
      return null;
    }),
    selectInChunks(
      clusters.flatMap((c) => c.prompt_ids),
      (chunk) =>
        supabaseAdmin.from('prompt_volumes').select('prompt_id, intent').in('prompt_id', chunk),
    ),
  ]);
  if (metrics.error) throw new Error(metrics.error.message);
  if (volumes.error) throw new Error(volumes.error.message);
  const intents = new Map((volumes.data || []).map((v) => [v.prompt_id, v.intent]));
  const promptMetrics = new Map(
    (metrics.data || []).map((m) => [m.prompt_id, { cells: m.cells, visibility: m.visibility }]),
  );
  const preview =
    opportunityMaturity({
      answerDays,
      rankedOnAnswers: opportunities.some((o) => !isPreview(o)),
    }) === 'preview';
  return needAvailability({ clusters, opportunities, promptMetrics, preview, intents });
}
