'use server';

import { revalidatePath } from 'next/cache';
import { NOTE_COLUMNS, parseBrandNotes } from '@/lib/brand-notes';
import { readGaCurrency } from '@/lib/ga-currency';
import { createClient } from '@/lib/supabase/server';
import { isManager } from '@/lib/session-role';
import { computeAiVisibilityScore } from '@/lib/visibility-score';
import { REPORT_TEMPLATE_TITLES } from '@/lib/reports/template-titles';
import type { Json } from '@/types/supabase';
import { API_BASE_URL } from '@/config/api';
import {
  getInsightsSummary,
  getShareOfVoiceData,
  getCompetitorComparison,
  getSamePromptComparison,
  getVisibilityRateTrend,
  getVisibilityRateKpi,
  getTrackedPromptsKpi,
  type InsightsSummary,
  type CompetitorComparisonEntry,
  type SoVByPlatform,
  type VisibilityTrendPoint,
} from '@/lib/actions/tracking';
import { getCitationsOverview, type CitationsSourceBreakdown } from '@/lib/actions/citations';
import { getShoppingKpis } from '@/lib/actions/shopping';
import { getTrafficAiPipeline, type TrafficAiPipeline } from '@/lib/actions/traffic';
import { readBrandGoal } from '@/lib/visibility-goal-read';
import type { GoalView } from '@/lib/visibility-goal';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { hasFeature } from '@/config/plans';
import { type SourceCategory } from '@/lib/citations/classify';
import { auditSnapshotFrom, type AuditSnapshotRow } from '@/lib/reports/audit-score';
import { readEarlierPageAudits } from '@/lib/audit/page-trend';
import type { ScoreRange } from '@/lib/audit/score-range';
import type { DayWindow } from '@/lib/insights-windows';
import { wholeDayPeriod } from '@/lib/reports/period';
import {
  promptListChanged,
  summarySnapshot,
  topicChange,
  withSamePromptChanges,
  type ReportPromptComparison,
} from '@/lib/reports/same-prompts';
import { markdownToPlainText } from '@/lib/markdown-plain';
import { countTrafficLogs, scanTrafficLogs } from '@/lib/traffic-scan';
import { LOW_SAMPLE_VISITS } from '@/lib/traffic-change';
import {
  getReportTemplate,
  ALL_REPORT_SECTIONS,
  type ReportSection,
  type ReportTemplateId,
} from '@/lib/reports/templates';
import { gatherSection } from '@/lib/reports/gather';
import { aiRevenueSection, revenueDays, type ReportAiRevenue } from '@/lib/reports/ai-revenue';
import { onePage } from '@/lib/reports/board';
import {
  REPORT_COMMENT_COLUMNS,
  REPORT_COMMENT_MAX,
  cleanReportComment,
  commentLength,
  reportCommentOf,
  type ReportComment,
} from '@/lib/reports/comment';
import { TrialClosedError, trialFilesClosed } from '@/lib/account-trial-room';
import { assertWritable } from '@/lib/subscription-guard';

/**
 * Simple Reports MVP — generate, list and delete immutable report snapshots.
 *
 * `createReport` gathers the brand's metrics for the chosen period through the
 * existing analytics actions, asks the server for a 1-2 paragraph AI executive
 * summary, and saves everything as one JSONB payload in the `reports` table
 * (migration 00023). The detail page renders purely from that saved payload —
 * a report never changes after generation.
 */

// ─── Payload shape (what reports.payload stores) ─────────────────────────────

export interface ReportTopDomain {
  domain: string;
  category: SourceCategory;
  totalCitations: number;
  resultsCiting: number;
  usagePct: number;
}

export interface ReportPromptPerf {
  text: string;
  /** Average 0-100 intensity score over all runs — kept for older payloads. */
  avgVisibility: number;
  /**
   * Share of runs where the brand was mentioned or cited, as a percentage
   * (#562 semantics). Absent on reports generated before this shipped.
   */
  visibilityRate?: number;
  /** AI Visibility Score (0-100). Absent on reports generated before it shipped. */
  score?: number;
  totalMentions: number;
  runs: number;
}

export interface ReportFanoutQuery {
  query: string;
  engines: string[];
  timesSearched: number;
}

/**
 * How much each engine fanned out, beside the top-ten table.
 *
 * That table ranks by how many answers ran the identical string, which favours
 * engines that reuse their phrasing — an engine can search the most and place
 * in the top ten the least. These two numbers separate variety from volume so
 * the table is not read as the whole picture.
 */
export interface ReportFanoutEngine {
  /** Platform slug as stored on the result (UI maps to a label). */
  engine: string;
  distinctQueries: number;
  answersWithFanout: number;
}

/** One concrete brand mention: which prompt, where, and the passage (#429). */
export interface ReportMentionEvidence {
  promptText: string;
  /** Platform slug as stored on the result (UI maps to a label). */
  platform: string;
  date: string;
  mentionCount: number;
  /** Short passage of the answer around the brand mention. */
  excerpt: string;
}

/** One concrete cited URL and the prompts whose answers cited it (#429). */
export interface ReportCitationEvidence {
  url: string;
  domain: string;
  title: string;
  totalCitations: number;
  /** Up to a few tracked prompts whose answers cited this URL. */
  sourcedPrompts: string[];
}

export interface ReportTopicPerf {
  name: string;
  /** Average 0-100 intensity score over all runs — kept for older payloads. */
  avgVisibility: number;
  /**
   * Share of the topic's runs where the brand was mentioned or cited, as a
   * percentage (#562 semantics). Absent on reports generated before this
   * shipped.
   */
  visibilityRate?: number;
  /** AI Visibility Score (0-100). Absent on reports generated before it shipped. */
  score?: number;
  /**
   * Points change vs the previous window of equal length; null when no prior
   * data. Score points on payloads carrying `score`, visibility-rate points
   * on `visibilityRate`-era ones, raw-score points on the oldest.
   */
  change: number | null;
  results: number;
}

export interface ReportAiTraffic {
  totalVisits: number;
  /**
   * Percent change vs the previous window, or null: no visits before, or too
   * few on either side for a % to mean anything (see changeNote).
   */
  change: number | null;
  /**
   * Why there's no %, as the AI Traffic page says it (AT-003): 'new' — visits
   * now and none before; 'lowSample' — fewer than 30 visits in this period
   * or the one before. Absent on reports created before it.
   */
  changeNote?: 'new' | 'lowSample';
  platformBreakdown: { platform: string; visits: number }[];
  topPages: { url: string; visits: number }[];
}

