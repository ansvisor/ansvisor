'use server';

import { revalidatePath } from 'next/cache';
import { analyzeNewPrompts } from '@/lib/actions/tracking';
import { createClient } from '@/lib/supabase/server';
import { addPromptToSet, type PromptAddFailureCode } from '@/lib/actions/prompt';
import { addPromptTargetUrl } from '@/lib/actions/prompt-workflow';
import { API_BASE_URL } from '@/config/api';
// This file is `'use server'`, so the guards that go with these types live
// in a plain module (every runtime export here must be a server action).
import {
  promptSourceData,
  type PromptSuggestionSource,
  type SuggestionSourceData,
} from '@/lib/prompt-suggestion-source';
import { pageOrigin, suggestionOrigin } from '@/lib/prompt-origin';
import { assertWritable } from '@/lib/subscription-guard';
import {
  NO_ANSWER,
  apiFailure,
  isTransientStatus,
  responseFailure,
  type ReadFailure,
} from '@/lib/api-failure';
import { NO_TOPICS, NO_TOPICS_MESSAGE } from '@/lib/topics-required';
import { LIST_FULL, mostSearchedFirst } from '@/lib/prompts/suggestion-batches';
import {
  isExpiredBusinessHubSuggestion,
  readAllSuggestionPages,
} from '@/lib/prompts/suggestion-export';
import type { SuggestionCount } from '@/lib/prompts/suggestion-counts';
import {
  isWritingRefusal,
  type WritingRefusal,
  type WritingUsage,
} from '@/lib/prompts/writing-limits';
import {
  NO_CATALOG,
  NO_SOURCE_DATA,
  pendingSources,
  type DataSourceCounts,
  type SuggestionFrom,
} from '@/lib/prompts/suggestion-source';
import { PROMPT_TEXT_MAX, cleanPromptText } from '@/lib/prompt-text';
import { businessHubEnabled } from '@/lib/business-hub/flag';
import { lockSuggestions, type LockedPreview } from '@/lib/prompts/locked-preview';
import { readLockedPreviewState } from '@/lib/prompts/locked-preview-read';
import { parseFunnelStage, type FunnelStage, type SuggestionStage } from '@/lib/funnel-stages';
import {
  ensurePromptSet,
  getBrandContext,
  importPromptRowsWith,
  planPromptEngines,
  type ImportPromptRow,
} from '@/lib/prompt-writes';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { cleanPickedEngines, type PickedPromptEngines } from '@/lib/prompt-engines';
import { recordSection } from '@/lib/perf/read-timing';
import { recordPromptChange, sessionActorId } from '@/lib/activity-log/record';
import { noteSuggestions, noteSuggestionsById } from '@/lib/activity-log/suggestions';
import {
  linkSuggestionsToTopic,
  readBrandTopics,
  topicForSuggestion,
  type SuggestionTopic,
} from '@/lib/topics/suggested-topics';

const AEO_SERVER_URL = API_BASE_URL;

export interface PromptSuggestion {
  id: string;
  brandId: string;
  suggestedText: string;
  topicName: string | null;
  topicId: string | null;
  reason: string | null;
  estVolume: number | null;
  /** 0–1, how closely it fits the brand (VIS-011); null before 00138. */
  relevance: number | null;
  source: PromptSuggestionSource;
  sourceData: SuggestionSourceData | null;
  /**
   * The funnel stage it was written for, when New prompts asked one
   * (00608); null or absent for one written without.
   */
  funnelStage?: FunnelStage | null;
  /** The keyword import that wrote it (#3645); null or absent for any other. */
  keywordImportId?: string | null;
  status: 'new' | 'added' | 'dismissed';
  generatedAt: string;
  expiresAt: string;
  /**
   * Locked at the plan's prompt limit (#3810): its text is a placeholder
   * from the server and only its funnel stage is real. Absent otherwise.
   */
  locked?: true;
}

interface SuggestionRow {
  id: string;
  brand_id: string;
  suggested_text: string;
  topic_name: string | null;
  topic_id: string | null;
  reason: string | null;
  est_volume: number | null;
  relevance?: number | null;
  source: PromptSuggestionSource;
  source_data: SuggestionSourceData | null;
  funnel_stage?: string | null;
  keyword_import_id?: string | null;
  status: 'new' | 'added' | 'dismissed';
  generated_at: string;
  expires_at: string;
}

function mapRow(row: SuggestionRow): PromptSuggestion {
  return {
    id: row.id,
    brandId: row.brand_id,
    suggestedText: row.suggested_text,
    topicName: row.topic_name,
    topicId: row.topic_id,
    reason: row.reason,
    estVolume: row.est_volume,
    relevance: row.relevance ?? null,
    source: row.source,
    sourceData: row.source_data ?? null,
    funnelStage: parseFunnelStage(row.funnel_stage) ?? null,
    keywordImportId: row.keyword_import_id ?? null,
    status: row.status,
    generatedAt: row.generated_at,
    expiresAt: row.expires_at,
  };
}

async function getSession() {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');
  return session;
}

export type PromptSuggestionsRead =
  | {
      ok: true;
      suggestions: PromptSuggestion[];
      stale: boolean;
      /**
       * Whether the brand ever had a list of suggestions, decided or not.
       * False on a first visit: the Suggestions tab then writes the first list.
       */
      everGenerated: boolean;
      /**
       * Whether ChatGPT Business Hub's topics can be turned into suggestions
       * here (BUSINESS_HUB_ENABLED, read on the server): the list's From
       * ChatGPT Business Hub button.
       */
      businessHub: boolean;
      /**
       * The card under the locked rows, when the workspace tracks every
       * prompt its plan allows (#3810); null when nothing is locked.
       */
      lockedPreview: LockedPreview | null;
    }
  | ReadFailure;

