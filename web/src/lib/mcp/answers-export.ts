import { supabaseAdmin } from '@/lib/supabase/admin';
import type { McpAuthContext } from '@/lib/mcp-auth';
import { expandDateToEndOfDay } from '@/lib/dates';
import { mayUseBrand } from './data';
import { SENTIMENT_OFF_NOTE, isMentionSentiment } from './mentions';
import type { MentionSentiment } from '@/lib/mentions-list';

/**
 * GET /api/v1/answers (and MCP's list_answers): every stored AI answer of a
 * brand, in full (text, citations, sentiment, fan-outs, ChatGPT follow-ups), for
 * moving them into the customer's own systems. Cursor-paged in a stable
 * order (created_at, id, oldest first), so a client walks a period page by
 * page and new answers come after the last one it read.
 *
 * The read keys on prompt_results (brand_id, created_at DESC)
 * (idx_prompt_results_brand_created): the brand's rows in created_at order,
 * walked from the cursor, with no offset.
 */

export const ANSWERS_DEFAULT_LIMIT = 100;
export const ANSWERS_MAX_LIMIT = 500;
/** MCP's list_answers reads fewer at a time: each page goes into a model's context. */
export const MCP_ANSWERS_DEFAULT_LIMIT = 20;
export const MCP_ANSWERS_MAX_LIMIT = 100;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A timestamp as Postgres writes it in JSON: the cursor's created_at. */
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;
const PLATFORM = /^[a-z0-9-]{1,40}$/;

export function isUuid(value: string): boolean {
  return UUID.test(value);
}

/** A date filter: a day (YYYY-MM-DD) or a full ISO timestamp. */
export function isDateParam(value: string): boolean {
  return DAY.test(value) || TIMESTAMP.test(value);
}

export function isPlatformParam(value: string): boolean {
  return PLATFORM.test(value);
}

/** Where a page ends: the last answer's created_at and id. */
export interface AnswersCursor {
  created_at: string;
  id: string;
}

export function encodeAnswersCursor(cursor: AnswersCursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

/**
 * The cursor a client sent back, or null when it isn't one of ours. Both
 * values go into the read's filter, so each must have its exact shape.
 */
export function decodeAnswersCursor(raw: string): AnswersCursor | null {
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    const { created_at, id } = parsed as Record<string, unknown>;
    if (typeof created_at !== 'string' || !TIMESTAMP.test(created_at)) return null;
    if (typeof id !== 'string' || !UUID.test(id)) return null;
    return { created_at, id };
  } catch {
    return null;
  }
}

export interface ListAnswersParams {
  brandId: string;
  dateFrom?: string;
  dateTo?: string;
  platform?: string;
  promptId?: string;
  limit?: number;
  cursor?: AnswersCursor | null;
}

export interface AnswerCitation {
  /** 1 for the first source the answer cites. */
  position: number;
  url: string;
  title: string | null;
}

export interface AnswerCompetitor {
  competitor_id: string;
  /** Its current name, or the name stored when the answer was tracked. */
  name: string;
  mention_count: number;
  citation_count: number;
  /** Where the answer first names it among the brands it names: 1 is first. */
  position: number | null;
  /**
   * How the answer treats it, from the answer's one sentiment analysis
   * (00688). Null when it wasn't analysed: answers before the change, an
   * answer that only cites it, or the brand's sentiment analysis off.
   */
  sentiment: MentionSentiment | null;
  /** The analysis's short reason for that sentiment, in English; null without one. */
  sentiment_reason: string | null;
}

/** A web search the AI platform ran to build the answer (prompt_results.search_queries). */
export interface AnswerFanOut {
  query: string;
  /** The platform's own label for the search, where it gives one (Perplexity). */
  engine: string | null;
  /** The engine that ran it. */
  source_platform: string | null;
}