/**
 * HubSpot's AI-sourced contacts, deals and revenue in the period (#2140),
 * as AI Traffic's pipeline section reads them (brand_ai_pipeline, 00520):
 * the totals, the top engines and pages, and HubSpot's own AI Referrals.
 */
export interface ReportAiPipeline {
  currency: string | null;
  totals: TrafficAiPipeline['totals'];
  byEngine: TrafficAiPipeline['byEngine'];
  byPage: TrafficAiPipeline['byPage'];
  hubspotNative: TrafficAiPipeline['hubspotNative'];
  /** When HubSpot was last read, as of the report. */
  syncedAt: string | null;
}

/** Engines and pages a report keeps. */
const PIPELINE_ROWS = 5;

/**
 * The pipeline for the report's period, or null when the brand has nothing
 * to read: HubSpot not connected, marking contacts off, or not read yet.
 */
async function getPipelineSnapshot(
  brandId: string,
  dateFrom: string,
  dateTo: string,
): Promise<ReportAiPipeline | null> {
  const pipeline = await getTrafficAiPipeline(brandId, { dateFrom, dateTo });
  if (!pipeline?.connected || !pipeline.contactsConsent || !pipeline.syncedAt) return null;
  return {
    currency: pipeline.currency,
    totals: pipeline.totals,
    byEngine: pipeline.byEngine.slice(0, PIPELINE_ROWS),
    byPage: pipeline.byPage.slice(0, PIPELINE_ROWS),
    hubspotNative: pipeline.hubspotNative,
    syncedAt: pipeline.syncedAt,
  };
}

export interface ReportShoppingVisibility {
  /** Own share of all shopping cards in the window, as a percentage. */
  shoppingSovPct: number;
  /** Points change vs the previous window; null when no prior shopping data. */
  sovChange: number | null;
  productsSurfaced: number;
  /** Share of tracked answers that produced shopping cards, as a percentage. */
  cardRatePct: number;
  topMerchant: string | null;
}

export interface ReportAuditScore {
  url: string;
  /** 0–100 points when `scale` is 100; on older reports, the 0–1 score rounded to one decimal. */
  totalScore: number | null;
  /**
   * The same page's audit before, for the change; null when it is the page's
   * first. On older reports (no `scale`), the brand's audit before, which
   * could be another page's.
   */
  previousScore: number | null;
  auditedAt: string;
  /** 100 on reports saved since the scores are 0–100 points. Absent on older reports. */
  scale?: 100;
  /**
   * The score's range ("64 ± 2"), from the page's last complete audits up to
   * this one, as Site Audit works it out: null with fewer than 3. Absent on
   * reports saved before it.
   */
  range?: ScoreRange | null;
}

/** Prompt-level Visibility Rate KPI (#492) — mirrors the Insights dashboard's headline metric. */
export interface ReportVisibilityRate {
  /** Distinct prompts the brand appeared in (the rate's numerator). */
  visiblePrompts: number;
  /** Distinct tracked prompts that produced results in the window (shared denominator). */
  promptCount: number;
  /** visiblePrompts / promptCount as a percentage, one decimal place (coverage). */
  ratePct: number;
  /**
   * AI Visibility Score (0-100): 0.6×mention rate + 0.25×citation rate +
   * 0.15×position factor over the window's answers. Absent on reports
   * generated before the score shipped.
   */
  score?: number | null;
  mentionAnswers?: number;
  citationAnswers?: number;
  positionFactor?: number | null;
}

/**
 * All metric fields are optional: a template only gathers its own sections
 * (see lib/reports/templates.ts), and the detail page + PDF render purely by
 * field presence. Reports generated before a field shipped simply don't have
 * it — the payload is immutable.
 */
export interface ReportPayload {
  brandName: string;
  /** AI-generated executive summary (plain prose). */
  summaryText: string;
  /**
   * Sections that were asked for but could not be gathered, even on a second
   * try. A report is generated without them rather than not at all. The
   * report itself never names them (RP-06): only an Admin sees a quiet note
   * on its page, outside what the PDF draws.
   */
  missingSections?: ReportSection[];
  /**
   * Set when staff had turned the brand's sentiment analysis off (00622): the
   * page and the PDF show no Positive Sentiment, and the summary is written
   * without it. Absent on every other report.
   */
  sentimentOff?: true;
  /**
   * The prompts every change is measured on: those answered in both periods,
   * as on Overview. Absent on reports generated before it shipped, whose
   * changes compare every prompt.
   */
  promptComparison?: ReportPromptComparison;
  insights?: InsightsSummary;
  /** Prompt-level Visibility Rate — leads the KPI row (#492); absent on reports generated before this shipped. */
  visibilityRate?: ReportVisibilityRate;
  /** Daily visibility trend over the report period. */
  visibilityTrend?: VisibilityTrendPoint[];
  /** The brand's goal with a date, as it stood on the period's last day (#4235). */
  goal?: GoalView;
  /** The team's own notes on the period's days, oldest first (#4234); never who wrote them. */
  notes?: ReportNote[];
  /** Best/worst performing prompts in the period. */
  promptPerformance?: {
    best: ReportPromptPerf[];
    worst: ReportPromptPerf[];
  };
  /** The top mentioning answers, with the passage around the mention (#429). */
  mentionEvidence?: ReportMentionEvidence[];
  /** The top cited URLs with the prompts whose answers cited them (#429). */
  citationEvidence?: ReportCitationEvidence[];
  /** Most-run observed fan-out sub-queries in the period. */
  queryFanout?: ReportFanoutQuery[];
  /** Per-engine fan-out coverage; absent on reports generated before it shipped. */
  queryFanoutEngines?: ReportFanoutEngine[];
  /** Per-topic visibility with deltas vs the previous window. */
  topicPerformance?: ReportTopicPerf[];
  /** Real AI-referred visits in the period. */
  aiTraffic?: ReportAiTraffic;
  /**
   * What AI visits bought (Google Analytics), growth plan item 17: only for a
   * brand whose Analytics records purchases from AI.
   */
  aiRevenue?: ReportAiRevenue;
  /** HubSpot's AI-sourced pipeline (#2140): only for a brand with HubSpot read. */
  aiPipeline?: ReportAiPipeline;
  /** Shopping card presence (only gathered when the brand's shopping mode is on). */
  shoppingVisibility?: ReportShoppingVisibility;
  /** Latest completed Site Audit as of the period end. */
  auditScore?: ReportAuditScore;
  shareOfVoice?: {
    overallSov: number;
    overallSovChange: number | null;
    byPlatform: SoVByPlatform[];
  };
  /** Own brand + competitors, as returned by getCompetitorComparison. */
  competitors?: CompetitorComparisonEntry[];
  citations?: {
    totals: {
      domains: number;
      urls: number;
      citations: number;
      results: number;
      avgCitationsPerResult: number;
    };
    sourceTypeBreakdown: CitationsSourceBreakdown[];
    topDomains: ReportTopDomain[];
  };
}