/**
 * The list as it may reach the page: past the plan's prompt limit, every
 * row after the first few is locked on the server (lockSuggestions), so its
 * text never leaves it. As it was otherwise.
 */
async function lockAtLimit(
  supabase: Awaited<ReturnType<typeof createClient>>,
  brandId: string,
  list: PromptSuggestion[],
  read = readLockedPreviewState(supabase, brandId),
): Promise<{ suggestions: PromptSuggestion[]; lockedPreview: LockedPreview | null }> {
  const state = await read;
  if (!state) return { suggestions: list, lockedPreview: null };
  return lockSuggestions(list, state);
}

/**
 * The brand's open suggestions. A failure comes back as a value, never
 * thrown: production hides a thrown message (React's #441), and an API that
 * didn't answer is marked retryable for the card's one automatic retry.
 */
export async function getPromptSuggestions(brandId: string): Promise<PromptSuggestionsRead> {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return { ok: false, failure: 'session', retryable: false };
  // Read beside the list, not after it. It never rejects (null when unread).
  const lockState = readLockedPreviewState(supabase, brandId);
  try {
    const res = await fetch(`${AEO_SERVER_URL}/api/prompts/suggestions/${brandId}`, {
      headers: { Authorization: `Bearer ${session.access_token}` },
      cache: 'no-store',
      // Read-only cache lookup — a hung upstream must not pin the suggestions
      // card (and the serialized server-action queue behind it) indefinitely.
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return await responseFailure(res);
    const data = (await res.json()) as {
      suggestions: SuggestionRow[];
      stale: boolean;
      everGenerated?: boolean;
    };
    const { suggestions, lockedPreview } = await lockAtLimit(
      supabase,
      brandId,
      mostSearchedFirst(data.suggestions.map(mapRow)),
      lockState,
    );
    return {
      ok: true,
      suggestions,
      lockedPreview,
      stale: data.stale,
      // An older API without the field: treat the brand as having had a list.
      everGenerated: data.everGenerated !== false,
      businessHub: businessHubEnabled(),
    };
  } catch {
    // No answer, or one cut off: a dropped connection or the timeout.
    return NO_ANSWER;
  }
}

/**
 * Every open suggestion of the brand, for Suggestions' Export CSV: the same
 * rows getPromptSuggestions lists, read page by page past the 1000 rows one
 * read returns. Read as the person (row-level security), so another
 * workspace's brand reads nothing. Throws when a read fails.
 */
export async function readAllPromptSuggestions(brandId: string): Promise<PromptSuggestion[]> {
  const supabase = await createClient();
  const now = Date.now();
  const rows = await readAllSuggestionPages<SuggestionRow>(async (from, to) => {
    const { data, error } = await supabase
      .from('prompt_suggestions')
      .select('*')
      .eq('brand_id', brandId)
      .eq('status', 'new')
      // A fixed order, so the pages don't shuffle between reads.
      .order('generated_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to);
    return { data: (data ?? null) as SuggestionRow[] | null, error };
  });
  const open = rows.filter((row) => !isExpiredBusinessHubSuggestion(row, now)).map(mapRow);
  // Past the plan's limit the file holds what the list shows readable (#3810).
  const { suggestions } = await lockAtLimit(supabase, brandId, open);
  return suggestions.filter((s) => !s.locked);
}

export type RefreshPromptSuggestionsResult =
  | { ok: true; suggestions: PromptSuggestion[]; lockedPreview: LockedPreview | null }
  | {
      ok: false;
      failure:
        | typeof NO_TOPICS
        | typeof LIST_FULL
        | typeof NO_CATALOG
        | typeof NO_SOURCE_DATA
        | WritingRefusal;
    }
  | ReadFailure;

/**
 * A fresh batch of suggestions, on top of the ones waiting; `list_full` once
 * the brand keeps the most it may (MAX_WAITING_SUGGESTIONS). Every failure
 * comes back as a value, as getPromptSuggestions' do (#1777): production hides a thrown message, so a
 * used-up AI budget, a read-only workspace or the demo brand, a role refusal
 * or an outage read as React's #441. A brand with no topic yet gets
 * `no_topics`, before anything is generated: suggestions are prompts, which
 * are grouped under topics. `language`, a code picked on the page, is the
 * one they are written in; without it, the brand's. `stage`, picked from
 * New prompts' menu, is the funnel stage they are written for (or
 * "balanced"); without it, every stage mixed, as before. `count`, picked in
 * the same menu, is how many to write (SUGGESTION_COUNTS); without it, the
 * plan's full list. `from`, picked there too, is where it comes from: the
 * catalog alone or the items picked (SuggestionFrom); without it, every source.
 */
export async function refreshPromptSuggestions(
  brandId: string,
  language?: string,
  stage?: SuggestionStage,
  count?: SuggestionCount,
  from?: SuggestionFrom,
): Promise<RefreshPromptSuggestionsResult> {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return { ok: false, failure: 'session', retryable: false };
  try {
    const res = await fetch(`${AEO_SERVER_URL}/api/prompts/suggestions/${brandId}/refresh`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
      // Each left out when not picked: JSON drops what is undefined.
      body: JSON.stringify({ language: language || undefined, stage, count, ...from }),
    });
    if (!res.ok) {
      // Read once: no_topics is this route's own, the rest are the API's shared failures.
      const body = await res.json().catch(() => ({}));
      if (body.code === NO_TOPICS) return { ok: false, failure: NO_TOPICS };
      if (body.code === LIST_FULL) return { ok: false, failure: LIST_FULL };
      if (body.code === NO_CATALOG) return { ok: false, failure: NO_CATALOG };
      if (body.code === NO_SOURCE_DATA) return { ok: false, failure: NO_SOURCE_DATA };
      if (isWritingRefusal(body.code)) return { ok: false, failure: body.code };
      return {
        ok: false,
        failure: apiFailure(res.status, body),
        retryable: isTransientStatus(res.status),
      };
    }
    const data = (await res.json()) as { suggestions: SuggestionRow[] };
    return {
      ok: true,
      ...(await lockAtLimit(supabase, brandId, mostSearchedFirst(data.suggestions.map(mapRow)))),
    };
  } catch {
    // No answer, or one cut off: a dropped connection.
    return NO_ANSWER;
  }
}

/**
 * The month's allowance of prompts AI writes for the brand's workspace
 * (owner, 2026-12-28). Null self-hosted, which has none, and when it can't
 * be read: the page then shows no count.
 */
export async function getWritingUsage(brandId: string): Promise<WritingUsage | null> {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return null;
  try {
    const res = await fetch(
      `${AEO_SERVER_URL}/api/prompts/suggestions/${encodeURIComponent(brandId)}/writing-usage`,
      { headers: { Authorization: `Bearer ${session.access_token}` } },
    );
    if (!res.ok) return null;
    const body = (await res.json()) as Partial<WritingUsage>;
    if (typeof body.limit !== 'number' || typeof body.used !== 'number' || !body.resetsAt) {
      return null;
    }
    return {
      limit: body.limit,
      used: body.used,
      remaining: body.remaining ?? Math.max(0, body.limit - body.used),
      enabled: body.enabled !== false,
      resetsAt: body.resetsAt,
    };
  } catch {
    return null;
  }
}

/**
 * How many candidates each data source has for Find New Prompts' source menu
 * (owner, 2026-12-24): read by the API from stored data, with no AI. Null
 * when it can't be read, so the menu shows no counts rather than failing.
 */
export async function getSuggestionSourceCounts(brandId: string): Promise<DataSourceCounts | null> {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return null;
  try {
    const res = await fetch(`${AEO_SERVER_URL}/api/prompts/suggestions/${brandId}/source-counts`, {
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    if (!res.ok) return null;
    const body = (await res.json()) as Partial<Omit<DataSourceCounts, 'pending'>> & {
      pending?: string[];
      tookMs?: Record<string, number>;
    };
    // How long the API's last count of each source took, in Server-Timing.
    for (const [source, ms] of Object.entries(body.tookMs ?? {})) {
      recordSection(`last_${source}`, performance.now() - ms);
    }
    const count = (n: unknown) => (typeof n === 'number' && n >= 0 ? n : null);
    return {
      gap: count(body.gap),
      gsc: count(body.gsc),
      ga: count(body.ga),
      fanout: count(body.fanout),
      followUp: count(body.followUp),
      dataSets: Array.isArray(body.dataSets?.sets) ? body.dataSets : null,
      pending: pendingSources(body.pending),
    };
  } catch {
    return null;
  }
}

export type TopUpPromptSuggestionsResult =
  | { ok: true; refreshed: false }
  | {
      ok: true;
      refreshed: true;
      suggestions: PromptSuggestion[];
      lockedPreview: LockedPreview | null;
    }
  | ReadFailure;

/**
 * The list filled up again as it runs low (owner, 2026-12-14): asked by the
 * Suggestions tab once adding leaves fewer than 20 waiting. The
 * API writes a new batch around the ones waiting at most once a day for the
 * brand, else answers `refreshed: false`. `language`, picked on the page,
 * as refreshPromptSuggestions'. `stage`, the one the list last asked for was
 * written for (owner, 2026-12-15); without it the batch is "balanced". A
 * failure comes back as a value.
 */
export async function topUpPromptSuggestions(
  brandId: string,
  language?: string,
  stage?: SuggestionStage,
): Promise<TopUpPromptSuggestionsResult> {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return { ok: false, failure: 'session', retryable: false };
  try {
    const res = await fetch(`${AEO_SERVER_URL}/api/prompts/suggestions/${brandId}/top-up`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ language: language || undefined, stage }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      return {
        ok: false,
        failure: apiFailure(res.status, body),
        retryable: isTransientStatus(res.status),
      };
    }
    const data = (await res.json()) as { refreshed: boolean; suggestions?: SuggestionRow[] };
    if (!data.refreshed) return { ok: true, refreshed: false };
    return {
      ok: true,
      refreshed: true,
      ...(await lockAtLimit(
        supabase,
        brandId,
        mostSearchedFirst((data.suggestions ?? []).map(mapRow)),
      )),
    };
  } catch {
    // No answer, or one cut off: a dropped connection.
    return NO_ANSWER;
  }
}

/** What Business Hub's topics gave: the suggestions written, and what was left out. */
export interface BusinessHubTopicsResult {
  added: number;
  /** Prompts the brand tracks already, or that a tracked prompt covers. */
  alreadyTracked: number;
  /** Prompts suggested already, or dismissed in the last 30 days. */
  alreadySuggested: number;
  /** Each topic as kept, how many it gave, and the brand's topic they went under. */
  topics: { topic: string; added: number; matchedTopic: string | null }[];
  suggestions: PromptSuggestion[];
}

export type SuggestFromBusinessHubResult =
  | { ok: true; result: BusinessHubTopicsResult }
  | { ok: false; failure: typeof NO_TOPICS }
  | ReadFailure;

/**
 * Prompts from ChatGPT Business Hub's discovery topics (Business Hub plan,
 * PR 6): two or three for each of up to five topics, written by the API as
 * suggestions kept 30 days. Every failure comes back as a value, as
 * refreshPromptSuggestions' do; a brand with no topic yet gets `no_topics`.
 * Not found while BUSINESS_HUB_ENABLED is off.
 */
export async function suggestPromptsFromBusinessHub(
  brandId: string,
  topics: string[],
  periodEnd?: string,
): Promise<SuggestFromBusinessHubResult> {
  if (!businessHubEnabled()) return { ok: false, failure: 'not_found', retryable: false };
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return { ok: false, failure: 'session', retryable: false };
  try {
    const res = await fetch(
      `${AEO_SERVER_URL}/api/prompts/suggestions/${encodeURIComponent(brandId)}/business-hub`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ topics, ...(periodEnd ? { periodEnd } : {}) }),
      },
    );
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      if (body.code === NO_TOPICS) return { ok: false, failure: NO_TOPICS };
      return {
        ok: false,
        failure: apiFailure(res.status, body),
        retryable: isTransientStatus(res.status),
      };
    }
    const data = (await res.json()) as Omit<BusinessHubTopicsResult, 'suggestions'> & {
      suggestions: SuggestionRow[];
    };
    return { ok: true, result: { ...data, suggestions: (data.suggestions ?? []).map(mapRow) } };
  } catch {
    return NO_ANSWER;
  }
}

