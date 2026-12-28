'use server';

import { createClient } from '@/lib/supabase/server';
import { API_BASE_URL } from '@/config/api';
import { assertWritable } from '@/lib/subscription-guard';
import { NO_ANSWER, apiFailure, responseFailure, type ReadFailure } from '@/lib/api-failure';
import type { FunnelStage } from '@/lib/funnel-stages';
import type { KeywordRow } from '@/lib/keyword-import';
import type { PerKeyword, PromptLength } from '@/lib/prompts/keyword-spread';
import { keywordRefusal, type KeywordRefusal } from '@/lib/prompts/keyword-import-rounds';

/**
 * A person's own keywords (#3645, 00731): Prompts › Suggestions › Find New
 * Prompts. The browser reads the list (lib/keyword-import.ts) and sends its
 * keywords here in parts; the API groups them with no model and waits. Only
 * writeKeywordGroups and writePickedKeywords have prompts written, for the
 * groups or the keywords the person picked, in the background and on the
 * workspace's AI usage. Every failure comes back
 * as a value, as the suggestions' actions do.
 */

export type KeywordImportStatus = 'uploading' | 'grouping' | 'writing' | 'ready' | 'failed';
export type KeywordImportStop = 'stopped' | 'ai_limit' | 'failed';

export interface KeywordImport {
  id: string;
  status: KeywordImportStatus;
  stopReason: KeywordImportStop | null;
  running: boolean;
  fileName: string | null;
  keywords: number;
  covered: number;
  /** Its keywords prompts were written for, by it or an earlier list (00758). */
  used: number;
  groups: number;
  topicGroups: number;
  groupsWritten: number;
  /** Groups a next round could write. */
  groupsWaiting: number;
  promptsPerGroup: number;
  promptsWritten: number;
  withVolume: boolean;
  createdAt: string;
}

export interface KeywordImportGroup {
  id: string;
  /** What the import's suggestions name their group by (source_data.group). */
  key: string;
  label: string;
  /** The brand's topic the group matched; null for one grouped by its terms. */
  topicId: string | null;
  size: number;
  volume: number | null;
  other: boolean;
  status: 'waiting' | 'written' | 'failed';
  prompts: number;
  sample: KeywordRow[];
}

/** A group the next round offers, before it is written. */
/** A category or product of the brand's catalog, by its id (00734). */
export interface KeywordCatalogItem {
  kind: 'category' | 'product';
  id: string;
  name: string;
}

export interface KeywordRoundGroup {
  id: string;
  label: string;
  /** Its keywords no prompt was written for yet. */
  size: number;
  /** The same, those that say the same counted once; absent from an API before 00758. */
  distinct?: number;
  volume: number | null;
  /** The keywords that fit no group. */
  other: boolean;
  /** From its keywords' words; null when they say nothing, so the model picks. */
  stage: FunnelStage | null;
  /** Its topic: one of the brand's, or with no id a new one's name. */
  topicId: string | null;
  topicName: string;
  /** The name it would give a new topic of its own. */
  ownTopic: string;
  /** What it is about in the brand's catalog; null for nothing, absent from an API before it. */
  catalog?: KeywordCatalogItem | null;
  ticked: boolean;
  sample: string[];
}

/** A group kept: its stage, its prompts, and its topic and catalog item when the person changed them. */
export interface KeywordGroupPick {
  id: string;
  stage: FunnelStage | null;
  /** The prompts it gets; 0 for none this round, keeping its place. */
  prompts: number;
  topicId?: string;
  newTopic?: string;
  /** null: about nothing in the catalog. */
  catalog?: { kind: KeywordCatalogItem['kind']; id: string } | null;
}

export interface KeywordRound {
  /** Groups the plan writes in one round, at most. */
  max: number;
  /** Prompts the plan writes in one round, at most; absent from an API before 00758. */
  prompts?: number;
  /** The stages a group may have: the ones the person ticked, all three for Auto. */
  stages: FunnelStage[];
  /** The brand's topics, which a group may be moved to. */
  topics: { id: string; name: string }[];
  /** Every new topic's name this list made, over all its rounds. */
  newTopics: string[];
  /** New topics a list may make, at most. */
  maxNewTopics: number;
  /** The brand has a catalog, so its groups are matched to it. */
  catalog?: boolean;
  groups: KeywordRoundGroup[];
}

