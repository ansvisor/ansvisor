import type {
  ActionDetailForMcp,
  ActionListRow,
  BrandRow,
  CitationLookup,
  CitationsOverviewOutput,
  CompetitorComparisonOutput,
  LookupResult,
  McpCompetitorRow,
  PromptPerformanceLookup,
  PromptPerformanceOutput,
  PromptRow,
  TopicRow,
  VisibilitySummary,
  VisibilityTrendOutput,
} from '@/lib/mcp/data';
import type { ActionsByCode } from '@/lib/mcp/action-center-reads';
import { createTranslator } from 'next-intl';
import messages from '../../../../messages/en.json';
import { askedCodes, lookUpCodes } from '@/lib/action-center/action-codes';
import { actionCode } from '@/lib/action-center/action-ref';
import { actionTexts } from '@/lib/action-center/display';
import { classifyDomain, type SourceCategory } from '@/lib/citations/classify';
import {
  LOOKUP_WORDS,
  askedIds,
  idAndSearchLookup,
  keysOf,
  lookUpCited,
  searchWords,
} from '@/lib/mcp/lookup';
import { PAGE_ROWS } from '@/lib/mcp/list-page';
import {
  demoDay,
  publicDemoSnapshot,
  type DemoAction,
  type DemoPeriod,
  type DemoPeriodData,
} from '../snapshot';

/**
 * What the demo MCP server (#3840) answers, from the public demo's committed
 * snapshot alone. Each function gives the shape its signed-in tool gives
 * (lib/mcp/data.ts, types only: that module reads the database): every key
 * is there, and null where the sample holds no such figure. Never a made-up one.
 */

/** A signed-in tool's result, any part of it null when the sample doesn't hold it. */
type Sample<T> = T extends (infer U)[]
  ? Sample<U>[]
  : T extends object
    ? { [K in keyof T]: Sample<T[K]> | null }
    : T;

/** A request the sample can't answer, in fixed words: never the caller's own. */
export class DemoRefusal extends Error {}

const snapshot = publicDemoSnapshot();

/** The sample's ids: made up, the same on every request, and no row's anywhere. */
const sampleId = (kind: number, n: number) =>
  `00000000-0000-4000-8${String(kind).padStart(3, '0')}-${String(n).padStart(12, '0')}`;

export const DEMO_BRAND_ID = sampleId(0, 1);
const topicId = (i: number) => sampleId(1, i + 1);
const promptId = (i: number) => sampleId(2, i + 1);
const competitorId = (i: number) => sampleId(3, i + 1);
const actionId = (i: number) => sampleId(4, i + 1);

const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (days: number) => demoDay(today(), days);
const stamp = (days: number) => `${daysAgo(days)}T00:00:00.000Z`;
/** The sample goes back this many days; its brand was "added" then. */
const SAMPLE_DAYS = snapshot.trend.length;

const pct = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;

function checkBrand(brandId: string) {
  if (brandId.toLowerCase() !== DEMO_BRAND_ID) throw new DemoRefusal('Brand not found');
}

/** The filters whose figures the snapshot doesn't hold: refused, never ignored. */
function refuseFilters(filters: { model?: string; region?: string; topic_id?: string }) {
  if (filters.model || filters.region || filters.topic_id) {
    throw new DemoRefusal(
      "The sample brand's figures can't be filtered by model, region or topic here. Call this tool again without those inputs.",
    );
  }
}

// ─── Periods ────────────────────────────────────────────────────────────────

const DAY_MS = 86_400_000;

function dayOf(value: string): number {
  const at = /^\d{4}-\d{2}-\d{2}/.test(value) ? Date.parse(value) : NaN;
  if (Number.isNaN(at)) {
    throw new DemoRefusal(
      'date_from and date_to must be a day (YYYY-MM-DD) or an ISO 8601 timestamp.',
    );
  }
  return Date.parse(new Date(at).toISOString().slice(0, 10));
}

interface Dates {
  date_from?: string;
  date_to?: string;
}