/** A prompt By topic wrote that wasn't ticked, as keepTopicPrompts takes it. */
export interface KeptTopicPrompt {
  text: string;
  /** The brand's topic it was written for; the API checks it is the brand's. */
  topicId?: string;
  topic?: string;
  stage?: FunnelStage | null;
}

export type KeepTopicPromptsResult =
  | { ok: true; added: number; suggestions: PromptSuggestion[] }
  | ReadFailure;

/**
 * The prompts By topic wrote that weren't ticked, kept as suggestions once
 * Add selected added the rest (owner, 2026-12-14), so they aren't lost. One
 * the brand tracks, or one suggested already, is left out by the API. A
 * failure comes back as a value.
 */
export async function keepTopicPrompts(
  brandId: string,
  prompts: KeptTopicPrompt[],
): Promise<KeepTopicPromptsResult> {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return { ok: false, failure: 'session', retryable: false };
  try {
    const res = await fetch(
      `${AEO_SERVER_URL}/api/prompts/suggestions/${encodeURIComponent(brandId)}/keep`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ prompts }),
      },
    );
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      return {
        ok: false,
        failure: apiFailure(res.status, body),
        retryable: isTransientStatus(res.status),
      };
    }
    const data = (await res.json()) as { added: number; suggestions: SuggestionRow[] };
    return { ok: true, added: data.added, suggestions: (data.suggestions ?? []).map(mapRow) };
  } catch {
    return NO_ANSWER;
  }
}