interface GroupRow extends Omit<KeywordImportGroup, 'topicId'> {
  topic_id: string | null;
}

export type KeywordImportResult<T> =
  | ({ ok: true } & T)
  | { ok: false; failure: KeywordRefusal }
  | ReadFailure;

interface ImportRow {
  id: string;
  status: KeywordImportStatus;
  stop_reason: KeywordImportStop | null;
  running?: boolean;
  work_started_at: string | null;
  file_name: string | null;
  keywords: number;
  covered: number;
  used?: number;
  groups: number;
  topic_groups: number;
  groups_written: number;
  groups_waiting?: number;
  prompts_per_group: number;
  prompts_written: number;
  with_volume: boolean;
  created_at: string;
}

/** Whether a round runs, as the API reads it (a marker under 15 minutes old). */
const STALE_WORK_MS = 15 * 60 * 1000;

function mapImport(row: ImportRow): KeywordImport {
  return {
    id: row.id,
    status: row.status,
    stopReason: row.stop_reason,
    running:
      row.running ??
      Boolean(
        row.work_started_at && Date.now() - new Date(row.work_started_at).getTime() < STALE_WORK_MS,
      ),
    fileName: row.file_name,
    keywords: row.keywords,
    covered: row.covered,
    used: row.used ?? 0,
    groups: row.groups,
    topicGroups: row.topic_groups,
    groupsWritten: row.groups_written,
    // An API from before 00731 doesn't count them.
    groupsWaiting: row.groups_waiting ?? Math.max(0, row.groups - row.groups_written),
    promptsPerGroup: row.prompts_per_group,
    promptsWritten: row.prompts_written,
    withVolume: row.with_volume,
    createdAt: row.created_at,
  };
}

async function accessToken(): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return session?.access_token ?? null;
}