/** A note of the team's in a report (#4234). */
export interface ReportNote {
  day: string;
  title: string;
  body: string;
}

export interface ReportListItem {
  id: string;
  brandId: string;
  title: string;
  template: string;
  dateFrom: string;
  dateTo: string;
  createdAt: string;
}

export interface Report extends ReportListItem {
  payload: ReportPayload;
  /** The team's own comment, beside the snapshot (#4266). */
  comment?: ReportComment | null;
}

/** How many citation domains a report keeps (the table is capped, by design). */
const REPORT_TOP_DOMAINS = 10;
/** Notes a report prints, at most. */
const REPORT_NOTES = 50;

/** How many best/worst prompts a report keeps. */
const REPORT_PROMPT_COUNT = 5;

/**
 * Best/worst prompts by prompt-level Visibility Rate WITHIN the report period
 * — the share of runs the brand actually appeared in, not an average score
 * that zero-visibility runs dilute into misleading single digits (#562).
 * getPromptVisibilitySummaries anchors its window to "now", which lies for
 * custom historical ranges — so reports aggregate over [dateFrom, dateTo]
 * directly (same shape: exclude chatgpt-shopping, one row per run).
 */
interface PromptPerfRow {
  prompt_text: string | null;
  runs: number;
  visible_runs: number;
  mention_answers: number;
  citation_answers: number;
  total_mentions: number;
  sum_visibility: number;
  pos_sum: number;
  pos_n: number;
}

async function getPromptPerformance(
  brandId: string,
  dateFrom: string,
  dateTo: string,
): Promise<{ best: ReportPromptPerf[]; worst: ReportPromptPerf[] }> {
  const supabase = await createClient();

  const { data, error } = await supabase.rpc('report_prompt_performance', {
    p_brand_id: brandId,
    p_date_from: dateFrom,
    p_date_to: dateTo,
  });
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as unknown as PromptPerfRow[];

  const ranked = rows
    .filter((r) => r.runs > 0)
    .map((r) => ({
      text: r.prompt_text ?? '',
      avgVisibility: Math.round((r.sum_visibility / r.runs) * 10) / 10,
      visibilityRate: Math.round((r.visible_runs / r.runs) * 1000) / 10,
      // AI Visibility Score over this prompt's answers — same blend as the
      // All Prompts column, so a prompt reads identically in a report.
      score:
        computeAiVisibilityScore({
          answers: r.runs,
          mentionAnswers: r.mention_answers,
          citationAnswers: r.citation_answers,
          positionFactor: r.pos_n > 0 ? r.pos_sum / r.pos_n : null,
        }) ?? 0,
      totalMentions: r.total_mentions,
      runs: r.runs,
    }))
    .filter((p) => p.text)
    .sort((a, b) => b.score - a.score || b.totalMentions - a.totalMentions);

  const best = ranked.slice(0, REPORT_PROMPT_COUNT);
  // Worst come from the remaining pool so a short prompt list doesn't show
  // the same prompt in both columns.
  const worst = ranked.slice(REPORT_PROMPT_COUNT).slice(-REPORT_PROMPT_COUNT).reverse();
  return { best, worst };
}

/** How many fan-out sub-queries a report keeps. */
const REPORT_FANOUT_COUNT = 10;

/**
 * Top observed fan-out sub-queries WITHIN the report period. Mirrors the
 * aggregation in fanout.ts (dedupe per answer, whitespace/case-normalized
 * grouping) but bounded to [dateFrom, dateTo] instead of a rolling window
 * anchored to "now", which would lie for historical custom ranges.
 */
interface FanoutRow {
  query: string;
  engines: string[] | null;
  times_searched: number;
}

interface FanoutEngineRow {
  engine: string;
  distinct_queries: number;
  answers_with_fanout: number;
}