export interface AnswerItem {
  id: string;
  prompt: { id: string; text: string | null };
  platform: string;
  model: string | null;
  region: string | null;
  created_at: string;
  /**
   * Which of its UTC day's answers to this prompt on this engine, model and
   * location it is: 1 for the first. More than 1 for a prompt asked more than
   * once a day; Visibility averages a day's runs.
   */
  run: number;
  /** The full stored answer. */
  response: string;
  citations: AnswerCitation[];
  brand: {
    mention_count: number;
    /** Where the answer first names the brand among the brands it names: 1 is first. */
    position: number | null;
    /** How many brands the answer names, the brand and its competitors included. */
    brands_named: number | null;
    /** Where the brand's site first appears among the answer's sources: 1 is first; null when not cited. */
    citation_position: number | null;
  };
  competitors: AnswerCompetitor[];
  visibility_score: number;
  /** Null when the brand's sentiment analysis is off. */
  sentiment: MentionSentiment | null;
  /** The web searches the platform ran for the answer, each once, in order; empty where it shows none. */
  fan_outs: AnswerFanOut[];
  /** The follow-up questions ChatGPT suggested after the answer; empty for other platforms. */
  follow_up_questions: string[];
}

export interface AnswersPage {
  answers: AnswerItem[];
  /** Pass as `cursor` for the next page; null on the last one. */
  next_cursor: string | null;
  /** Set when the brand's sentiment analysis is off: every sentiment is null. */
  sentiment_note?: string;
}

interface AnswerRow {
  id: string;
  prompt_id: string;
  created_at: string;
  platform: string;
  model_used: string | null;
  region: string | null;
  response: string | null;
  citations: unknown;
  mention_count: number | null;
  mention_position: number | null;
  mentioned_entity_count: number | null;
  citation_position: number | null;
  competitor_mentions: unknown;
  search_queries: unknown;
  follow_up_questions: unknown;
  visibility_score: number | string | null;
  sentiment: string | null;
  prompts: { text?: string | null } | null;
}

interface StoredCitation {
  url?: unknown;
  title?: unknown;
}

interface StoredCompetitorMention {
  competitor_id?: unknown;
  name?: unknown;
  mention_count?: unknown;
  citation_count?: unknown;
  mention_position?: unknown;
  sentiment?: unknown;
  sentiment_reason?: unknown;
}

const count = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};
const positionOf = (value: unknown) => {
  const n = Number(value);
  return value === null || value === undefined || !Number.isFinite(n) ? null : n;
};