/** A call to /api/keyword-imports; a refusal read once into a failure. */
async function call<T>(
  path: string,
  init: { method: string; body?: unknown },
): Promise<KeywordImportResult<{ data: T }>> {
  const token = await accessToken();
  if (!token) return { ok: false, failure: 'session', retryable: false };
  try {
    const res = await fetch(`${API_BASE_URL}/api/keyword-imports${path}`, {
      method: init.method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      if (res.status !== 429 && res.status !== 409) return await responseFailure(res);
      const body = await res.json().catch(() => ({}));
      const refusal = keywordRefusal(body.code);
      if (refusal) return { ok: false, failure: refusal };
      return { ok: false, failure: apiFailure(res.status, body), retryable: false };
    }
    const data = (await res.json()) as T;
    return { ok: true, data };
  } catch {
    return NO_ANSWER;
  }
}

/**
 * Starts an import for the brand; its keywords follow with
 * sendKeywordImportChunk, then startKeywordImport.
 */
export async function createKeywordImport(input: {
  brandId: string;
  fileName?: string;
  language?: string;
  /** The funnel stages its prompts may have; all three for Auto. */
  stages: FunnelStage[];
}): Promise<KeywordImportResult<{ id: string }>> {
  await assertWritable({ brandId: input.brandId });
  const result = await call<{ id: string }>('', { method: 'POST', body: input });
  return result.ok ? { ok: true, id: result.data.id } : result;
}

/** One part of an import's keywords, `seq` counting from 0. */
export async function sendKeywordImportChunk(
  importId: string,
  seq: number,
  keywords: KeywordRow[],
): Promise<KeywordImportResult<object>> {
  await assertWritable();
  const result = await call<object>(`/${encodeURIComponent(importId)}/chunks/${seq}`, {
    method: 'PUT',
    body: { keywords },
  });
  return result.ok ? { ok: true } : result;
}

/** Its keywords are all in: they are grouped in the background, with no model, and wait. */
export async function startKeywordImport(importId: string): Promise<KeywordImportResult<object>> {
  await assertWritable();
  const result = await call<object>(`/${encodeURIComponent(importId)}/start`, { method: 'POST' });
  return result.ok ? { ok: true } : result;
}

/**
 * A round of writing, in the background: prompts for the groups kept, each
 * at its stage (null: the model picks) and topic, from the ones the import's `round`
 * offers. `perKeyword`: its prompts are that many for each keyword; `length`:
 * how long they are. Uses AI, as writePickedKeywords does.
 */
export async function writeKeywordGroups(
  importId: string,
  groups: KeywordGroupPick[],
  options: { perKeyword?: PerKeyword; length: PromptLength },
): Promise<KeywordImportResult<object>> {
  await assertWritable();
  const result = await call<object>(`/${encodeURIComponent(importId)}/next`, {
    method: 'POST',
    body: { groups, ...options },
  });
  return result.ok ? { ok: true } : result;
}

export type KeywordState = 'all' | 'used' | 'unused';

/** A keyword of the brand's list, as the person picks from it. */
export interface ImportKeyword {
  text: string;
  volume: number | null;
  /** Prompts the brand's lists wrote for it. */
  prompts: number;
  used: boolean;
  /** A tracked prompt asks about it. */
  covered: boolean;
}

export interface ImportKeywords {
  /** The list a round for picked keywords runs on; null while there is none. */
  importId: string | null;
  /** A round is writing now: none starts and no keyword goes. */
  running: boolean;
  /** Every keyword of the brand's, and how many of them are used, whatever the search. */
  all: number;
  used: number;
  /** How many the search finds; `keywords` has a page of them, the most searched first. */
  total: number;
  keywords: ImportKeyword[];
  /** Prompts the plan writes in one round, at most. */
  prompts: number;
}

/** The brand's keywords, over every list it sent, used ones too: a page of those the search finds. */
export async function listBrandKeywords(
  brandId: string,
  { search, state, page }: { search: string; state: KeywordState; page: number },
): Promise<KeywordImportResult<{ list: ImportKeywords }>> {
  const query = new URLSearchParams({
    brandId,
    q: search.trim().slice(0, 200),
    state,
    page: String(page),
  });
  const result = await call<ImportKeywords>(`/list?${query}`, { method: 'GET' });
  return result.ok ? { ok: true, list: result.data } : result;
}

/** Takes keywords out of the brand's list; their prompts stay. */
export async function removeBrandKeywords(
  brandId: string,
  keywords: string[],
): Promise<KeywordImportResult<{ removed: number }>> {
  await assertWritable({ brandId });
  const result = await call<{ removed: number }>('/remove', {
    method: 'POST',
    body: { brandId, keywords },
  });
  return result.ok ? { ok: true, removed: result.data.removed } : result;
}

/**
 * A round of writing for keywords the person picked, used ones too, each
 * with its number of prompts. Counts as a round of the day, and uses AI.
 */
export async function writePickedKeywords(
  importId: string,
  keywords: { text: string; prompts: number }[],
  length: PromptLength,
): Promise<KeywordImportResult<object>> {
  await assertWritable();
  const result = await call<object>(`/${encodeURIComponent(importId)}/next`, {
    method: 'POST',
    body: { keywords, length },
  });
  return result.ok ? { ok: true } : result;
}

/**
 * Stops the running round after its calls in flight; what they wrote stays.
 * Open while the workspace is read-only, as the API keeps it: it only stops
 * work that would cost.
 */
export async function stopKeywordImport(importId: string): Promise<KeywordImportResult<object>> {
  const result = await call<object>(`/${encodeURIComponent(importId)}/stop`, { method: 'POST' });
  return result.ok ? { ok: true } : result;
}

/**
 * Where an import stands, its groups, best first, and the ones its next
 * round offers; no `round` while it runs.
 */
export async function getKeywordImport(importId: string): Promise<
  KeywordImportResult<{
    import: KeywordImport;
    groups: KeywordImportGroup[];
    round: KeywordRound | null;
  }>
> {
  const result = await call<{
    import: ImportRow;
    groups: GroupRow[];
    round?: KeywordRound | null;
  }>(`/${encodeURIComponent(importId)}`, { method: 'GET' });
  return result.ok
    ? {
        ok: true,
        import: mapImport(result.data.import),
        groups: result.data.groups.map(({ topic_id, ...g }) => ({ ...g, topicId: topic_id })),
        round: result.data.round ?? null,
      }
    : result;
}

/** The brand's latest import within its 30 days, or null. */
export async function getLatestKeywordImport(
  brandId: string,
): Promise<KeywordImportResult<{ import: KeywordImport | null }>> {
  const result = await call<{ import: ImportRow | null }>(
    `?brandId=${encodeURIComponent(brandId)}`,
    { method: 'GET' },
  );
  return result.ok
    ? { ok: true, import: result.data.import ? mapImport(result.data.import) : null }
    : result;
}