/** How many days ago a period starts and ends, whole UTC days; the sample's whole length by default. */
function daysAsked({ date_from, date_to }: Dates): { from: number; to: number } {
  const now = Date.parse(today());
  const to = date_to ? Math.max(Math.round((now - dayOf(date_to)) / DAY_MS), 0) : 0;
  const from = date_from ? Math.round((now - dayOf(date_from)) / DAY_MS) : Infinity;
  if (from < to) {
    throw new DemoRefusal('date_from must be on or before date_to, and not in the future.');
  }
  return { from: Math.min(from, Math.max(SAMPLE_DAYS - 1, to)), to };
}

interface Period {
  days: DemoPeriod;
  data: DemoPeriodData;
  dateFrom: string;
  dateTo: string;
}

/**
 * The sample's period nearest the one asked: it holds the last 1, 7 and 30
 * days up to today, and every answer says which it read. A period that ended
 * before yesterday is refused: those figures would be other days'.
 */
function periodOf(dates: Dates): Period {
  const { from, to } = daysAsked(dates);
  if (to > 1) {
    throw new DemoRefusal(
      'The sample brand has the last 1, 7 and 30 days up to today, not earlier periods. For change over time, use get_visibility_trend.',
    );
  }
  const asked = from - to + 1;
  const days: DemoPeriod = asked <= 2 ? 1 : asked <= 14 ? 7 : 30;
  return { days, data: snapshot.periods[days], dateFrom: daysAgo(days - 1), dateTo: today() };
}

const periodNote = (p: Period) =>
  `The sample's last ${p.days === 1 ? 'day' : `${p.days} days`}: ${p.dateFrom} to ${p.dateTo} (UTC).`;

/** A result, and what to add to its sample-data note. */
export interface DemoAnswer<T> {
  result: T;
  note?: string;
}

// ─── Brand, topics, prompts, competitors ────────────────────────────────────

export function listBrands(): DemoAnswer<Sample<BrandRow>[]> {
  return {
    result: [
      {
        id: DEMO_BRAND_ID,
        name: snapshot.brand.name,
        slug: snapshot.key,
        industry: snapshot.sector,
        region: null,
        created_at: stamp(SAMPLE_DAYS - 1),
        is_demo: true,
      },
    ],
  };
}

export function listTopics(args: { brand_id: string }): DemoAnswer<Sample<TopicRow>[]> {
  checkBrand(args.brand_id);
  return {
    result: snapshot.topics.map((topic, i) => ({
      id: topicId(i),
      name: topic.name,
      is_active: true,
      prompt_count: snapshot.prompts.filter((p) => p.topic === topic.key).length,
      created_at: stamp(SAMPLE_DAYS - 1),
    })),
  };
}

/** Every prompt as list_prompts gives it; `id` and `text` are always there. */
const PROMPTS = () =>
  snapshot.prompts.map((prompt, i) => {
    const topic = snapshot.topics.findIndex((t) => t.key === prompt.topic);
    return {
      id: promptId(i),
      text: prompt.text,
      topic_id: topicId(topic),
      topic_name: snapshot.topics[topic].name,
      platforms: snapshot.platforms,
      models: null,
      regions: null,
      is_active: true,
      frequency: 'daily',
      weekly_day: null,
      created_at: stamp(SAMPLE_DAYS - 1),
    } satisfies Sample<PromptRow>;
  });

/** Which of the sample's topics an id names. */
function topicOf(id: string): string {
  const topic = snapshot.topics.find((_, i) => topicId(i) === id.toLowerCase());
  if (!topic) throw new DemoRefusal('Topic not found: use an id from list_topics.');
  return topic.key;
}

export function listPrompts(args: {
  brand_id: string;
  topic_id?: string;
  is_active?: boolean;
  limit?: number;
  search?: string;
  ids?: string[];
  offset?: number;
}): DemoAnswer<Sample<PromptRow>[] | Sample<LookupResult<'prompts', PromptRow>>> {
  checkBrand(args.brand_id);
  const all = PROMPTS();
  if (args.ids?.length || args.search) {
    const asked = askedIds(args.ids);
    const ids = keysOf<string>(asked, 'id');
    const terms = searchWords(args.search);
    const matches = terms.length
      ? all.filter((p) => terms.every((w) => p.text.toLowerCase().includes(w.toLowerCase())))
      : [];
    const offset = args.offset ?? 0;
    const { note, page, rows, not_found } = idAndSearchLookup(
      LOOKUP_WORDS.prompts,
      asked.length ? { asked, rows: all.filter((p) => ids.includes(p.id)) } : null,
      args.search
        ? {
            text: args.search,
            terms,
            rows: matches.slice(offset, offset + PAGE_ROWS),
            total: matches.length,
            offset,
          }
        : null,
    );
    return { result: { note, ...page, prompts: rows, not_found } };
  }
  const topic = args.topic_id ? topicOf(args.topic_id) : null;
  return {
    result:
      args.is_active === false
        ? []
        : all
            .filter((_, i) => topic === null || snapshot.prompts[i].topic === topic)
            .slice(0, args.limit ?? 100),
  };
}