async function getFanoutSnapshot(
  brandId: string,
  dateFrom: string,
  dateTo: string,
): Promise<{ queries: ReportFanoutQuery[]; engines: ReportFanoutEngine[] }> {
  const supabase = await createClient();

  // The ranking and the coverage read the same rows for the same window, so
  // they go together and either both land or neither does.
  const [topRes, engineRes] = await Promise.all([
    supabase.rpc('report_query_fanout', {
      p_brand_id: brandId,
      p_date_from: dateFrom,
      p_date_to: dateTo,
      p_limit: REPORT_FANOUT_COUNT,
    }),
    supabase.rpc('report_query_fanout_engines', {
      p_brand_id: brandId,
      p_date_from: dateFrom,
      p_date_to: dateTo,
    }),
  ]);
  if (topRes.error) throw new Error(topRes.error.message);
  if (engineRes.error) throw new Error(engineRes.error.message);

  return {
    queries: ((topRes.data ?? []) as unknown as FanoutRow[]).map((r) => ({
      query: r.query,
      engines: r.engines ?? [],
      timesSearched: r.times_searched,
    })),
    engines: ((engineRes.data ?? []) as unknown as FanoutEngineRow[]).map((r) => ({
      engine: r.engine,
      distinctQueries: r.distinct_queries,
      answersWithFanout: r.answers_with_fanout,
    })),
  };
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** The window of equal length immediately before [dateFrom, dateTo] — every
 *  report delta (US-1.4) compares against this. */
function previousWindow(dateFrom: string, dateTo: string): { from: string; to: string } {
  const from = new Date(dateFrom).getTime();
  const to = new Date(dateTo).getTime();
  return { from: new Date(from - (to - from)).toISOString(), to: dateFrom };
}

/** How many topics a report keeps. */
const REPORT_TOPIC_COUNT = 8;

/**
 * Per-topic Visibility Rate WITHIN the report period, with a rate-points delta
 * vs the previous window (#562 — an all-runs average score lets zero-visibility
 * runs dilute a well-covered topic). Same two-step pattern as
 * getPromptPerformance: one paged prompt_results scan spanning both windows,
 * then resolve topic names.
 */
interface TopicPerfRow {
  topic_id: string | null;
  topic_name: string | null;
  runs: number;
  visible_runs: number;
  mention_answers: number;
  citation_answers: number;
  sum_visibility: number;
  pos_sum: number;
  pos_n: number;
  prev_runs: number;
  prev_visible_runs: number;
  prev_mention_answers: number;
  prev_citation_answers: number;
  prev_pos_sum: number;
  prev_pos_n: number;
}

async function getTopicPerformance(
  brandId: string,
  range: { dateFrom: string; dateTo: string; days: DayWindow },
  onSamePrompts: boolean,
): Promise<ReportTopicPerf[]> {
  const { dateFrom, dateTo } = range;
  const supabase = await createClient();
  const prev = previousWindow(dateFrom, dateTo);

  const { data, error } = await supabase.rpc('report_topic_performance', {
    p_brand_id: brandId,
    p_date_from: dateFrom,
    p_date_to: dateTo,
    p_prev_from: prev.from,
  });
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as unknown as TopicPerfRow[];

  const topics = rows
    .filter((r) => r.runs > 0 && r.topic_name)
    .map((r) => {
      // AI Visibility Score over the topic's answers, per window — same
      // blend as the Topics page so the two surfaces agree.
      const score =
        computeAiVisibilityScore({
          answers: r.runs,
          mentionAnswers: r.mention_answers,
          citationAnswers: r.citation_answers,
          positionFactor: r.pos_n > 0 ? r.pos_sum / r.pos_n : null,
        }) ?? 0;
      const prevScore =
        r.prev_runs > 0
          ? (computeAiVisibilityScore({
              answers: r.prev_runs,
              mentionAnswers: r.prev_mention_answers,
              citationAnswers: r.prev_citation_answers,
              positionFactor: r.prev_pos_n > 0 ? r.prev_pos_sum / r.prev_pos_n : null,
            }) ?? 0)
          : null;
      return {
        id: r.topic_id,
        name: r.topic_name!,
        avgVisibility: round1(r.sum_visibility / r.runs),
        visibilityRate: Math.round((r.visible_runs / r.runs) * 1000) / 10,
        score,
        change: prevScore === null ? null : round1(score - prevScore),
        results: r.runs,
      };
    })
    .sort((a, b) => b.results - a.results || b.score - a.score)
    .slice(0, REPORT_TOPIC_COUNT);

  // The prompt list changed: a topic's change counts only its prompts
  // answered in both periods. A topic whose read fails shows no change rather
  // than one the new prompts made.
  return Promise.all(
    topics.map(async ({ id, ...topic }) => {
      if (!onSamePrompts) return topic;
      const same = id
        ? await getSamePromptComparison(brandId, { ...range, topicId: id }).catch((err) => {
            console.error(`[reports] a topic's same-prompt change failed (brand ${brandId})`, err);
            return null;
          })
        : null;
      return { ...topic, change: topicChange(same) };
    }),
  );
}

/**
 * Real AI-referred visits WITHIN the report period, with a percent delta vs
 * the previous window. Windowed here (getTrafficSummary anchors to "now").
 */
async function getTrafficSnapshot(
  brandId: string,
  dateFrom: string,
  dateTo: string,
): Promise<ReportAiTraffic> {
  const supabase = await createClient();
  const prev = previousWindow(dateFrom, dateTo);

  // Visits, not pageviews: a row whose visit_of is null starts one (00172),
  // as the AI Traffic page counts them. The totals by count, which no row
  // cap touches, and the breakdowns by paging through the period: one plain
  // select stopped at PostgREST's 1,000 rows.
  const period = { from: dateFrom, to: dateTo, toInclusive: true };
  const cur: Record<string, unknown>[] = [];
  const [totalVisits, prevVisits] = await Promise.all([
    countTrafficLogs(supabase, brandId, period),
    countTrafficLogs(supabase, brandId, { from: prev.from, to: prev.to }),
    scanTrafficLogs(supabase, brandId, { ...period, columns: 'source_platform, url' }, (row) =>
      cur.push(row),
    ),
  ]);

  const byPlatform = new Map<string, number>();
  const byPage = new Map<string, number>();
  for (const r of cur) {
    const p = (r.source_platform as string) || 'unknown';
    byPlatform.set(p, (byPlatform.get(p) ?? 0) + 1);
    const u = (r.url as string) || '';
    if (u) byPage.set(u, (byPage.get(u) ?? 0) + 1);
  }

  // A % on a handful of visits says more about chance than about a trend:
  // 1,250 visits against 2 the week before read "+62400%". As on the AI
  // Traffic page, a % only when both periods have LOW_SAMPLE_VISITS.
  const lowSample = totalVisits < LOW_SAMPLE_VISITS || prevVisits < LOW_SAMPLE_VISITS;
  const changeNote: ReportAiTraffic['changeNote'] =
    prevVisits === 0 ? (totalVisits > 0 ? 'new' : undefined) : lowSample ? 'lowSample' : undefined;

  return {
    totalVisits,
    change:
      prevVisits > 0 && !lowSample ? round1(((totalVisits - prevVisits) / prevVisits) * 100) : null,
    ...(changeNote ? { changeNote } : {}),
    platformBreakdown: [...byPlatform.entries()]
      .map(([platform, visits]) => ({ platform, visits }))
      .sort((a, b) => b.visits - a.visits)
      .slice(0, 5),
    topPages: [...byPage.entries()]
      .map(([url, visits]) => ({ url, visits }))
      .sort((a, b) => b.visits - a.visits)
      .slice(0, 5),
  };
}

/**
 * What AI visits bought in the period and the one before (growth plan item
 * 17), from Google Analytics' daily rows as AI Traffic sums them
 * (ga_traffic_totals). Null without Analytics data, or with no purchases
 * from AI in either period: the section is left out.
 */
async function getRevenueSnapshot(
  brandId: string,
  dateFrom: string,
  dateTo: string,
): Promise<ReportAiRevenue | null> {
  const supabase = await createClient();
  const { data: seen, error: seenError } = await supabase
    .from('ga_ai_traffic_stats')
    .select('id')
    .eq('brand_id', brandId)
    .limit(1);
  if (seenError) throw new Error(seenError.message);
  if (!seen?.length) return null;
  const days = revenueDays(dateFrom, dateTo);
  const totals = async (window: { since: string; until: string }) => {
    const { data, error } = await supabase
      .rpc('ga_traffic_totals', {
        p_brand_id: brandId,
        p_since: window.since,
        p_until: window.until,
      })
      .single();
    if (error) throw new Error(error.message);
    const row = data as { ai_revenue?: number | null; ai_sessions?: number | null } | null;
    return { revenue: Number(row?.ai_revenue) || 0, sessions: Number(row?.ai_sessions) || 0 };
  };
  const [current, previous] = await Promise.all([totals(days.current), totals(days.previous)]);
  return aiRevenueSection(current, previous, await readGaCurrency(supabase, brandId));
}

/**
 * Shopping card presence WITHIN the report period (reuses getShoppingKpis
 * with an explicit window), plus a points delta on shopping SoV vs the
 * previous window. Callers gate on the brand's shopping mode.
 */
async function getShoppingSnapshot(
  brandId: string,
  dateFrom: string,
  dateTo: string,
): Promise<ReportShoppingVisibility> {
  const prev = previousWindow(dateFrom, dateTo);
  const [cur, prior] = await Promise.all([
    getShoppingKpis(brandId, { datePreset: 'all', dateFrom, dateTo }),
    getShoppingKpis(brandId, { datePreset: 'all', dateFrom: prev.from, dateTo: prev.to }),
  ]);

  const sovPct = round1(cur.shoppingSov * 100);
  const priorHasData = prior.shoppingCardRateSampleSize > 0;
  return {
    shoppingSovPct: sovPct,
    sovChange: priorHasData ? round1(sovPct - prior.shoppingSov * 100) : null,
    productsSurfaced: cur.productsSurfaced,
    cardRatePct: round1(cur.shoppingCardRate * 100),
    topMerchant: cur.topMerchant?.domain ?? null,
  };
}

/**
 * Latest completed Site Audit as of the period end, with the score of the
 * same page's audit before it for the change, both on the 0–100 scale the
 * audit report shows, and the score's range from that page's audits up to
 * it. Audits aren't period-bound like the other metrics, so "as of dateTo"
 * keeps historical reports honest. A partial audit (its AI-judged signals
 * didn't run) is never compared, so it's left out.
 */
async function getAuditSnapshot(brandId: string, dateTo: string): Promise<ReportAuditScore | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('site_audits')
    .select('url, final_url, total_score, created_at')
    .eq('brand_id', brandId)
    .eq('status', 'completed')
    .eq('partial', false)
    .lte('created_at', dateTo)
    .order('created_at', { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message);
  const latest = (data?.[0] ?? null) as AuditSnapshotRow | null;
  if (!latest) return null;
  // The page's own audits before it, however many of the brand's came between.
  const earlier = await readEarlierPageAudits(supabase, brandId, latest);
  return auditSnapshotFrom([latest, ...earlier]);
}

/** The team's notes on the report's days, oldest first, without who wrote them. */
async function getNotesSnapshot(
  brandId: string,
  dateFrom: string,
  dateTo: string,
): Promise<ReportNote[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('brand_notes')
    .select(NOTE_COLUMNS)
    .eq('brand_id', brandId)
    .gte('day', dateFrom.slice(0, 10))
    .lte('day', dateTo.slice(0, 10))
    .order('day', { ascending: true })
    .limit(REPORT_NOTES);
  if (error) throw new Error(error.message);
  return parseBrandNotes(data).map(({ day, title, body }) => ({ day, title, body }));
}

/**
 * Visibility Rate KPI for the report snapshot (#492) — same shape and
 * denominator as the Insights dashboard's headline metric, so a report's KPI
 * row matches what the Insights page shows for the identical date range.
 */
async function getReportVisibilityRate(
  brandId: string,
  range: { dateFrom: string; dateTo: string; days: DayWindow },
): Promise<ReportVisibilityRate> {
  const supabase = await createClient();
  const [rate, tracked, visRes] = await Promise.all([
    getVisibilityRateKpi(brandId, range),
    getTrackedPromptsKpi(brandId, range),
    supabase.rpc('ai_visibility_aggregates_daily', {
      p_brand_id: brandId,
      p_day_from: range.days.dayFrom,
      p_day_to: range.days.dayTo,
    }),
  ]);
  if (visRes.error) throw new Error(visRes.error.message);
  const promptCount = tracked.activeInPeriod;
  const vis = (visRes.data ?? {}) as {
    answers?: number;
    mention_answers?: number;
    citation_answers?: number;
    position_factor?: number | null;
  };
  const answers = Number(vis.answers ?? 0);
  const mentionAnswers = Number(vis.mention_answers ?? 0);
  const citationAnswers = Number(vis.citation_answers ?? 0);
  const positionFactor = vis.position_factor ?? null;
  return {
    visiblePrompts: rate.visiblePrompts,
    promptCount,
    ratePct: promptCount > 0 ? Math.round((rate.visiblePrompts / promptCount) * 1000) / 10 : 0,
    score: computeAiVisibilityScore({ answers, mentionAnswers, citationAnswers, positionFactor }),
    mentionAnswers,
    citationAnswers,
    positionFactor,
  };
}

/** How many evidence rows a report keeps per evidence section (#429). */
const REPORT_EVIDENCE_COUNT = 10;
/** How many sourcing prompts each cited URL lists. */
const EVIDENCE_PROMPTS_PER_URL = 3;

/**
 * The passage of an answer around the first brand mention — the "how was I
 * mentioned" a KPI total can't convey. Falls back to the answer's opening
 * when the mention came via a domain rather than the brand name.
 */
function mentionExcerpt(response: string, brandName: string): string {
  const clean = markdownToPlainText(response);
  const idx = clean.toLowerCase().indexOf(brandName.toLowerCase());
  if (idx === -1) {
    return clean.length > 180 ? `${clean.slice(0, 180).trimEnd()}…` : clean;
  }
  const start = Math.max(0, idx - 60);
  const end = Math.min(clean.length, idx + brandName.length + 140);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return `${prefix}${clean.slice(start, end).trim()}${suffix}`;
}

/**
 * Top mentioning answers in the window (#429): prompt, platform, date and the
 * passage around the mention. Server-side ORDER BY + LIMIT — no scan needed.
 */
async function getMentionEvidence(
  brandId: string,
  brandName: string,
  dateFrom: string,
  dateTo: string,
): Promise<ReportMentionEvidence[]> {
  const supabase = await createClient();

  const { data: rows } = await supabase
    .from('prompt_results')
    .select('prompt_id, platform, created_at, mention_count, response')
    .eq('brand_id', brandId)
    .neq('platform', 'chatgpt-shopping')
    .gt('mention_count', 0)
    .gte('created_at', dateFrom)
    .lte('created_at', dateTo)
    .order('mention_count', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(REPORT_EVIDENCE_COUNT);

  const results = (rows ?? []) as Array<{
    prompt_id: string | null;
    platform: string | null;
    created_at: string;
    mention_count: number | null;
    response: string | null;
  }>;
  if (results.length === 0) return [];

  const promptIds = [...new Set(results.map((r) => r.prompt_id).filter(Boolean))] as string[];
  const promptTextById = new Map<string, string>();
  if (promptIds.length > 0) {
    const { data: promptRows } = await supabase
      .from('prompts')
      .select('id, text')
      .in('id', promptIds);
    for (const p of promptRows ?? []) promptTextById.set(p.id as string, p.text as string);
  }

  // The most mentioning answers, listed newest first (UX audit RP-04).
  return results
    .map((r) => ({
      promptText: (r.prompt_id && promptTextById.get(r.prompt_id)) || '(deleted prompt)',
      platform: r.platform ?? '',
      date: r.created_at,
      mentionCount: r.mention_count ?? 0,
      excerpt: mentionExcerpt(r.response ?? '', brandName),
    }))
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}

/**
 * Top cited URLs in the window with the prompts whose answers cited them
 * (#429). Needs its own paginated scan: the citations overview aggregates
 * URLs but doesn't keep the prompt attribution the evidence section is for.
 */
interface CitationEvidenceRow {
  url: string;
  domain: string;
  title: string;
  total_citations: number;
  sourced_prompts: string[] | null;
}

async function getCitationEvidence(
  brandId: string,
  dateFrom: string,
  dateTo: string,
): Promise<ReportCitationEvidence[]> {
  const supabase = await createClient();

  const { data, error } = await supabase.rpc('report_citation_evidence', {
    p_brand_id: brandId,
    p_date_from: dateFrom,
    p_date_to: dateTo,
    p_limit: REPORT_EVIDENCE_COUNT,
    p_prompts_per_url: EVIDENCE_PROMPTS_PER_URL,
  });
  if (error) throw new Error(error.message);

  return ((data ?? []) as unknown as CitationEvidenceRow[]).map((r) => ({
    url: r.url,
    domain: r.domain,
    title: r.title,
    totalCitations: r.total_citations,
    sourcedPrompts: r.sourced_prompts ?? [],
  }));
}

// ─── Actions ─────────────────────────────────────────────────────────────────

export async function createReport(
  brandId: string,
  opts: {
    dateFrom: string;
    dateTo: string;
    title?: string;
    template?: ReportTemplateId;
    /** Explicit section picks (US-1.3); falls back to the template's defaults. */
    sections?: ReportSection[];
  },
): Promise<{ id: string }> {
  await assertWritable({ brandId });
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  // Whole days: the figures come from the daily rollups, as Overview's do.
  const range = wholeDayPeriod(opts.dateFrom, opts.dateTo);
  const { dateFrom, dateTo } = range;
  const template = getReportTemplate(opts.template);

  // The brand row gates the shopping section server-side: even if a caller
  // sends `shoppingVisibility`, a brand with shopping mode off never gathers
  // it (mirrors the sidebar's requiresBrandPref rule).
  const { data: brand } = await supabase
    .from('brands')
    .select('name, shopping_mode_enabled, organization_id, sentiment_enabled')
    .eq('id', brandId)
    .single();
  if (brand?.organization_id && (await trialFilesClosed(brand.organization_id as string))) {
    throw new TrialClosedError();
  }
  const brandName = (brand?.name as string) ?? 'Brand';
  // Staff turned its sentiment off (00622): its answers are saved neutral.
  const sentimentOff = brand?.sentiment_enabled === false;

  const picked = (opts.sections ?? template.sections).filter((s) =>
    ALL_REPORT_SECTIONS.includes(s),
  );
  const sectionSet = new Set<ReportSection>(picked);
  if (!brand?.shopping_mode_enabled) sectionSet.delete('shoppingVisibility');
  // HubSpot's pipeline (#2140) is the plan's crm_integrations, as on AI Traffic.
  if (
    sectionSet.has('aiPipeline') &&
    !(
      brand?.organization_id &&
      hasFeature(await getOrgPlan(brand.organization_id as string), 'crm_integrations')
    )
  ) {
    sectionSet.delete('aiPipeline');
  }
  const has = (s: ReportSection) => sectionSet.has(s);

  // 1. Gather the metric snapshot through the existing analytics actions —
  //    only the picked sections (null = section not gathered).
  //
  //    A section that fails does not take the report with it: it is tried
  //    once more, and if it still fails the report is saved without it.
  //    Losing all fourteen because the last one timed out is a report that
  //    never existed. The gap is logged and kept in the payload for the
  //    team, but the report a client reads never names it (UX audit RP-06).
  const failed = new Set<ReportSection>();
  const section = <T>(name: ReportSection, run: () => Promise<T>) =>
    gatherSection(
      name,
      run,
      (message, err) => console.error(`${message} (brand ${brandId})`, err),
      () => failed.add(name),
    );
  const pick = <T>(name: ReportSection, run: () => Promise<T>) =>
    has(name) ? section(name, run) : Promise.resolve(null);

  //    Two waves rather than one. The first holds the sections backed by the
  //    aggregate RPCs, which read the whole window in a single statement and
  //    are therefore the ones that run out of the database's per-statement
  //    time budget when everything else competes for the same I/O.
  const comparesPeriods =
    has('kpis') || has('shareOfVoice') || has('competitors') || has('topicPerformance');
  const [insights, visibilityRate, sov, comparison, trend, same] = await Promise.all([
    pick('kpis', () => getInsightsSummary(brandId, range)),
    pick('kpis', () => getReportVisibilityRate(brandId, range)),
    pick('shareOfVoice', () => getShareOfVoiceData(brandId, range)),
    pick('competitors', () => getCompetitorComparison(brandId, range)),
    pick('trend', () => getVisibilityRateTrend(brandId, range)),
    // Without it the changes compare every prompt, as reports always did.
    comparesPeriods
      ? gatherSection(
          'same prompts',
          () => getSamePromptComparison(brandId, range),
          (message, err) => console.error(`${message} (brand ${brandId})`, err),
          () => {},
        )
      : null,
  ]);

  const [
    citations,
    promptPerformance,
    mentionEvidence,
    citationEvidence,
    queryFanout,
    topicPerformance,
    aiTraffic,
    aiRevenue,
    aiPipeline,
    shoppingVisibility,
    auditScore,
    notes,
    goal,
  ] = await Promise.all([
    pick('citations', () =>
      getCitationsOverview(brandId, { datePreset: 'custom', dateFrom, dateTo }),
    ),
    pick('promptPerformance', () => getPromptPerformance(brandId, dateFrom, dateTo)),
    pick('mentionEvidence', () => getMentionEvidence(brandId, brandName, dateFrom, dateTo)),
    pick('citationEvidence', () => getCitationEvidence(brandId, dateFrom, dateTo)),
    pick('queryFanout', () => getFanoutSnapshot(brandId, dateFrom, dateTo)),
    pick('topicPerformance', () => getTopicPerformance(brandId, range, promptListChanged(same))),
    pick('aiTraffic', () => getTrafficSnapshot(brandId, dateFrom, dateTo)),
    pick('aiRevenue', () => getRevenueSnapshot(brandId, dateFrom, dateTo)),
    pick('aiPipeline', () => getPipelineSnapshot(brandId, dateFrom, dateTo)),
    pick('shoppingVisibility', () => getShoppingSnapshot(brandId, dateFrom, dateTo)),
    pick('auditScore', () => getAuditSnapshot(brandId, dateTo)),
    pick('notes', () => getNotesSnapshot(brandId, dateFrom, dateTo)),
    pick('goal', async () => (await readBrandGoal(brandId, dateTo.slice(0, 10))).goal),
  ]);

  // Adapt VisibilityRateTrendData → VisibilityTrendPoint[] so the report
  // payload's visibilityTrend field stays array-shaped. Existing report
  // snapshots are immutable, so only new reports use the new formula.
  const visibilityTrend: VisibilityTrendPoint[] | null = trend
    ? (() => {
        const competitorKeys = trend.entities.filter((e) => !e.isOwnBrand).map((e) => e.key);
        return trend.points.map((pt) => {
          const compScores = competitorKeys
            .map((k) => pt.values[k])
            .filter((v): v is number => v !== undefined);
          return {
            date: pt.date,
            score: pt.values['you'] ?? 0,
            competitors:
              compScores.length > 0
                ? round1(compScores.reduce((a, b) => a + b, 0) / compScores.length)
                : null,
          };
        });
      })()
    : null;

  const gathered: Omit<ReportPayload, 'summaryText'> = {
    brandName,
    ...(failed.size > 0 ? { missingSections: [...failed] } : {}),
    ...(sentimentOff ? { sentimentOff: true as const } : {}),
    ...(insights ? { insights } : {}),
    ...(visibilityRate ? { visibilityRate } : {}),
    ...(visibilityTrend ? { visibilityTrend } : {}),
    ...(goal ? { goal } : {}),
    ...(notes && notes.length > 0 ? { notes } : {}),
    ...(promptPerformance ? { promptPerformance } : {}),
    ...(mentionEvidence && mentionEvidence.length > 0 ? { mentionEvidence } : {}),
    ...(citationEvidence && citationEvidence.length > 0 ? { citationEvidence } : {}),
    ...(queryFanout && queryFanout.queries.length > 0
      ? {
          queryFanout: queryFanout.queries,
          ...(queryFanout.engines.length > 0 ? { queryFanoutEngines: queryFanout.engines } : {}),
        }
      : {}),
    ...(topicPerformance && topicPerformance.length > 0 ? { topicPerformance } : {}),
    ...(aiTraffic ? { aiTraffic } : {}),
    ...(aiRevenue ? { aiRevenue } : {}),
    ...(aiPipeline ? { aiPipeline } : {}),
    ...(shoppingVisibility ? { shoppingVisibility } : {}),
    ...(auditScore ? { auditScore } : {}),
    ...(sov
      ? {
          shareOfVoice: {
            overallSov: sov.overallSov,
            overallSovChange: sov.overallSovChange,
            byPlatform: sov.byPlatform,
          },
        }
      : {}),
    ...(comparison ? { competitors: comparison.brands } : {}),
    ...(citations
      ? {
          citations: {
            totals: citations.totals,
            sourceTypeBreakdown: citations.sourceTypeBreakdown,
            topDomains: citations.rows.slice(0, REPORT_TOP_DOMAINS).map((r) => ({
              domain: r.domain,
              category: r.category,
              totalCitations: r.totalCitations,
              resultsCiting: r.resultsCiting,
              usagePct: r.usagePct,
            })),
          },
        }
      : {}),
  };

  // The board report is one page: its lists are cut before the summary is
  // written from them and before it is saved, so its page and PDF agree.
  const measured = withSamePromptChanges(gathered, same);
  const snapshot = template.id === 'board_report' ? onePage(measured) : measured;
  const written = summarySnapshot(snapshot);

  // 2. AI executive summary from the server (content.js-style single call).
  //    The template id lets the server flavor the prose for the report type.
  const res = await fetch(`${API_BASE_URL}/api/reports/summary`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
    },
    // The gaps stay out of what the summary is written from: its prose must
    // not tell a client what could not be gathered (RP-06).
    // Without sentiment, the summary isn't given the brand's neutral share.
    body: JSON.stringify({
      brandId,
      snapshot: {
        ...written,
        missingSections: undefined,
        sentimentOff: undefined,
        // What the team typed isn't measured: the prose never tells it as a reason.
        notes: undefined,
        // Nor of the goal: On track is a pace, which prose would tell as a forecast.
        goal: undefined,
        insights:
          sentimentOff && written.insights
            ? { ...written.insights, positiveSentimentPct: undefined, sentimentChange: undefined }
            : written.insights,
      },
      dateFrom,
      dateTo,
      template: template.id,
    }),
  });
  //    The prose is the one part of a report the reader can do without. If it
  //    cannot be written, the figures are still worth keeping — the page shows
  //    no summary, which is visible on its own.
  let summary = '';
  if (res.ok) {
    ({ summary } = (await res.json()) as { summary: string });
  } else {
    const body = await res.json().catch(() => ({}));
    console.error(
      `[reports] summary generation failed for brand ${brandId}:`,
      body.message || res.status,
    );
  }

  const payload: ReportPayload = { ...snapshot, summaryText: summary };

  // 3. Persist the immutable snapshot (RLS scopes the insert to org members).
  // The template's name alone: the period shows beside it (UX audit RP-12).
  const title = opts.title?.trim() || REPORT_TEMPLATE_TITLES[template.id];

  const { data: created, error } = await supabase
    .from('reports')
    .insert({
      brand_id: brandId,
      title,
      template: template.id,
      date_from: dateFrom,
      date_to: dateTo,
      payload: payload as unknown as Json,
      created_by: session.user.id,
    })
    .select('id')
    .single();
  if (error) throw new Error(error.message);

  revalidatePath('/dashboard/reports');
  return { id: created.id as string };
}

