'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createTopic } from '@/lib/actions/topic';
import { TOPIC_NAME_CHARS } from '@/lib/topic-names';
import { API_BASE_URL } from '@/config/api';
import { noteSuggestions, noteSuggestionsById } from '@/lib/activity-log/suggestions';
import { NO_ANSWER, responseFailure, type ReadFailure } from '@/lib/api-failure';

const AEO_SERVER_URL = API_BASE_URL;

/**
 * The catalog category behind a topic suggested from it (AC plan P-8): its
 * live products and how many are in stock. No topic covers it yet.
 */
export interface CatalogTopicSourceData {
  category: string;
  categoryId: string;
  products: number;
  inStock: number;
}

/**
 * The brand's Search Console behind a topic suggested from it (topic plan
 * item 4): the strongest search no topic covers, and its impressions over
 * the last 28 days.
 */
export interface GscTopicSourceData {
  query: string;
  impressions: number;
}

/**
 * The brand's GA4 behind a topic suggested from it (topic plan item 4): the
 * busiest landing page whose subject no topic covers, its title when the
 * page could be read, and its sessions over the last 28 days.
 */
export interface GaTopicSourceData {
  page: string;
  title?: string;
  sessions: number;
}

/**
 * The AI search behind a topic suggested from it (2026-12-11): a search AI
 * engines made while answering the brand's prompts, and in how many answers.
 */
export interface FanoutTopicSourceData {
  query: string;
  answers: number;
}

/**
 * Where a suggestion comes from, with its evidence: the model's idea, or the
 * brand's own data (its catalog, Search Console, GA4, or the searches AI
 * engines made answering its prompts). The evidence is null on a database
 * without 00525, which stores none.
 */
export type TopicSuggestionSourced =
  | { source: 'llm'; sourceData: null }
  | { source: 'catalog'; sourceData: CatalogTopicSourceData | null }
  | { source: 'gsc'; sourceData: GscTopicSourceData | null }
  | { source: 'ga'; sourceData: GaTopicSourceData | null }
  | { source: 'fanout'; sourceData: FanoutTopicSourceData | null };

export type TopicSuggestionSource = TopicSuggestionSourced['source'];

export type TopicSuggestion = {
  id: string;
  brandId: string;
  name: string;
  reason: string | null;
  status: 'new' | 'added' | 'dismissed';
  generatedAt: string;
} & TopicSuggestionSourced;

interface SuggestionRow {
  id: string;
  brand_id: string;
  name: string;
  reason: string | null;
  source: string;
  source_data?: unknown;
  status: 'new' | 'added' | 'dismissed';
  generated_at: string;
}

/** The measured first, as the refresh writes them, then the model's ideas. */
const SOURCE_ORDER: Record<TopicSuggestionSource, number> = {
  catalog: 0,
  gsc: 1,
  ga: 2,
  fanout: 3,
  llm: 4,
};

/** A row's source and its evidence, only in its own shape; anything else is the model's idea. */
function sourcedOf(row: SuggestionRow): TopicSuggestionSourced {
  const data =
    row.source_data && typeof row.source_data === 'object'
      ? (row.source_data as Record<string, unknown>)
      : {};
  const text = (key: string) => (typeof data[key] === 'string' ? (data[key] as string) : null);
  const count = (key: string) =>
    typeof data[key] === 'number' && Number.isFinite(data[key]) ? (data[key] as number) : null;
  switch (row.source) {
    case 'catalog':
      return {
        source: 'catalog',
        sourceData: text('category') === null ? null : (data as unknown as CatalogTopicSourceData),
      };
    case 'gsc': {
      const query = text('query');
      const impressions = count('impressions');
      return {
        source: 'gsc',
        sourceData: query !== null && impressions !== null ? { query, impressions } : null,
      };
    }
    case 'ga': {
      const page = text('page');
      const sessions = count('sessions');
      const title = text('title');
      return {
        source: 'ga',
        sourceData:
          page !== null && sessions !== null
            ? { page, ...(title ? { title } : {}), sessions }
            : null,
      };
    }
    case 'fanout': {
      const query = text('query');
      const answers = count('answers');
      return {
        source: 'fanout',
        sourceData: query !== null && answers !== null ? { query, answers } : null,
      };
    }
    default:
      return { source: 'llm', sourceData: null };
  }
}