/** The sample's competitors have no type: only "none" names them. */
const typeMatches = (type: string | undefined) => !type || type.trim().toLowerCase() === 'none';

export function listCompetitors(args: {
  brand_id: string;
  type?: string;
}): DemoAnswer<Sample<McpCompetitorRow>[]> {
  checkBrand(args.brand_id);
  return {
    result: typeMatches(args.type)
      ? snapshot.competitors.map((c, i) => ({
          id: competitorId(i),
          name: c.name,
          domain: c.domain,
          type: null,
          aliases: [],
        }))
      : [],
  };
}

// ─── Visibility ─────────────────────────────────────────────────────────────

const visiblePrompts = (data: DemoPeriodData) =>
  data.prompts.filter((p) => p.mentions > 0 || p.citations > 0).length;
const promptCount = (data: DemoPeriodData) => data.prompts.filter((p) => p.answers > 0).length;
const competitorOf = (key: string) => snapshot.competitors.findIndex((c) => c.key === key);
const citationsOf = (data: DemoPeriodData, domain: string) =>
  data.citations.domains.find((d) => d.domain === domain)?.citations ?? 0;

export function getVisibilitySummary(
  args: { brand_id: string; model?: string; region?: string } & Dates,
): DemoAnswer<Sample<VisibilitySummary>> {
  checkBrand(args.brand_id);
  refuseFilters(args);
  const period = periodOf(args);
  const { data } = period;
  return {
    note: periodNote(period),
    result: {
      brand: { id: DEMO_BRAND_ID, name: snapshot.brand.name },
      totals: {
        resultCount: data.brand.answers,
        avgVisibility: null,
        totalMentions: data.brand.mentions,
        totalCitations: data.brand.citations,
        visiblePrompts: visiblePrompts(data),
        promptCount: promptCount(data),
        visibilityRatePct: pct(visiblePrompts(data), promptCount(data)),
        aiVisibilityScore: data.brand.score,
        mentionAnswers: data.brand.mentions,
        citationAnswers: data.brand.citations,
        positionFactor: null,
      },
      topCompetitors: [...data.competitors]
        .sort((a, b) => b.mentions - a.mentions)
        .map((c) => ({
          name: snapshot.competitors[competitorOf(c.key)].name,
          mentions: c.mentions,
          avgVisibility: null,
          score: c.score,
        })),
      note: periodNote(period),
    },
  };
}

/** The Monday of a day's ISO week. */
function mondayOf(day: string): string {
  const weekday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
  return demoDay(day, weekday);
}

export function getVisibilityTrend(
  args: {
    brand_id: string;
    granularity?: 'day' | 'week';
    model?: string;
    region?: string;
    topic_id?: string;
  } & Dates,
): DemoAnswer<Sample<VisibilityTrendOutput>> {
  checkBrand(args.brand_id);
  refuseFilters(args);
  const { from, to } = daysAsked(args);
  const granularity = args.granularity ?? 'day';
  // Every prompt is asked on every platform once a day, so each day has as many answers as today.
  const answersADay = snapshot.periods[1].brand.answers;
  const buckets = new Map<string, Sample<VisibilityTrendOutput['buckets'][number]>>();
  // Oldest first: a week keeps its last day's score, which covers that week.
  for (const point of snapshot.trend) {
    if (point.daysAgo > from || point.daysAgo < to) continue;
    const day = daysAgo(point.daysAgo);
    const date = granularity === 'week' ? mondayOf(day) : day;
    const { you, ...rivals } = point.scores;
    const scores = Object.values(rivals);
    buckets.set(date, {
      date,
      result_count: (buckets.get(date)?.result_count ?? 0) + answersADay,
      avg_visibility_score: null,
      total_mentions: null,
      total_citations: null,
      avg_competitor_score:
        Math.round((scores.reduce((sum, s) => sum + s, 0) / scores.length) * 10) / 10,
      ai_visibility_score: you,
    });
  }
  return {
    note: `ai_visibility_score and avg_competitor_score cover the 7 days up to each ${granularity === 'week' ? "week's last day" : 'day'}, as the Visibility page's trend does. The sample goes back ${SAMPLE_DAYS} days.`,
    result: { granularity, buckets: [...buckets.values()] },
  };
}