export async function getReports(brandId: string): Promise<ReportListItem[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('reports')
    .select('id, brand_id, title, template, date_from, date_to, created_at')
    .eq('brand_id', brandId)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);

  return (data ?? []).map((r) => ({
    id: r.id as string,
    brandId: r.brand_id as string,
    title: r.title as string,
    template: r.template as string,
    dateFrom: r.date_from as string,
    dateTo: r.date_to as string,
    createdAt: r.created_at as string,
  }));
}

export async function getReport(id: string): Promise<Report | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('reports')
    .select(
      `id, brand_id, title, template, date_from, date_to, payload, created_at, ${REPORT_COMMENT_COLUMNS}`,
    )
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;

  return {
    id: data.id as string,
    brandId: data.brand_id as string,
    title: data.title as string,
    template: data.template as string,
    dateFrom: data.date_from as string,
    dateTo: data.date_to as string,
    createdAt: data.created_at as string,
    payload: data.payload as unknown as ReportPayload,
    comment: reportCommentOf(data),
  };
}

/**
 * Renames a report (UX audit RP-11): its title alone. Reports stay
 * immutable snapshots for members (00023 has no UPDATE policy), so the
 * write goes through the service role, and only after every check a
 * member's own write would face: a workspace that can write
 * (assertWritable), an Admin or a Manager, a report the person reads
 * themselves (RLS) of a brand they may see (can_access_brand), and the
 * brand's own plan check (a demo brand changes nothing). The update is
 * held to that report of that brand, the snapshot never touched. A blank
 * title, or one over 200 characters, isn't sent. Says whether it was
 * renamed.
 */
