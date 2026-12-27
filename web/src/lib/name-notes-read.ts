import type { createClient } from '@/lib/supabase/server';
import { extractHostname, normalizeDomain } from '@/lib/citations/classify';
import { mentionsWindow, type MentionsQuery } from '@/lib/mentions-filters';
import {
  MENTIONS_PAGE_SIZE,
  NO_COMPETITOR,
  type MentionRow,
  type MentionsTableState,
} from '@/lib/mentions-list';
import type { CompetitorMention, NameNote } from '@/types';

/**
 * The answers whose brand name likely means another company, a person or a
 * place (prompt_result_name_notes, 00749; #3533). The server judges each
 * answer when it stores it (server/src/lib/brand-confusion.js). Read with the
 * caller's client, so row-level security keeps them to the caller's brands,
 * and always by brand.
 *
 * A note is dropped when its site has since been saved as one of the brand's.
 */

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** The newest notes a window reads (PostgREST returns no more rows than this). */
const MAX_NOTES = 1000;

/** A row's note; null for one that can't be read or whose site is the brand's own by now. */
export function parseNameNote(
  raw: { reason: string; host: string | null },
  brandDomains: string[],
): NameNote | null {
  if (raw.reason === 'person' || raw.reason === 'place') return { reason: raw.reason, host: null };
  if (raw.reason !== 'site' || !raw.host) return null;
  const host = extractHostname(raw.host);
  if (!host) return null;
  const own = brandDomains
    .map(normalizeDomain)
    .some((domain) => domain && (host === domain || host.endsWith(`.${domain}`)));
  return own ? null : { reason: 'site', host };
}

async function readBrandDomains(supabase: Supabase, brandId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('brand_domains')
    .select('domain')
    .eq('brand_id', brandId);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => row.domain);
}

/**
 * The notes of one answer, or of one prompt's answers, by answer id. Empty on
 * a failed read (a web build before 00749): the answer shows without its note.
 */
export async function readNameNotes(
  supabase: Supabase,
  brandId: string,
  of: { resultId: string } | { promptId: string },
): Promise<Map<string, NameNote>> {
  const notes = new Map<string, NameNote>();
  try {
    const base = supabase
      .from('prompt_result_name_notes')
      .select('prompt_result_id, reason, host')
      .eq('brand_id', brandId);
    const { data, error } = await (
      'resultId' in of
        ? base.eq('prompt_result_id', of.resultId)
        : base.eq('prompt_id', of.promptId).order('created_at', { ascending: false })
    ).limit(MAX_NOTES);
    if (error || !data?.length) return notes;
    const domains = await readBrandDomains(supabase, brandId);
    for (const row of data) {
      const note = parseNameNote(row, domains);
      if (note) notes.set(row.prompt_result_id, note);
    }
  } catch {
    return new Map();
  }
  return notes;
}

interface NotedAnswer {
  reason: string;
  host: string | null;
  prompt_results: {
    id: string;
    created_at: string;
    prompt_id: string;
    platform: string;
    model_used: string | null;
    region: string | null;
    sentiment: MentionRow['sentiment'];
    mention_count: number;
    mention_position: number | null;
    mentioned_entity_count: number | null;
    competitor_mentions: CompetitorMention[] | null;
    prompts: { text: string; topic_id: string | null; topics: { name: string } | null };
  };
}

/**
 * The flagged answers among the ones the Mentions table lists: the same
 * window, page filters and table filters as mentions_list, without their
 * passage (`excerpt` is empty). In the table's order, grouped when it groups.
 */