export function getCompetitorComparison(
  args: {
    brand_id: string;
    model?: string;
    region?: string;
    topic_id?: string;
    type?: string;
  } & Dates,
): DemoAnswer<Sample<CompetitorComparisonOutput>> {
  checkBrand(args.brand_id);
  refuseFilters(args);
  const period = periodOf(args);
  const { data } = period;
  const prompts = promptCount(data);
  const rivalMentions = data.competitors.reduce((sum, c) => sum + c.mentions, 0);
  const shown = typeMatches(args.type) ? data.competitors : [];
  const shownMentions = shown.reduce((sum, c) => sum + c.mentions, 0);
  return {
    note: periodNote(period),
    result: {
      brand: {
        id: DEMO_BRAND_ID,
        name: snapshot.brand.name,
        avg_visibility_score: null,
        total_mentions: data.brand.mentions,
        total_citations: data.brand.citations,
        appearance_count: null,
        visible_prompts: visiblePrompts(data),
        prompt_count: prompts,
        visibility_rate_pct: pct(visiblePrompts(data), prompts),
        ai_visibility_score: data.brand.score,
      },
      competitors: [...shown]
        .sort((a, b) => b.score - a.score)
        .map((c) => {
          const i = competitorOf(c.key);
          return {
            competitor_id: competitorId(i),
            name: snapshot.competitors[i].name,
            avg_visibility_score: null,
            total_mentions: c.mentions,
            total_citations: citationsOf(data, snapshot.competitors[i].domain),
            appearance_count: null,
            visible_prompts: null,
            visibility_rate_pct: null,
            prompt_count: prompts,
            ai_visibility_score: c.score,
            type: null,
          };
        }),
      share_of_voice: {
        overall_sov_pct: data.shareOfVoice,
        total_brand_mentions: data.brand.mentions,
        total_competitor_mentions: rivalMentions,
        by_platform: data.platforms.map((p) => ({
          model_used: null,
          platform: p.id,
          brand_mentions: p.mentions,
          competitor_mentions: null,
          sov_pct: null,
        })),
        ...(args.type
          ? {
              of_type: {
                type: null,
                overall_sov_pct: pct(data.brand.mentions, data.brand.mentions + shownMentions),
                total_brand_mentions: data.brand.mentions,
                total_competitor_mentions: shownMentions,
              },
            }
          : {}),
      },
      chosen_first: null,
    },
  };
}