export async function renameReport(id: string, title: string): Promise<boolean> {
  await assertWritable();
  const name = title.replace(/\s+/g, ' ').trim();
  if (!name || name.length > 200) return false;
  const supabase = await createClient();
  if (!(await isManager(supabase))) return false;
  // The person's own read: another workspace's report isn't found (RLS).
  const { data: report, error: readError } = await supabase
    .from('reports')
    .select('id, brand_id')
    .eq('id', id)
    .maybeSingle();
  if (readError) throw new Error(readError.message);
  if (!report) return false;
  const { data: allowed, error: accessError } = await supabase.rpc('can_access_brand', {
    p_brand_id: report.brand_id,
  });
  if (accessError) throw new Error(accessError.message);
  if (allowed !== true) return false;
  await assertWritable({ brandId: report.brand_id });
  // Loaded here, not at the top: the service-role client needs its key, which
  // the module's other reads (and their tests) never do.
  const { supabaseAdmin } = await import('@/lib/supabase/admin');
  const { data: renamed, error } = await supabaseAdmin
    .from('reports')
    .update({ title: name })
    .eq('id', report.id)
    .eq('brand_id', report.brand_id)
    .select('id');
  if (error) throw new Error(error.message);
  revalidatePath('/dashboard/reports');
  return (renamed ?? []).length > 0;
}

