/**
 * Content › Opportunities and Plan in a brand's first week: a Preview, then
 * Firm (Action Center maturity plan, 10 Dec 2026, PR 5).
 *
 * A new brand has demand data at once: its prompts' estimated volumes, the
 * prompts Ansvisor suggests to it, and the citations in its first answers
 * where there are some. What it doesn't have yet is a week of answers, and
 * one day's answers are noise. So until every tracked prompt × platform has
 * answers on FIRM_ANSWER_DAYS days (brand-answer-days.js), opportunities are
 * written from demand alone, ranked by it, and marked
 * `source_data.preview`. They can be started like any other.
 *
 * Once the answers are in, the next run firms them up: each is measured on
 * its answers and scored as every opportunity is (opportunity-limits.js), its
 * mark becomes `source_data.firmed`, and the ones still open record the place
 * they moved from and to, so the page can say what changed.
 *
 * A brand that already has an opportunity ranked on answers is firm: a
 * prompt it adds later waits for answers the usual way, and its list doesn't
 * turn back into a preview.
 */

import supabaseAdmin from '../config/supabase.js';
import { FIRM_ANSWER_DAYS, loadBrandAnswerDays } from './brand-answer-days.js';
import { OPEN_OPPORTUNITY_STATUSES, scoreComponents } from './opportunity-limits.js';
import { tokens } from './page-matching.js';
import { round, weightedScore } from './priority-core.js';

/** A preview's score weights, out of 100: demand leads, as there is nothing else yet. */
export const PREVIEW_WEIGHTS = { demand: 70, earlyCitations: 20, intent: 10 };

/** Days the page says what firming up changed, after it happened. */
export const FIRMED_NOTICE_DAYS = 7;

/** Words a suggested prompt shares with a need before its demand counts for it. */
export const SUGGESTION_SHARED_WORDS = 2;

const round1 = (n) => round(n, 1);

/**
 * Whether a brand's opportunities are a preview or firm.
 *
 * @param {{ answerDays: { firm: boolean } | null, rankedOnAnswers: boolean }} input -
 *   `answerDays`: loadBrandAnswerDays, null when it couldn't be read (then
 *   firm: generation goes on as it always has); `rankedOnAnswers`: the brand
 *   has a cluster opportunity without the preview mark
 * @returns {'preview' | 'firm'}
 */
export function opportunityMaturity({ answerDays, rankedOnAnswers }) {
  return answerDays && !answerDays.firm && !rankedOnAnswers ? 'preview' : 'firm';
}

/** Whether a stored opportunity, or a row read with `preview`, is a preview. */
export function isPreview(row) {
  return !!(row?.preview ?? row?.source_data?.preview);
}

/**
 * The demand of the brand's open suggested prompts, given to the need each
 * one is about: the need in its topic (or any, for one without) whose label
 * and prompts share the most words with it, at least SUGGESTION_SHARED_WORDS.
 * A suggestion counts once.
 *
 * @param {{ id: string, topic_id: string | null, label?: string, promptTexts?: string[] }[]} clusters
 * @param {{ suggested_text: string, topic_id?: string | null, est_volume?: number | null }[]} suggestions
 * @returns {Map<string, { count: number, volume: number }>}
 */
export function suggestedDemand(clusters, suggestions) {
  const words = clusters.map((c) => ({
    cluster: c,
    words: new Set(tokens([c.label, ...(c.promptTexts || [])].filter(Boolean).join(' '))),
  }));
  const out = new Map();
  for (const s of suggestions || []) {
    const own = new Set(tokens(s.suggested_text));
    let best = null;
    let bestShared = SUGGESTION_SHARED_WORDS - 1;
    for (const { cluster, words: theirs } of words) {
      if (s.topic_id && cluster.topic_id && s.topic_id !== cluster.topic_id) continue;
      let shared = 0;
      for (const w of own) if (theirs.has(w)) shared += 1;
      if (shared > bestShared) {
        best = cluster;
        bestShared = shared;
      }
    }
    if (!best) continue;
    const entry = out.get(best.id) ?? { count: 0, volume: 0 };
    entry.count += 1;
    entry.volume += Math.max(0, Number(s.est_volume) || 0);
    out.set(best.id, entry);
  }
  return out;
}

/**
 * A preview's score components, 0–100: its prompts' demand with the
 * suggested prompts about the same need, how strongly a competitor already
 * shows in the first answers (0 with none yet), and the intent.
 *
 * @param {{ demand: number, intent: string, tested: number, topCompetitorVisibility: number }} metrics -
 *   clusterMetrics
 * @param {{ volume: number } | undefined} suggested - suggestedDemand's entry
 */