export function getPromptPerformance(
  args: {
    brand_id: string;
    topic_id?: string;
    sort_by?: 'visibility' | 'mentions' | 'citations' | 'appearances';
    order?: 'desc' | 'asc';
    limit?: number;
    model?: string;
    region?: string;
    prompt_ids?: string[];
  } & Dates,
): DemoAnswer<Sample<PromptPerformanceOutput> | Sample<PromptPerformanceLookup>> {
  checkBrand(args.brand_id);
  refuseFilters({ model: args.model, region: args.region });
  const period = periodOf(args);
  const rows = snapshot.prompts.flatMap((prompt, i) => {
    const figures = period.data.prompts.find((p) => p.key === prompt.key);
    if (!figures) return [];
    return [
      {
        topic: prompt.topic,
        appearances: figures.answers,
        row: {
          prompt_id: promptId(i),
          prompt_text: prompt.text,
          topic_name: snapshot.topics.find((t) => t.key === prompt.topic)?.name ?? null,
          result_count: figures.answers,
          avg_visibility: null,
          total_mentions: figures.mentions,
          total_citations: figures.citations,
          avg_competitor_score: null,
          ai_visibility_score: figures.score,
          coverage_pct: null,
          avg_citation_position: null,
          citation_position_change: null,
        },
      },
    ];
  });
  const base = {
    brand: { id: DEMO_BRAND_ID, name: snapshot.brand.name },
    window: { dateFrom: period.dateFrom, dateTo: period.dateTo },
  };
  const note = `${periodNote(period)} Compare prompts by ai_visibility_score (0-100).`;

  if (args.prompt_ids?.length) {
    const asked = askedIds(args.prompt_ids);
    const ids = keysOf<string>(asked, 'id');
    const lookup = idAndSearchLookup(
      LOOKUP_WORDS.prompts,
      {
        asked,
        rows: rows.map(({ row }) => ({ id: row.prompt_id, row })).filter((r) => ids.includes(r.id)),
      },
      null,
    );
    return {
      note,
      result: {
        ...base,
        total: lookup.rows.length,
        prompts: lookup.rows.map((r) => r.row),
        note: lookup.note,
        no_results: [],
        not_found: lookup.not_found,
      },
    };
  }

  const topic = args.topic_id ? topicOf(args.topic_id) : null;
  const value = ({ row }: (typeof rows)[number]) =>
    ({
      visibility: row.ai_visibility_score,
      mentions: row.total_mentions,
      citations: row.total_citations,
      appearances: row.result_count,
    })[args.sort_by ?? 'visibility'];
  const sign = args.order === 'asc' ? -1 : 1;
  const listed = rows
    .filter((r) => topic === null || r.topic === topic)
    .sort((a, b) => sign * (value(b) - value(a)));
  return {
    note,
    result: {
      ...base,
      total: listed.length,
      prompts: listed.slice(0, args.limit ?? 10).map((r) => r.row),
    },
  };
}

// ─── Citations ──────────────────────────────────────────────────────────────

const CLASSIFY = {
  brandDomains: [snapshot.brand.domain],
  competitorDomains: snapshot.competitors.map((c) => c.domain),
};
const categoryOf = (domain: string) => classifyDomain(domain, CLASSIFY);

type SourceFilter = 'all' | 'owned' | 'competitor' | 'external';
const categoryMatches = (category: SourceCategory, filter: SourceFilter) =>
  filter === 'all' ||
  (filter === 'owned' && category === 'you') ||
  (filter === 'competitor' && category === 'competitor') ||
  (filter === 'external' && category !== 'you' && category !== 'competitor');

export function listCitations(
  args: {
    brand_id: string;
    model?: string;
    region?: string;
    topic_id?: string;
    limit?: number;
    source_filter?: SourceFilter;
    domains?: string[];
    urls?: string[];
  } & Dates,
): DemoAnswer<Sample<CitationsOverviewOutput> | Sample<CitationLookup>> {
  checkBrand(args.brand_id);
  refuseFilters(args);
  const period = periodOf(args);
  const { citations, brand } = period.data;
  const domains = citations.domains.map((d) => ({
    domain: d.domain,
    category: categoryOf(d.domain),
    total_citations: d.citations,
    results_citing: d.answers,
    usage_pct: pct(d.answers, brand.answers),
    models: null,
    article_types: null,
  }));
  const urls = citations.pages.map((p) => {
    const domain = new URL(p.url).hostname;
    return {
      url: p.url,
      domain,
      category: categoryOf(domain),
      title: p.title,
      total_citations: p.citations,
      results_citing: p.answers,
      usage_pct: pct(p.answers, brand.answers),
      article_type: null,
    };
  });
  const note = `${periodNote(period)} The sample lists its ${urls.length} most cited pages only: another page may be cited too.`;

  if (args.domains?.length || args.urls?.length) {
    const found = lookUpCited(
      { domains: args.domains, urls: args.urls },
      { domains, urls },
      `from ${period.dateFrom} to ${period.dateTo}`,
    );
    const noPrompts = { prompts: null, prompts_total: null };
    return {
      note,
      result: {
        ...found,
        note: `${found.note} The sample lists its ${urls.length} most cited pages only, so a page not found here may still be cited.`,
        domains: found.domains.map((d) => ({ ...d, pages_total: null, ...noPrompts })),
        urls: found.urls.map((u) => ({ ...u, ...noPrompts })),
        period: { date_from: period.dateFrom, date_to: period.dateTo },
      },
    };
  }

  const filter = args.source_filter ?? 'all';
  const kept = domains.filter((d) => categoryMatches(d.category, filter));
  const total = kept.reduce((sum, d) => sum + d.total_citations, 0);
  const categories = [...new Set(kept.map((d) => d.category))];
  const limit = args.limit ?? 50;
  return {
    note,
    result: {
      totals: {
        domains: kept.length,
        urls: null,
        citations: total,
        results_with_citations: null,
        avg_citations_per_result: Math.round((total / brand.answers) * 10) / 10,
        citation_position: null,
      },
      source_type_breakdown: categories.map((category) => {
        const count = kept.filter((d) => d.category === category).length;
        return { category, count, pct: pct(count, kept.length) };
      }),
      top_domains: kept.slice(0, limit),
      top_urls: urls.filter((u) => categoryMatches(u.category, filter)).slice(0, limit),
    },
  };
}