/**
 * Writes the team's comment on a report (#4266), or removes it when the text
 * is empty. As renameReport: the service role writes, only after every check
 * a member's own write would face, held to that report of that brand, and
 * the snapshot is never touched.
 */
export async function saveReportComment(
  id: string,
  text: string,
): Promise<{ ok: true; comment: ReportComment | null } | { ok: false }> {
  await assertWritable();
  const comment = cleanReportComment(text);
  if (commentLength(comment) > REPORT_COMMENT_MAX) return { ok: false };
  const supabase = await createClient();
  if (!(await isManager(supabase))) return { ok: false };
  const { data: report, error: readError } = await supabase
    .from('reports')
    .select('id, brand_id')
    .eq('id', id)
    .maybeSingle();
  if (readError) throw new Error(readError.message);
  if (!report) return { ok: false };
  const { data: allowed, error: accessError } = await supabase.rpc('can_access_brand', {
    p_brand_id: report.brand_id,
  });
  if (accessError) throw new Error(accessError.message);
  if (allowed !== true) return { ok: false };
  await assertWritable({ brandId: report.brand_id });
  const { supabaseAdmin } = await import('@/lib/supabase/admin');
  const { data: saved, error } = await supabaseAdmin
    .from('reports')
    .update({
      comment: comment || null,
      comment_updated_at: comment ? new Date().toISOString() : null,
    })
    .eq('id', report.id)
    .eq('brand_id', report.brand_id)
    .select(REPORT_COMMENT_COLUMNS);
  if (error) throw new Error(error.message);
  if (!saved?.length) return { ok: false };
  return { ok: true, comment: reportCommentOf(saved[0]) };
}

export async function deleteReport(id: string): Promise<void> {
  await assertWritable();
  const supabase = await createClient();
  const { error } = await supabase.from('reports').delete().eq('id', id);
  if (error) throw new Error(error.message);
  revalidatePath('/dashboard/reports');
}