export function previewComponents(metrics, suggested) {
  const firm = scoreComponents({
    demand: metrics.demand + (suggested?.volume ?? 0),
    visibility: 0,
    competitorGap: 0,
    intent: metrics.intent,
  });
  return {
    demand: firm.demand,
    earlyCitations: metrics.tested
      ? round1(Math.min(Math.max(metrics.topCompetitorVisibility, 0), 100))
      : 0,
    intent: firm.intent,
  };
}

/** A preview's weighted total, 0–100. */
export function previewScore(components) {
  return round(weightedScore(components, PREVIEW_WEIGHTS, 100).total);
}

/**
 * What a preview opportunity carries in `source_data.preview`.
 *
 * @param {object} metrics - clusterMetrics
 * @param {{ count: number, volume: number } | undefined} suggested
 * @param {{ days: number, need: number }} answerDays
 */
export function previewMark(metrics, suggested, answerDays) {
  const components = previewComponents(metrics, suggested);
  return {
    score: previewScore(components),
    mark: {
      answerDays: answerDays.days,
      need: answerDays.need ?? FIRM_ANSWER_DAYS,
      components,
      suggestions: suggested?.count ?? 0,
    },
  };
}

/** Fields a preview leaves out: they come from answers, which it doesn't wait for. */
export const ANSWER_FIELDS = [
  'visibilityScore',
  'topCompetitorVisibility',
  'competitorGap',
  'scoreComponents',
];

/** A source_data as a preview stores it: no answer figures, and its mark. */
export function previewSource(sourceData, mark) {
  const out = { ...sourceData };
  for (const key of ANSWER_FIELDS) delete out[key];
  // Competitors seen in the first answers are early citations; none is said so by leaving it out.
  if (!out.competitorsCited?.length) delete out.competitorsCited;
  return { ...out, preview: mark };
}

/**
 * Each open opportunity's place before and after firming up: by score,
 * highest first, ties in id order, as the list sorts.
 *
 * @param {{ id: string, before: number, after: number }[]} rows
 * @returns {Map<string, { from: number, to: number }>}
 */