export async function readNotedMentions(
  supabase: Supabase,
  brandId: string,
  query: MentionsQuery,
  table: MentionsTableState,
): Promise<MentionRow[]> {
  const { start, end } = mentionsWindow(query);
  let read = supabase
    .from('prompt_result_name_notes')
    .select(
      'reason, host, prompt_results!prompt_result_name_notes_prompt_result_id_fkey!inner(' +
        'id, created_at, prompt_id, platform, model_used, region, sentiment, mention_count, ' +
        'mention_position, mentioned_entity_count, competitor_mentions, ' +
        'prompts!prompt_results_prompt_id_fkey!inner(text, topic_id, topics!prompts_topic_id_fkey(name)))',
    )
    .eq('brand_id', brandId)
    .gte('created_at', start.toISOString())
    .lt('created_at', end.toISOString())
    .gt('prompt_results.mention_count', 0)
    .neq('prompt_results.platform', 'chatgpt-shopping');
  if (query.platform) read = read.eq('prompt_results.platform', query.platform);
  if (query.region) read = read.eq('prompt_results.region', query.region);
  const { data, error } = await read.order('created_at', { ascending: false }).limit(MAX_NOTES);
  if (error) throw new Error(error.message);
  const noted = (data ?? []) as unknown as NotedAnswer[];
  if (noted.length === 0) return [];

  const domains = await readBrandDomains(supabase, brandId);
  const search = query.search?.trim().toLowerCase();
  const rows: MentionRow[] = [];
  for (const { reason, host, prompt_results: answer } of noted) {
    const nameNote = parseNameNote({ reason, host }, domains);
    if (!nameNote) continue;
    const { prompts: prompt } = answer;
    if (query.topicId && prompt.topic_id !== query.topicId) continue;
    if (search && !prompt.text.toLowerCase().includes(search)) continue;
    // As mentions_list: neutral is any answer not rated positive or negative.
    const tone =
      answer.sentiment === 'positive' || answer.sentiment === 'negative'
        ? answer.sentiment
        : 'neutral';
    if (table.sentiment && tone !== table.sentiment) continue;
    const coMentioned = (answer.competitor_mentions ?? [])
      .filter((c) => c.competitor_id && c.mention_count > 0)
      .map((c) => ({
        competitorId: c.competitor_id,
        name: c.name,
        position: c.mention_position ?? null,
      }))
      .sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity));
    if (table.competitor === NO_COMPETITOR) {
      if (coMentioned.length > 0) continue;
    } else if (table.competitor && !coMentioned.some((c) => c.competitorId === table.competitor)) {
      continue;
    }
    rows.push({
      id: answer.id,
      createdAt: answer.created_at,
      promptId: answer.prompt_id,
      promptText: prompt.text,
      topicId: prompt.topic_id,
      topicName: prompt.topics?.name ?? null,
      platform: answer.platform,
      model: answer.model_used,
      region: answer.region,
      sentiment: answer.sentiment,
      occurrences: answer.mention_count,
      position: answer.mention_position,
      brandsNamed: answer.mentioned_entity_count,
      coMentioned,
      excerpt: '',
      groupKey:
        table.group === 'prompt'
          ? answer.prompt_id
          : table.group === 'platform'
            ? answer.platform
            : null,
      groupCount: null,
      nameNote,
    });
  }
  return inTableOrder(rows, table);
}

const TONE_ORDER = { negative: 0, neutral: 1, positive: 2 } as const;

/** The rows in the table's sort; with grouping, the largest group first, as mentions_list. */
function inTableOrder(rows: MentionRow[], table: MentionsTableState): MentionRow[] {
  const sizes = new Map<string, number>();
  for (const { groupKey } of rows)
    if (groupKey) sizes.set(groupKey, (sizes.get(groupKey) ?? 0) + 1);
  const text = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return rows
    .map((row) => ({ ...row, groupCount: row.groupKey ? sizes.get(row.groupKey)! : null }))
    .sort(
      (a, b) =>
        (b.groupCount ?? 0) - (a.groupCount ?? 0) ||
        text(a.groupKey ?? '', b.groupKey ?? '') ||
        (table.sort === 'negative'
          ? TONE_ORDER[a.sentiment ?? 'neutral'] - TONE_ORDER[b.sentiment ?? 'neutral']
          : 0) ||
        (table.sort === 'co_mentions' ? b.coMentioned.length - a.coMentioned.length : 0) ||
        (table.sort === 'oldest' ? 1 : -1) * text(a.createdAt, b.createdAt) ||
        text(a.id, b.id),
    );
}

/** One page of the flagged answers. */
export function pageOfNameNotes(rows: MentionRow[], page: number): MentionRow[] {
  const start = Math.max(0, page) * MENTIONS_PAGE_SIZE;
  return rows.slice(start, start + MENTIONS_PAGE_SIZE);
}