// ─── Actions ────────────────────────────────────────────────────────────────

const t = createTranslator({ locale: 'en', messages, namespace: 'actionCenter.actionTexts' });
const texts = (key: string, values?: Record<string, string | number>) =>
  t(key as never, values as never);

/** Its code is its place in the snapshot: "AC-01" for the first. */
const numbered = (i: number) => ({ actionNo: i + 1, brandNo: i + 1 });

const listRow = (action: DemoAction, i: number) =>
  ({
    id: actionId(i),
    action_no: i + 1,
    code: actionCode(numbered(i)),
    category: action.category,
    kind: action.kind,
    impact: null,
    status: action.status,
    outcome: null,
    assignee: null,
    due_date: null,
    task_progress: { completed: action.stepsDone, total: action.stepsTotal },
    priority: {
      score: action.priorityScore,
      level: action.priorityLevel,
      reason: null,
      confidence: null,
      confidence_note: null,
      confidence_score: null,
    },
    stale: false,
    stale_at: null,
    created_at: null,
    updated_at: stamp(action.daysAgo),
  }) satisfies Sample<ActionListRow>;

export function listActions(args: {
  brand_id: string;
  status?: string;
  category?: string;
  limit?: number;
  sort?: 'updated' | 'priority';
  codes?: string[];
}): DemoAnswer<Sample<ActionListRow>[] | Sample<ActionsByCode>> {
  checkBrand(args.brand_id);
  if (args.codes?.length) {
    return {
      result: lookUpCodes(
        askedCodes(args.codes),
        snapshot.actions.map((action, i) => ({
          numbered: numbered(i),
          row: {
            id: actionId(i),
            ref: actionCode(numbered(i)),
            title: actionTexts(action, texts).title,
            category: action.category,
            status: action.status,
            priority: action.priorityScore,
            priority_level: action.priorityLevel,
            tasks: `${action.stepsDone}/${action.stepsTotal}`,
            updated: daysAgo(action.daysAgo),
          },
        })),
      ),
    };
  }
  const byUpdated = args.sort === 'updated';
  return {
    note: 'get_action says what each one is about.',
    result: snapshot.actions
      .map((action, i) => ({ action, row: listRow(action, i) }))
      .filter(({ action }) => !args.status || action.status === args.status)
      .filter(({ action }) => !args.category || action.category === args.category)
      .sort(
        (a, b) =>
          (byUpdated ? 0 : b.action.priorityScore - a.action.priorityScore) ||
          a.action.daysAgo - b.action.daysAgo,
      )
      .slice(0, args.limit ?? 50)
      .map(({ row }) => row),
  };
}

export function getAction(args: {
  action_id: string;
  format?: string;
}): DemoAnswer<Sample<ActionDetailForMcp>> {
  if (args.format && args.format !== 'json') {
    throw new DemoRefusal('The sample gives an action as JSON only. Call again without format.');
  }
  const i = snapshot.actions.findIndex((_, n) => actionId(n) === args.action_id.toLowerCase());
  if (i < 0) throw new DemoRefusal('Action not found');
  const action = snapshot.actions[i];
  return {
    note: `In the app this action is titled "${actionTexts(action, texts).title}". The sample holds how many of its tasks are done, not the tasks themselves.`,
    result: {
      ...listRow(action, i),
      brand_id: DEMO_BRAND_ID,
      net_of_control: null,
      dismiss_reason: null,
      payload: action.payload,
      kpi_keys: null,
      completed_at: action.status === 'completed' ? stamp(action.daysAgo) : null,
      tasks: null,
      affected: null,
      signals: null,
      events: null,
    },
  };
}