export function rankMoves(rows) {
  const order = (key) =>
    [...rows]
      .sort((a, b) => b[key] - a[key] || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((r) => r.id);
  const before = order('before');
  const after = order('after');
  return new Map(
    rows.map((r) => [r.id, { from: before.indexOf(r.id) + 1, to: after.indexOf(r.id) + 1 }]),
  );
}

/**
 * A preview's source_data once its answers are in: the answer figures as
 * generation writes them, no preview mark, and what firming up did.
 *
 * @param {object} sourceData - the stored one
 * @param {{ metrics: object, components: object }} measured - measure()
 * @param {{ at: string, answerDays: number, move?: { from: number, to: number } }} firmed
 */
export function firmedSource(sourceData, { metrics, components }, { at, answerDays, move }) {
  const { preview: _preview, ...rest } = sourceData || {};
  return {
    ...rest,
    visibilityScore: metrics.visibility,
    topCompetitorVisibility: metrics.topCompetitorVisibility,
    competitorGap: metrics.competitorGap,
    competitorsCited: metrics.competitorsCited,
    scoreComponents: components,
    firmed: {
      at,
      answerDays,
      ...(move ? { from: move.from, to: move.to } : {}),
      prompts: metrics.tested,
      seen: metrics.seen ?? 0,
      ...(metrics.competitorsCited?.[0] ? { competitor: metrics.competitorsCited[0] } : {}),
    },
  };
}

/** A brand's preview opportunities, every status, with what firming them up needs. */
async function loadPreviewRows(brandId) {
  const { data, error } = await supabaseAdmin
    .from('content_opportunities')
    .select('id, status, cluster_id, related_cluster_ids, opportunity_score, source_data')
    .eq('brand_id', brandId)
    .not('source_data->preview', 'is', null)
    .order('id');
  if (error) throw new Error(error.message);
  return data || [];
}

/**
 * Firms up a brand's preview opportunities once its answers are in:
 * each is measured and scored on them (`measure(clusterIds)`, as generation
 * does), and the open ones record their place before and after.
 *
 * @param {string} brandId
 * @param {{ measure: (ids: string[]) => { metrics: object, components: object, score: number }, answerDays: { days: number }, now?: number }} opts
 * @returns {Promise<number>} how many were firmed up
 */
export async function firmUpPreviews(brandId, { measure, answerDays, now = Date.now() }) {
  const rows = await loadPreviewRows(brandId);
  if (!rows.length) return 0;
  const at = new Date(now).toISOString();
  const measured = rows.map((row) => {
    const ids = [row.cluster_id, ...(row.related_cluster_ids || [])].filter(Boolean);
    return { row, m: measure(ids) };
  });
  const moves = rankMoves(
    measured
      .filter(({ row }) => OPEN_OPPORTUNITY_STATUSES.includes(row.status))
      .map(({ row, m }) => ({
        id: row.id,
        before: Number(row.opportunity_score) || 0,
        after: m.score,
      })),
  );
  for (const { row, m } of measured) {
    const { error } = await supabaseAdmin
      .from('content_opportunities')
      .update({
        opportunity_score: m.score,
        source_data: firmedSource(row.source_data, m, {
          at,
          answerDays: answerDays.days,
          move: moves.get(row.id),
        }),
        updated_at: at,
      })
      .eq('id', row.id)
      .eq('brand_id', brandId);
    if (error) throw new Error(error.message);
  }
  return rows.length;
}

/**
 * What the Opportunities and Plan pages say about the brand's ranking.
 *
 * - `preview`: some opportunities are still a preview; `days` of `need`.
 * - `firm`: firming up happened in the last FIRMED_NOTICE_DAYS; `moves` are
 *   the open ones whose place changed, the biggest move first.
 * - null: nothing to say (a brand ranked on answers from the start).
 *
 * @param {{
 *   previews: number,
 *   answerDays: { days: number, need: number } | null,
 *   firmed: { id: string, title: string, firmed: { at: string, from?: number, to?: number, prompts?: number, seen?: number, competitor?: string } }[],
 *   now?: number,
 * }} input - `previews`: how many listed opportunities are a preview; `firmed`:
 *   the ones firmed up lately
 */
export function maturityNotice({ previews, answerDays, firmed, now = Date.now() }) {
  if (previews > 0) {
    return {
      state: 'preview',
      days: Math.min(answerDays?.days ?? 0, answerDays?.need ?? FIRM_ANSWER_DAYS),
      need: answerDays?.need ?? FIRM_ANSWER_DAYS,
    };
  }
  const recent = (firmed || []).filter(
    (r) => now - Date.parse(r.firmed?.at) < FIRMED_NOTICE_DAYS * 86_400_000,
  );
  if (!recent.length) return null;
  const moves = recent
    .filter((r) => Number.isInteger(r.firmed.from) && r.firmed.from !== r.firmed.to)
    .map((r) => ({
      id: r.id,
      title: r.title,
      from: r.firmed.from,
      to: r.firmed.to,
      prompts: r.firmed.prompts ?? 0,
      seen: r.firmed.seen ?? 0,
      competitor: r.firmed.competitor ?? null,
    }))
    .sort((a, b) => Math.abs(b.from - b.to) - Math.abs(a.from - a.to) || a.from - b.from);
  const at = recent.map((r) => r.firmed.at).sort()[0];
  return { state: 'firm', need: FIRM_ANSWER_DAYS, firmedAt: at, moves };
}

/** Firmed-up opportunities a notice names at most. */
const FIRMED_READ = 200;

/**
 * A brand's maturityNotice, read now: its previews still listed, and the
 * ones firmed up lately. The answer days are read only while there are
 * previews.
 *
 * @param {string} brandId - a brand the caller has already checked access to
 */
export async function loadOpportunityMaturity(brandId, { now = Date.now() } = {}) {
  const since = new Date(now - FIRMED_NOTICE_DAYS * 86_400_000).toISOString();
  const [previews, firmed] = await Promise.all([
    supabaseAdmin
      .from('content_opportunities')
      .select('id', { count: 'exact', head: true })
      .eq('brand_id', brandId)
      .neq('status', 'archived')
      .not('source_data->preview', 'is', null),
    supabaseAdmin
      .from('content_opportunities')
      .select('id, title, firmed:source_data->firmed')
      .eq('brand_id', brandId)
      .neq('status', 'archived')
      .gte('source_data->firmed->>at', since)
      .order('id')
      .limit(FIRMED_READ),
  ]);
  if (previews.error) throw new Error(previews.error.message);
  if (firmed.error) throw new Error(firmed.error.message);
  const count = previews.count ?? 0;
  const answerDays = count > 0 ? await loadBrandAnswerDays(brandId, { now }) : null;
  return maturityNotice({ previews: count, answerDays, firmed: firmed.data || [], now });
}
