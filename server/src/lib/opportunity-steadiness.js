/**
 * How steadily AI names the brand for an opportunity's prompts (owner,
 * 30 Dec 2026), from cluster_steadiness (00804), which holds the rule:
 *
 *   * unsteady: named on some days and not on others, the closest wins. The
 *     list labels these and can show only them;
 *   * steady: every prompt named in 70% or more of the last 7 days' answers.
 *     Nothing is suggested for it, a new suggestion on it closes by itself,
 *     and work already started stays, marked.
 */

import supabaseAdmin from '../config/supabase.js';
import { clustersOf } from './opportunity-same-question.js';
import { stageOfIntent } from './opportunity-stage.js';
import { logger } from './logger.js';

const PAGE = 1000;

/** Statuses an opportunity is still to do in, past New: work someone took on. */
const STARTED = ['reviewed', 'sent', 'in_progress'];
const OPEN = ['new', ...STARTED];

/** Suggestions Ansvisor made on its own terms; one asked for by name stays. */
const SELF_CLOSING_SOURCES = ['system', 'manual'];

/**
 * The brand's clusters by id: `{ steady: true }`, or `{ prompts, answers,
 * named }` with 30 days of counts, oldest first. Clusters that are neither
 * have no entry.
 */
export async function loadClusterSteadiness(brandId) {
  const { data, error } = await supabaseAdmin.rpc('cluster_steadiness', { p_brand_id: brandId });
  if (error) throw new Error(error.message);
  return new Map((data || []).map((row) => [row.cluster_id, row]));
}

/** Whether AI names the brand steadily for every one of these clusters. */
export function allSteady(clusterIds, steadiness) {
  return clusterIds.length > 0 && clusterIds.every((id) => !!steadiness.get(id)?.steady);
}

const total = (counts) => counts.reduce((sum, n) => sum + n, 0);
const share = (named, answers) => (answers > 0 ? named / answers : 0);

/**
 * These clusters' unsteady prompts as one: how many, the share of answers
 * naming the brand over the last 7 and all 30 days, and by day (null for one
 * without an answer). Null when none is unsteady.
 */
export function unsteadyFigures(clusterIds, steadiness) {
  const rows = [...new Set(clusterIds)]
    .map((id) => steadiness.get(id))
    .filter((row) => row && !row.steady);
  if (!rows.length) return null;
  const byDay = (key) =>
    rows[0][key].map((_, day) => rows.reduce((sum, row) => sum + Number(row[key][day] || 0), 0));
  const answers = byDay('answers');
  const named = byDay('named');
  return {
    prompts: rows.reduce((sum, row) => sum + Number(row.prompts || 0), 0),
    week: share(total(named.slice(-7)), total(answers.slice(-7))),
    month: share(total(named), total(answers)),
    days: answers.map((n, day) => (n > 0 ? share(named[day], n) : null)),
  };
}

/**
 * What an opportunity (its stored row) says about it: `unsteady` with its
 * figures while it is open, or `steady` on one already started. Otherwise
 * nothing: a finished or dismissed one has no more to do.
 */
export function steadinessOf(row, steadiness) {
  if (!OPEN.includes(row.status)) return {};
  const clusterIds = clustersOf(row);
  const unsteady = unsteadyFigures(clusterIds, steadiness);
  if (unsteady) return { unsteady };
  return STARTED.includes(row.status) && allSteady(clusterIds, steadiness) ? { steady: true } : {};
}

/**
 * The unsteady opportunities among a filtered, ordered query, as `{ id,
 * status, stage }` in its order. Matched here rather than in the query: a
 * large brand's cluster ids are too many for one address.
 *
 * @param {(columns: string) => object} build - the list's query over these columns
 */
export async function listUnsteady(build, steadiness) {
  if (![...steadiness.values()].some((row) => !row.steady)) return [];
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(
      'id, status, cluster_id, related_cluster_ids, intent:source_data->>intent',
    ).range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return rows
    .filter((row) => steadinessOf(row, steadiness).unsteady)
    .map((row) => ({
      id: row.id,
      status: row.status,
      stage: stageOfIntent(row.intent) ?? 'none',
    }));
}

/**
 * Closes the New suggestions whose every prompt AI now names the brand for
 * steadily, and brings back the ones closed that way once it is only
 * sometimes again (days without answers alone bring nothing back).
 * Archived, not deleted: `source_data.settled` says why, and stays on one a
 * person restored, so it isn't closed over their head. Updates `existing`
 * (loadClusterOpportunities) with the new statuses.
 *
 * @returns {Promise<{ closed: number, returned: number }>}
 */
export async function settleOpportunities(brandId, existing, steadiness) {
  const counts = { closed: 0, returned: 0 };
  const candidates = existing.filter((opp) => {
    const clusterIds = clustersOf(opp);
    if (opp.status === 'new') return !opp.settledAt && allSteady(clusterIds, steadiness);
    // One archived for another reason, or merged into another, stays so.
    return opp.status === 'archived' && opp.settledAt && unsteadyFigures(clusterIds, steadiness);
  });
  for (const opp of candidates) {
    const closing = opp.status === 'new';
    const { data: row, error: readError } = await supabaseAdmin
      .from('content_opportunities')
      .select('source, brief, webhook_sent_at, source_data, updated_at')
      .eq('id', opp.id)
      .eq('brand_id', brandId)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!row) continue;
    const sourceData = row.source_data || {};
    if (closing) {
      const worked =
        row.brief || row.webhook_sent_at || Object.keys(sourceData.actions || {}).length > 0;
      if (worked || !SELF_CLOSING_SOURCES.includes(row.source ?? 'system')) continue;
      sourceData.settled = { at: new Date().toISOString() };
    } else {
      if (sourceData.mergedInto) continue;
      delete sourceData.settled;
    }
    const status = closing ? 'archived' : 'new';
    // Only as it was read: a change made meanwhile wins, and the next run looks again.
    const { data: saved, error } = await supabaseAdmin
      .from('content_opportunities')
      .update({ status, source_data: sourceData, updated_at: new Date().toISOString() })
      .eq('id', opp.id)
      .eq('status', opp.status)
      .eq('updated_at', row.updated_at)
      .select('id');
    if (error) throw new Error(error.message);
    if (!saved?.length) continue;
    opp.status = status;
    opp.settledAt = sourceData.settled?.at ?? null;
    counts[closing ? 'closed' : 'returned'] += 1;
  }
  if (counts.closed || counts.returned) {
    logger.info({ brandId, ...counts }, '[opportunities] settled by how steadily AI names them');
  }
  return counts;
}

/** What the model is told of a group AI already names the brand for sometimes. */
export function unsteadyLine(figures) {
  if (!figures) return '';
  return `\nAI engines already name the brand for this need on some days: in ${Math.round(figures.month * 100)}% of the last 30 days' answers to ${figures.prompts} of its prompts. It is close, so prefer strengthening the page that covers it over a new one.`;
}