function mapRow(row: SuggestionRow): TopicSuggestion {
  return {
    id: row.id,
    brandId: row.brand_id,
    name: row.name,
    reason: row.reason,
    ...sourcedOf(row),
    status: row.status,
    generatedAt: row.generated_at,
  };
}

/** One batch's rows read back in no set order: the measured first, each kind as written. */
function mapRows(rows: SuggestionRow[]): TopicSuggestion[] {
  return rows
    .map(mapRow)
    .map((suggestion, index) => ({ suggestion, index }))
    .sort(
      (a, b) =>
        SOURCE_ORDER[a.suggestion.source] - SOURCE_ORDER[b.suggestion.source] || a.index - b.index,
    )
    .map(({ suggestion }) => suggestion);
}

async function getSession() {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');
  return session;
}

export type TopicSuggestionsRead = { ok: true; suggestions: TopicSuggestion[] } | ReadFailure;

/**
 * The brand's open topic suggestions. A failure comes back as a value, never
 * thrown: production hides a thrown message (React's #441), and an API that
 * didn't answer is marked retryable for the card's one automatic retry.
 */
export async function getTopicSuggestions(brandId: string): Promise<TopicSuggestionsRead> {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return { ok: false, failure: 'session', retryable: false };
  try {
    const res = await fetch(`${AEO_SERVER_URL}/api/topics/suggestions/${brandId}`, {
      headers: { Authorization: `Bearer ${session.access_token}` },
      cache: 'no-store',
      // Read-only lookup — a hung upstream must not pin the suggestions card
      // (and the serialized server-action queue behind it) indefinitely.
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return await responseFailure(res);
    const data = (await res.json()) as { suggestions: SuggestionRow[] };
    return { ok: true, suggestions: mapRows(data.suggestions) };
  } catch {
    // No answer, or one cut off: a dropped connection or the timeout.
    return NO_ANSWER;
  }
}

export async function refreshTopicSuggestions(brandId: string): Promise<TopicSuggestion[]> {
  const session = await getSession();
  const res = await fetch(`${AEO_SERVER_URL}/api/topics/suggestions/${brandId}/refresh`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.access_token}` },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Server error: ${res.status}`);
  }
  const data = (await res.json()) as { suggestions: SuggestionRow[] };
  return mapRows(data.suggestions);
}

export async function dismissTopicSuggestion(suggestionId: string): Promise<{ success: boolean }> {
  const session = await getSession();
  const res = await fetch(`${AEO_SERVER_URL}/api/topics/suggestions/${suggestionId}/dismiss`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.access_token}` },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Server error: ${res.status}`);
  }
  try {
    noteSuggestionsById(await createClient(), {
      kind: 'topic',
      decision: 'dismissed',
      ids: [suggestionId],
    });
  } catch (err) {
    console.error('Activity log: could not note a topic dismissed:', err);
  }
  return res.json();
}

/**
 * Accept a suggestion: create exactly ONE topic via the singular createTopic
 * action (never the plural createTopics, which replaces the brand's whole
 * topic list), then ack the server so the suggestion moves to `added`.
 */
export async function acceptTopicSuggestion(suggestionId: string): Promise<{ topicId: string }> {
  const session = await getSession();
  const supabase = await createClient();

  const { data: row, error: rowErr } = await supabase
    .from('topic_suggestions')
    .select('id, brand_id, name')
    .eq('id', suggestionId)
    .eq('status', 'new')
    .single();
  if (rowErr || !row) {
    throw new Error('Suggestion not found or already processed');
  }

  // A suggestion's name is the model's: cut to fit, not refused.
  const topic = await createTopic(row.brand_id, row.name.trim().slice(0, TOPIC_NAME_CHARS));

  const ack = await fetch(`${AEO_SERVER_URL}/api/topics/suggestions/${suggestionId}/accept`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ topicId: topic.id }),
  });
  if (!ack.ok) {
    console.error('[topic-suggestions] accept ack failed:', await ack.text().catch(() => ''));
  }

  noteSuggestions(supabase, {
    kind: 'topic',
    decision: 'accepted',
    brandId: row.brand_id,
    count: 1,
  });
  revalidatePath('/dashboard/prompts/topics');
  return { topicId: topic.id };
}