/** The sources an answer cites, numbered in the order it cites them. */
export function citationsOf(stored: unknown): AnswerCitation[] {
  if (!Array.isArray(stored)) return [];
  return (stored as StoredCitation[])
    .filter((c) => c && typeof c.url === 'string' && c.url)
    .map((c, i) => ({
      position: i + 1,
      url: c.url as string,
      title: typeof c.title === 'string' && c.title ? c.title : null,
    }));
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/**
 * The searches an engine ran for an answer, each once (case and spacing
 * ignored), in order: as the warehouse files give them.
 */
export function fanOutsOf(stored: unknown): AnswerFanOut[] {
  if (!Array.isArray(stored)) return [];
  const seen = new Set<string>();
  const out: AnswerFanOut[] = [];
  for (const item of stored as Record<string, unknown>[]) {
    const query = typeof item?.query === 'string' ? oneLine(item.query) : '';
    const key = query.toLowerCase();
    if (!query || seen.has(key)) continue;
    seen.add(key);
    out.push({
      query,
      engine: typeof item.engine === 'string' && item.engine ? item.engine : null,
      source_platform:
        typeof item.source_platform === 'string' && item.source_platform
          ? item.source_platform
          : null,
    });
  }
  return out;
}

/** ChatGPT's suggested follow-up questions, each once, in order. */
export function followUpsOf(stored: unknown): string[] {
  if (!Array.isArray(stored)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const text of stored) {
    const question = typeof text === 'string' ? oneLine(text) : '';
    const key = question.toLowerCase();
    if (!question || seen.has(key)) continue;
    seen.add(key);
    out.push(question);
  }
  return out;
}

/** The competitors an answer names or cites, by their current name, in the order it names them. */
export function competitorsOf(
  stored: unknown,
  names: Map<string, string>,
  sentimentOn = true,
): AnswerCompetitor[] {
  if (!Array.isArray(stored)) return [];
  return (stored as StoredCompetitorMention[])
    .filter(
      (c) => c && c.competitor_id && (count(c.mention_count) > 0 || count(c.citation_count) > 0),
    )
    .map((c) => {
      const id = String(c.competitor_id);
      return {
        competitor_id: id,
        name: names.get(id) ?? (typeof c.name === 'string' ? c.name : ''),
        mention_count: count(c.mention_count),
        citation_count: count(c.citation_count),
        position: positionOf(c.mention_position),
        sentiment: sentimentOn && isMentionSentiment(c.sentiment) ? c.sentiment : null,
        sentiment_reason:
          sentimentOn && isMentionSentiment(c.sentiment) && typeof c.sentiment_reason === 'string'
            ? c.sentiment_reason
            : null,
      };
    })
    .sort(
      (a, b) =>
        (a.position ?? Number.POSITIVE_INFINITY) - (b.position ?? Number.POSITIVE_INFINITY) ||
        a.name.localeCompare(b.name),
    );
}

/** The columns `run` is counted from. */
type RunRow = Pick<
  AnswerRow,
  'id' | 'prompt_id' | 'platform' | 'model_used' | 'region' | 'created_at'
>;

/** A day's answers to one prompt on one engine, model and location: what `run` counts in. */
function runKey(row: RunRow): string {
  const day = new Date(row.created_at).toISOString().slice(0, 10);
  return `${row.prompt_id}|${row.platform}|${row.model_used ?? ''}|${row.region ?? ''}|${day}`;
}

/** Prompt ids per read of a page's runs. */
const RUN_PROMPT_CHUNK = 100;
/** PostgREST's most rows a read returns. */
const RUN_READ_PAGE = 1000;

/**
 * Each answer's `run` on a page: its place among its UTC day's answers to
 * the same prompt, engine, model and location, in the page's own order
 * (created_at, id). Reads the brand's answers to the page's prompts from the
 * first answer's day start to the last answer, so an answer whose day began
 * on an earlier page counts that day's earlier ones too.
 */
export async function runsOfPage(
  brandId: string,
  page: RunRow[],
  platform?: string,
): Promise<Map<string, number>> {
  const runs = new Map<string, number>();
  if (page.length === 0) return runs;
  const from = `${new Date(page[0].created_at).toISOString().slice(0, 10)}T00:00:00Z`;
  const to = page[page.length - 1].created_at;
  const wanted = new Set(page.map((row) => row.id));
  const promptIds = [...new Set(page.map((row) => row.prompt_id))];
  const seen = new Map<string, number>();
  for (let i = 0; i < promptIds.length; i += RUN_PROMPT_CHUNK) {
    for (let start = 0; ; start += RUN_READ_PAGE) {
      let query = supabaseAdmin
        .from('prompt_results')
        .select('id, prompt_id, platform, model_used, region, created_at')
        .eq('brand_id', brandId)
        .in('prompt_id', promptIds.slice(i, i + RUN_PROMPT_CHUNK))
        .gte('created_at', from)
        .lte('created_at', to);
      if (platform) query = query.eq('platform', platform);
      const { data, error } = await query
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(start, start + RUN_READ_PAGE - 1);
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as unknown as RunRow[];
      for (const row of rows) {
        const key = runKey(row);
        const run = (seen.get(key) ?? 0) + 1;
        seen.set(key, run);
        if (wanted.has(row.id)) runs.set(row.id, run);
      }
      if (rows.length < RUN_READ_PAGE) break;
    }
  }
  return runs;
}

/** The competitor ids a page of answers names, for one read of their current names. */
function competitorIdsOf(rows: AnswerRow[]): string[] {
  const ids = new Set<string>();
  for (const row of rows) {
    if (!Array.isArray(row.competitor_mentions)) continue;
    for (const c of row.competitor_mentions as StoredCompetitorMention[]) {
      if (c?.competitor_id) ids.add(String(c.competitor_id));
    }
  }
  return [...ids];
}

/**
 * One page of a brand's AI answers. Null when the brand isn't the key's
 * organization's, or the key's owner may not use it: the route answers 404.
 * Every read is limited to the brand found in the key's organization; the
 * answers' own read joins brands on the organization as well.
 */
export async function listAnswersFor(
  auth: McpAuthContext,
  params: ListAnswersParams,
): Promise<AnswersPage | null> {
  if (!auth.organizationId) return null;

  const { data: brand, error: brandError } = await supabaseAdmin
    .from('brands')
    .select('id, sentiment_enabled')
    .eq('id', params.brandId)
    .eq('organization_id', auth.organizationId)
    .maybeSingle();
  if (brandError) throw new Error(brandError.message);
  if (!brand || !(await mayUseBrand(auth, brand.id as string))) return null;
  const sentimentOn = (brand as { sentiment_enabled?: boolean | null }).sentiment_enabled !== false;

  const limit = Math.min(Math.max(params.limit ?? ANSWERS_DEFAULT_LIMIT, 1), ANSWERS_MAX_LIMIT);

  let query = supabaseAdmin
    .from('prompt_results')
    .select(
      'id, prompt_id, created_at, platform, model_used, region, response, citations, ' +
        'mention_count, mention_position, mentioned_entity_count, citation_position, ' +
        'competitor_mentions, visibility_score, sentiment, search_queries, follow_up_questions, ' +
        'prompts!prompt_results_prompt_id_fkey(text), ' +
        'brands!prompt_results_brand_id_fkey!inner(organization_id)',
    )
    .eq('brand_id', brand.id as string)
    .eq('brands.organization_id', auth.organizationId);
  if (params.dateFrom) query = query.gte('created_at', params.dateFrom);
  const dateTo = expandDateToEndOfDay(params.dateTo);
  if (dateTo) query = query.lte('created_at', dateTo);
  if (params.platform) query = query.eq('platform', params.platform);
  if (params.promptId) query = query.eq('prompt_id', params.promptId);
  if (params.cursor) {
    // Both values were checked in decodeAnswersCursor: a timestamp and a uuid.
    const { created_at, id } = params.cursor;
    query = query.or(
      `created_at.gt."${created_at}",and(created_at.eq."${created_at}",id.gt.${id})`,
    );
  }

  const { data, error } = await query
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(limit + 1);
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as unknown as AnswerRow[];
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  const nextCursor =
    rows.length > limit && last
      ? encodeAnswersCursor({ created_at: last.created_at, id: last.id })
      : null;

  const runs = await runsOfPage(brand.id as string, page, params.platform);

  const competitorIds = competitorIdsOf(page);
  const names = new Map<string, string>();
  if (competitorIds.length > 0) {
    const { data: competitors, error: competitorsError } = await supabaseAdmin
      .from('competitors')
      .select('id, name')
      .eq('brand_id', brand.id as string)
      .in('id', competitorIds);
    if (competitorsError) throw new Error(competitorsError.message);
    for (const c of (competitors ?? []) as { id: string; name: string }[]) names.set(c.id, c.name);
  }

  return {
    answers: page.map((row) => ({
      id: row.id,
      prompt: { id: row.prompt_id, text: row.prompts?.text ?? null },
      platform: row.platform,
      model: row.model_used,
      region: row.region,
      created_at: row.created_at,
      run: runs.get(row.id) ?? 1,
      response: row.response ?? '',
      citations: citationsOf(row.citations),
      brand: {
        mention_count: row.mention_count ?? 0,
        position: row.mention_position,
        brands_named: row.mentioned_entity_count,
        citation_position: row.citation_position ?? null,
      },
      competitors: competitorsOf(row.competitor_mentions, names, sentimentOn),
      visibility_score: count(row.visibility_score),
      sentiment: sentimentOn && isMentionSentiment(row.sentiment) ? row.sentiment : null,
      fan_outs: fanOutsOf(row.search_queries),
      follow_up_questions: followUpsOf(row.follow_up_questions),
    })),
    next_cursor: nextCursor,
    ...(sentimentOn ? {} : { sentiment_note: SENTIMENT_OFF_NOTE }),
  };
}