export async function dismissSuggestion(suggestionId: string): Promise<{ success: boolean }> {
  const session = await getSession();
  const res = await fetch(`${AEO_SERVER_URL}/api/prompts/suggestions/${suggestionId}/dismiss`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.access_token}` },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Server error: ${res.status}`);
  }
  await noteDismissed([suggestionId]);
  return res.json();
}

/** Dismissed at once: one row in the activity log a brand (#3891), read as the person. */
async function noteDismissed(ids: string[]): Promise<void> {
  try {
    noteSuggestionsById(await createClient(), { kind: 'prompt', decision: 'dismissed', ids });
  } catch (err) {
    console.error('Activity log: could not note suggestions dismissed:', err);
  }
}

/** Suggestions one dismiss round sends at once. */
const DISMISS_BATCH = 10;

export type DismissSuggestionsResult =
  | { ok: true; dismissed: string[]; failed: string[] }
  | { ok: false; failure: 'failed' };

/**
 * Dismisses several suggestions, each through the same route as one by one
 * (so a Search Console or Analytics one stays hidden for 30 days, as when
 * dismissed alone), a few at a time. Never throws (#1777): what couldn't be
 * dismissed is listed, and a call that couldn't start is `failed`.
 */
export async function dismissSuggestions(
  suggestionIds: string[],
): Promise<DismissSuggestionsResult> {
  try {
    const session = await getSession();
    const ids = [...new Set(suggestionIds.filter((id) => typeof id === 'string' && id))];
    const dismissed: string[] = [];
    const failed: string[] = [];
    for (let i = 0; i < ids.length; i += DISMISS_BATCH) {
      await Promise.all(
        ids.slice(i, i + DISMISS_BATCH).map(async (id) => {
          try {
            const res = await fetch(
              `${AEO_SERVER_URL}/api/prompts/suggestions/${encodeURIComponent(id)}/dismiss`,
              { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}` } },
            );
            (res.ok ? dismissed : failed).push(id);
          } catch {
            failed.push(id);
          }
        }),
      );
    }
    await noteDismissed(dismissed);
    return { ok: true, dismissed, failed };
  } catch {
    return { ok: false, failure: 'failed' };
  }
}

export type AcceptSuggestionResult =
  | {
      promptId: string;
      /** Saved waiting for a spot, not tracked (the plan was full). */
      waiting?: true;
    }
  | { error: string; code?: PromptAddFailureCode };

type ServerClient = Awaited<ReturnType<typeof createClient>>;

/**
 * Where an accepted suggestion goes: the brand's first prompt set, on the
 * platforms the person picked, else every platform the plan includes
 * (planPromptEngines; owner, 2026-12-23: never another prompt's).
 */
async function promptTarget(
  supabase: ServerClient,
  brandId: string,
  options?: { platforms?: string[]; models?: string[] },
): Promise<{ promptSetId: string; platforms: string[]; models: string[] } | { error: string }> {
  const set = await ensurePromptSet(supabase, brandId);
  if ('error' in set) return { error: set.error };

  const picked = cleanPickedEngines(options);
  if (picked) return { promptSetId: set.id, ...picked };
  const { organizationId } = await getBrandContext(supabase, brandId);
  return { promptSetId: set.id, ...planPromptEngines(await getOrgPlan(organizationId, supabase)) };
}

/**
 * The columns an accepted suggestion is read with: its prompt, topic, where
 * it came from and the funnel stage it was written for (00608), which the
 * prompt keeps (00610).
 */
const ACCEPT_COLUMNS =
  'id, brand_id, suggested_text, topic_id, topic_name, source, source_data, generated_at, funnel_stage';

/**
 * Where a prompt accepted from this row came from (prompts.source_data,
 * 00525): its catalog category or product; null for any other suggestion.
 */
function sourceOfRow(row: {
  source: unknown;
  source_data: unknown;
  generated_at: unknown;
}): ReturnType<typeof promptSourceData> {
  return promptSourceData({
    source: row.source as PromptSuggestionSource,
    sourceData: (row.source_data ?? null) as SuggestionSourceData | null,
    generatedAt: String(row.generated_at ?? ''),
  });
}

/**
 * After a prompt is added under `topic`: a topic made for it, or one the
 * suggestion wasn't linked to yet, gets the brand's other suggestions of its
 * name, so Insights groups and sends them as one topic.
 */
async function linkAddedTopic(
  supabase: ServerClient,
  brandId: string,
  row: { topic_id: unknown },
  topic: SuggestionTopic,
) {
  if (!topic.topicId || !topic.category || row.topic_id === topic.topicId) return;
  await linkSuggestionsToTopic(supabase, brandId, { id: topic.topicId, name: topic.category });
}

/** Marks the suggestion added on the server; a failure is logged, not returned. */
async function ackAccepted(accessToken: string, suggestionId: string, promptId: string) {
  const ack = await fetch(`${AEO_SERVER_URL}/api/prompts/suggestions/${suggestionId}/accept`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ promptId }),
  });
  if (!ack.ok) {
    console.error('[prompt-suggestions] accept ack failed:', await ack.text().catch(() => ''));
  }
}

/** Refused when an edited text is empty or too long. */
const EDITED_TEXT_ERROR = `Write the prompt in 1 to ${PROMPT_TEXT_MAX} characters.`;

/**
 * Add a suggestion to the tracked prompts. `text` is the suggestion as the
 * person edited it on Prompt Suggestions before adding it; without it, the
 * suggestion's own text is saved.
 */
export async function acceptSuggestion(
  suggestionId: string,
  options?: { platforms?: string[]; models?: string[]; text?: string },
): Promise<AcceptSuggestionResult> {
  // First: the suggestion's topic may be made here, before the add checks too.
  await assertWritable();
  const edited = options?.text === undefined ? undefined : cleanPromptText(options.text);
  if (edited === null) return { error: EDITED_TEXT_ERROR };
  const session = await getSession();
  const supabase = await createClient();

  const { data: row, error: rowErr } = await supabase
    .from('prompt_suggestions')
    .select(ACCEPT_COLUMNS)
    .eq('id', suggestionId)
    .eq('status', 'new')
    .single();
  if (rowErr || !row) {
    return { error: 'Suggestion not found or already processed' };
  }

  const target = await promptTarget(supabase, row.brand_id, options);
  if ('error' in target) return target;

  // A suggestion's topic is made only now, when a prompt goes under it.
  const topics = await readBrandTopics(supabase, row.brand_id);
  const topic = await topicForSuggestion(supabase, row.brand_id, row, topics);
  const result = await addPromptToSet({
    ...target,
    text: edited ?? row.suggested_text,
    category: topic.category,
    sourceData: sourceOfRow(row),
    addedFrom: suggestionOrigin(row),
    funnelStage: parseFunnelStage(row.funnel_stage as string | null),
    untilGoal: true,
  });
  if ('error' in result) {
    // A topic made for a prompt that wasn't added would sit empty.
    if (topic.madeTopicId) await supabase.from('topics').delete().eq('id', topic.madeTopicId);
    return { error: result.error, code: result.code };
  }
  await linkAddedTopic(supabase, row.brand_id, row, topic);

  // A prompt saved waiting for a spot is still the suggestion's: it is added.
  await ackAccepted(session.access_token, suggestionId, result.prompt.id);
  noteSuggestions(supabase, {
    kind: 'prompt',
    decision: 'accepted',
    brandId: row.brand_id,
    count: 1,
  });
  revalidatePath('/dashboard/prompts');
  return result.waiting
    ? { promptId: result.prompt.id, waiting: true }
    : { promptId: result.prompt.id };
}

export interface TrackSuggestionsResult {
  /** Added, in the order given: tracked, or waiting for a spot (waitingIds). */
  trackedIds: string[];
  /**
   * The ones among trackedIds saved waiting for a spot, not tracked: the
   * plan's prompt locations were full. Absent when none waits.
   */
  waitingIds?: string[];
  /** Already accepted or dismissed elsewhere: skipped, nothing to track. */
  skippedIds: string[];
  /**
   * Why the rest weren't; `code` 'plan_limit' when the plan's prompt
   * locations ran out, 'no_topics' when the brand has no topic yet.
   */
  error?: string;
  code?: PromptAddFailureCode;
}

/** More than an Opportunities item can hold: a refresh makes 25 suggestions. */
const MAX_TRACK_AT_ONCE = 25;

/**
 * Track suggestions together: an Opportunities topic's "Track N" (VIS-011),
 * and Prompt Suggestions' Add All. The suggestions and where they go are
 * read once; then each prompt is added on its own through addPromptToSet, so
 * each passes the same plan check as a single Track, and the run stops at
 * the first one that fails: the plan's prompt locations are full, or the
 * rest can't be added either. Suggestions already accepted or dismissed
 * elsewhere are skipped, not a failure. A full plan isn't a failure: the
 * rest are saved waiting for a spot (waitingIds). `texts`: the suggestions
 * edited before adding, by id; the others keep their own text.
 */
export async function trackSuggestions(
  suggestionIds: string[],
  options?: { texts?: Record<string, string>; platforms?: string[]; models?: string[] },
): Promise<TrackSuggestionsResult> {
  const ids = Array.isArray(suggestionIds)
    ? [...new Set(suggestionIds.filter((id) => typeof id === 'string'))]
    : [];
  if (ids.length === 0 || ids.length > MAX_TRACK_AT_ONCE) {
    return { trackedIds: [], skippedIds: [], error: 'Pick between 1 and 25 suggestions.' };
  }

  // First: a suggestion's topic may be made here, before each add checks too.
  await assertWritable();
  const edits = new Map<string, string>();
  for (const [id, value] of Object.entries(options?.texts ?? {})) {
    if (!ids.includes(id)) continue;
    const text = cleanPromptText(value);
    if (text === null) return { trackedIds: [], skippedIds: [], error: EDITED_TEXT_ERROR };
    edits.set(id, text);
  }
  const session = await getSession();
  const supabase = await createClient();
  const { data: rows, error: rowsErr } = await supabase
    .from('prompt_suggestions')
    .select(ACCEPT_COLUMNS)
    .in('id', ids)
    .eq('status', 'new');
  if (rowsErr) return { trackedIds: [], skippedIds: [], error: rowsErr.message };

  const byId = new Map((rows ?? []).map((r) => [r.id as string, r]));
  const skippedIds = ids.filter((id) => !byId.has(id));
  const brandIds = new Set((rows ?? []).map((r) => r.brand_id as string));
  if (brandIds.size === 0) return { trackedIds: [], skippedIds };
  if (brandIds.size > 1) {
    return { trackedIds: [], skippedIds, error: 'Track suggestions of one brand at a time.' };
  }

  const brandId = [...brandIds][0];
  const target = await promptTarget(supabase, brandId, options);
  if ('error' in target) return { trackedIds: [], skippedIds, error: target.error };

  // Read once: a suggestion's topic is made only when its prompt is added.
  const topics = await readBrandTopics(supabase, brandId);
  const linked = new Set<string>();
  const added: { id: string; promptId: string; waiting?: true }[] = [];
  let failure: { error: string; code?: PromptAddFailureCode } | undefined;
  for (const id of ids) {
    const row = byId.get(id);
    if (!row) continue;
    const topic = await topicForSuggestion(supabase, brandId, row, topics);
    const result = await addPromptToSet({
      ...target,
      text: edits.get(id) ?? (row.suggested_text as string),
      category: topic.category,
      sourceData: sourceOfRow(row),
      addedFrom: suggestionOrigin(row),
      funnelStage: parseFunnelStage(row.funnel_stage as string | null),
    });
    if ('error' in result) {
      if (topic.madeTopicId) await supabase.from('topics').delete().eq('id', topic.madeTopicId);
      failure = { error: result.error, code: result.code };
      break;
    }
    added.push({ id, promptId: result.prompt.id, waiting: result.waiting });
    // Once a topic: that links its other suggestions here too.
    if (topic.topicId && row.topic_id !== topic.topicId && !linked.has(topic.topicId)) {
      linked.add(topic.topicId);
      await linkAddedTopic(supabase, brandId, row, topic);
    }
  }

  await Promise.all(added.map((a) => ackAccepted(session.access_token, a.id, a.promptId)));
  noteSuggestions(supabase, {
    kind: 'prompt',
    decision: 'accepted',
    brandId,
    count: added.length,
  });
  if (added.length > 0) revalidatePath('/dashboard/prompts');
  const waitingIds = added.filter((a) => a.waiting).map((a) => a.id);
  return {
    trackedIds: added.map((a) => a.id),
    ...(waitingIds.length > 0 && { waitingIds }),
    skippedIds,
    ...failure,
  };
}

export interface TrackAllSuggestionsResult {
  /** Added, in the order given: tracked, or waiting for a spot (waitingIds). */
  trackedIds: string[];
  /** The ones among trackedIds saved waiting for a spot (the plan was full); absent when none. */
  waitingIds?: string[];
  /** Already accepted or dismissed elsewhere: skipped, nothing to track. */
  skippedIds: string[];
  /** Not added because the brand already tracks the text (or one before it had it); absent when none. */
  duplicateIds?: string[];
  /** Asked for with `start`, and their first run began; absent otherwise. */
  analysisStarted?: true;
  /** Why none were added; `code` 'no_topics' when the brand has no topic yet. */
  error?: string;
  code?: PromptAddFailureCode;
}

/** A suggestion as Track All reads it (ACCEPT_COLUMNS). */
interface TrackAllRow {
  id: string;
  brand_id: string;
  suggested_text: string;
  topic_id: string | null;
  topic_name: string | null;
  source: unknown;
  source_data: unknown;
  generated_at: unknown;
  funnel_stage: string | null;
}

/** A full suggestion list (the server's MAX_WAITING_SUGGESTIONS): Add All sends it in one call. */
const MAX_TRACK_ALL = 500;
/** Suggestions read per request, so the ids fit in one URL. */
const TRACK_ALL_READ = 100;
/** Suggestions marked added at once. */
const TRACK_ALL_MARK = 25;

/**
 * Prompt Suggestions' Track All, and Track on a keyword import's review: up
 * to a full list in one call, written by the bulk import's one locked
 * database call (importPromptRowsWith), so it finishes on the server even
 * when the person leaves the page. `platforms` and `models`: the ones picked
 * in the dialog; without them, as a single add, the first prompt set's
 * newest active prompt's. Past the plan's prompt locations the rest are
 * saved waiting for a spot (waitingIds). A text the brand already tracks is
 * not added and its suggestion stays (duplicateIds). `texts`: the
 * suggestions edited before adding, by id.
 */
export async function trackAllSuggestions(
  suggestionIds: string[],
  options?: {
    platforms?: string[];
    models?: string[];
    texts?: Record<string, string>;
    /** Track now: the tracked ones are asked right away, not with the next daily run. */
    start?: boolean;
    /** Pick the rest for me: toward a new brand's first 25, asked at once. */
    untilGoal?: boolean;
  },
): Promise<TrackAllSuggestionsResult> {
  const ids = Array.isArray(suggestionIds)
    ? [...new Set(suggestionIds.filter((id) => typeof id === 'string' && id))]
    : [];
  if (ids.length === 0 || ids.length > MAX_TRACK_ALL) {
    return {
      trackedIds: [],
      skippedIds: [],
      error: `Pick between 1 and ${MAX_TRACK_ALL} suggestions.`,
    };
  }
  const picked = Array.isArray(options?.platforms)
    ? {
        platforms: options.platforms.filter((p) => typeof p === 'string'),
        models: (Array.isArray(options.models) ? options.models : []).filter(
          (m) => typeof m === 'string',
        ),
      }
    : undefined;
  if (picked && picked.platforms.length === 0 && picked.models.length === 0) {
    return {
      trackedIds: [],
      skippedIds: [],
      error: 'Pick at least one platform.',
      code: 'no_platform',
    };
  }

  // First: a suggestion's topic may be made here.
  await assertWritable();
  const edits = new Map<string, string>();
  for (const [id, value] of Object.entries(options?.texts ?? {})) {
    if (!ids.includes(id)) continue;
    const text = cleanPromptText(value);
    if (text === null) return { trackedIds: [], skippedIds: [], error: EDITED_TEXT_ERROR };
    edits.set(id, text);
  }
  const supabase = await createClient();
  const rows: TrackAllRow[] = [];
  for (let i = 0; i < ids.length; i += TRACK_ALL_READ) {
    const { data, error } = await supabase
      .from('prompt_suggestions')
      .select(ACCEPT_COLUMNS)
      .in('id', ids.slice(i, i + TRACK_ALL_READ))
      .eq('status', 'new');
    if (error) return { trackedIds: [], skippedIds: [], error: error.message };
    rows.push(...((data ?? []) as unknown as TrackAllRow[]));
  }
  const byId = new Map(rows.map((r) => [r.id as string, r]));
  const skippedIds = ids.filter((id) => !byId.has(id));
  const brandIds = new Set(rows.map((r) => r.brand_id as string));
  if (brandIds.size === 0) return { trackedIds: [], skippedIds };
  if (brandIds.size > 1) {
    return { trackedIds: [], skippedIds, error: 'Track suggestions of one brand at a time.' };
  }
  const brandId = [...brandIds][0];
  const target = await promptTarget(supabase, brandId, picked);
  if ('error' in target) return { trackedIds: [], skippedIds, error: target.error };
  const { organizationId, region } = await getBrandContext(supabase, brandId);

  // A suggestion's topic, found or made once; the made ones are taken back if unused.
  const topics = await readBrandTopics(supabase, brandId);
  const wanted = ids.filter((id) => byId.has(id));
  const topicOf = new Map<string, SuggestionTopic>();
  for (const id of wanted) {
    topicOf.set(id, await topicForSuggestion(supabase, brandId, byId.get(id)!, topics));
  }
  const importRows: ImportPromptRow[] = wanted.map((id, idx) => {
    const row = byId.get(id)!;
    const topic = topicOf.get(id)!;
    return {
      idx,
      text: edits.get(id) ?? (row.suggested_text as string),
      topic: topic.category ?? null,
      ...(topic.topicId ? { topicId: topic.topicId } : {}),
      platforms: target.platforms,
      models: target.models,
      regions: [region],
      funnelStage: parseFunnelStage(row.funnel_stage as string | null),
      addedFrom: suggestionOrigin(row),
    };
  });
  const made = [...topicOf.values()].map((t) => t.madeTopicId).filter((t): t is string => !!t);
  const result = await importPromptRowsWith(supabase, brandId, importRows, {
    untilGoal: options?.untilGoal === true,
  });
  if ('error' in result) {
    if (made.length) await supabase.from('topics').delete().in('id', made);
    return {
      trackedIds: [],
      skippedIds,
      error: result.error,
      ...(result.code && { code: result.code }),
    };
  }

  const imported = new Map(result.imported.map((r) => [wanted[r.idx], r]));
  const addedIds = wanted.filter((id) => imported.has(id));
  const duplicateIds = wanted.filter((id) => !imported.has(id));
  const usedTopics = new Set(addedIds.map((id) => topicOf.get(id)!.topicId));
  const unused = made.filter((t) => !usedTopics.has(t));
  if (unused.length) await supabase.from('topics').delete().in('id', unused);

  // A catalog suggestion's prompt keeps where it came from (00525).
  await Promise.all(
    addedIds.map(async (id) => {
      const sourceData = sourceOfRow(byId.get(id)!);
      if (!sourceData) return;
      const { error } = await supabase
        .from('prompts')
        .update({ source_data: sourceData })
        .eq('id', imported.get(id)!.id);
      if (error) console.warn('[prompt-suggestions] source_data not kept:', error.message);
    }),
  );
  // Each suggestion is added, pointing at its prompt.
  const now = new Date().toISOString();
  for (let i = 0; i < addedIds.length; i += TRACK_ALL_MARK) {
    await Promise.all(
      addedIds.slice(i, i + TRACK_ALL_MARK).map(async (id) => {
        const { error } = await supabase
          .from('prompt_suggestions')
          .update({ status: 'added', added_prompt_id: imported.get(id)!.id, updated_at: now })
          .eq('id', id);
        if (error) console.error('[prompt-suggestions] not marked added:', error.message);
      }),
    );
  }
  // Once a topic: that links its other suggestions here too.
  const linked = new Set<string>();
  for (const id of addedIds) {
    const row = byId.get(id)!;
    const topic = topicOf.get(id)!;
    if (!topic.topicId || row.topic_id === topic.topicId || linked.has(topic.topicId)) continue;
    linked.add(topic.topicId);
    await linkAddedTopic(supabase, brandId, row, topic);
  }

  if (addedIds.length > 0) {
    try {
      await recordPromptChange('added', {
        organizationId,
        brandId,
        actorId: await sessionActorId(supabase),
        prompts: addedIds.map((id) => ({
          id: imported.get(id)!.id,
          text: importRows[wanted.indexOf(id)].text,
        })),
      });
    } catch (err) {
      console.error('Activity log: could not log a prompt change:', err);
    }
    noteSuggestions(supabase, {
      kind: 'prompt',
      decision: 'accepted',
      brandId,
      count: addedIds.length,
    });
    revalidatePath('/dashboard/prompts');
  }
  const waitingIds = addedIds.filter((id) => imported.get(id)!.waiting);
  // A waiting prompt isn't tracked: it gets no first run.
  const { started } =
    options?.start === true
      ? await analyzeNewPrompts(
          brandId,
          addedIds.map((id) => imported.get(id)!).flatMap((r) => (r.waiting ? [] : [r.id])),
        )
      : { started: false };
  return {
    trackedIds: addedIds,
    ...(started && { analysisStarted: true as const }),
    ...(waitingIds.length > 0 && { waitingIds }),
    skippedIds,
    ...(duplicateIds.length > 0 && { duplicateIds }),
  };
}

export interface TrackPagePromptsResult {
  /** The prompts added, in the order given: tracked, or waiting for a spot (waitingIds). */
  promptIds: string[];
  /**
   * The ones among promptIds saved waiting for a spot, not tracked
   * (the plan's prompt locations were full). Absent when none.
   */
  waitingIds?: string[];
  /**
   * Why the rest weren't; `code` 'plan_limit' when the plan's prompt
   * locations ran out, 'no_topics' when the brand has no topic yet.
   */
  error?: string;
  code?: PromptAddFailureCode;
}

/** More than a page's suggestions: it gets five. */
const MAX_PAGE_PROMPTS = 10;

/**
 * Track prompts suggested for one page (AT-006 part B2), each pointing at
 * it. Added one by one through addPromptToSet, as Insights' "Track N" does,
 * so each passes the same plan check and the run stops at the first that
 * fails. A prompt goes under the brand's topic of that name, in the brand's
 * own spelling, or a new topic made for it, as an import does. Each added
 * prompt gets the page as its target URL, so its answers show whether AI
 * cites the page; a target that can't be saved leaves the prompt tracked.
 * Their first answers come with the next tracking run. A brand with no topic
 * yet gets `no_topics` before any topic is made for it: the person adds one.
 * The prompts past the plan's limit are saved waiting for a
 * spot (waitingIds), their page target kept for when they are tracked.
 * `from`: the callers without a page, Google queries no prompt covers and
 * People Also Ask questions, kept as the prompts' source (00751).
 */
export async function trackPagePrompts(
  brandId: string,
  pageUrl: string | null,
  prompts: { text: string; topic: string }[],
  engines?: PickedPromptEngines,
  from?: 'gsc' | 'paa',
): Promise<TrackPagePromptsResult> {
  await assertWritable({ brandId });
  const wanted = (Array.isArray(prompts) ? prompts : [])
    .filter((p) => typeof p?.text === 'string' && p.text.trim())
    .slice(0, MAX_PAGE_PROMPTS);
  if (wanted.length === 0) return { promptIds: [], error: 'Pick at least one prompt.' };

  const supabase = await createClient();
  const target = await promptTarget(supabase, brandId, engines);
  if ('error' in target) return { promptIds: [], error: target.error };

  const keyOf = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ');
  const { data: topicRows, error: topicsError } = await supabase
    .from('topics')
    .select('name')
    .eq('brand_id', brandId)
    .eq('is_active', true);
  // A failed read isn't a brand without topics: the adds below say what went wrong.
  if (!topicsError && !topicRows?.length) {
    return { promptIds: [], error: NO_TOPICS_MESSAGE, code: NO_TOPICS };
  }
  const topics = new Map((topicRows ?? []).map((t) => [keyOf(t.name as string), t.name as string]));

  const promptIds: string[] = [];
  const waitingIds: string[] = [];
  let failure: { error: string; code?: PromptAddFailureCode } | undefined;
  for (const p of wanted) {
    const named = typeof p.topic === 'string' ? p.topic.trim().slice(0, 60) : '';
    let topic = named ? topics.get(keyOf(named)) : undefined;
    let madeTopicId: string | null = null;
    if (named && !topic) {
      const { data: made } = await supabase
        .from('topics')
        .insert({ brand_id: brandId, name: named, is_active: true })
        .select('id, name')
        .single();
      if (made) {
        topic = made.name as string;
        madeTopicId = made.id as string;
        topics.set(keyOf(topic), topic);
      }
    }

    const result = await addPromptToSet({
      ...target,
      text: p.text.trim(),
      category: topic ?? (named || undefined),
      addedFrom:
        from === 'gsc'
          ? { source: 'gsc', detail: p.text }
          : from === 'paa'
            ? { source: 'paa' }
            : pageOrigin(pageUrl),
    });
    if ('error' in result) {
      // A topic made for a prompt that wasn't added would sit empty.
      if (madeTopicId) await supabase.from('topics').delete().eq('id', madeTopicId);
      failure = { error: result.error, code: result.code };
      break;
    }
    promptIds.push(result.prompt.id);
    if (result.waiting) waitingIds.push(result.prompt.id);
    if (pageUrl) {
      const targeted = await addPromptTargetUrl(result.prompt.id, pageUrl);
      if ('error' in targeted) console.error('Page target URL not saved:', targeted.error);
    }
  }

  if (promptIds.length > 0) revalidatePath('/dashboard/prompts');
  return { promptIds, ...(waitingIds.length > 0 && { waitingIds }), ...failure };
}
