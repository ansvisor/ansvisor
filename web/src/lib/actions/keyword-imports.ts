'use server';

import { createClient } from '@/lib/supabase/server';
import { API_BASE_URL } from '@/config/api';
import { assertWritable } from '@/lib/subscription-guard';
import { NO_ANSWER, apiFailure, responseFailure, type ReadFailure } from '@/lib/api-failure';
import type { SuggestionStage } from '@/lib/funnel-stages';
import type { KeywordRow } from '@/lib/keyword-import';
import { ROUNDS_PER_DAY_USED } from '@/lib/prompts/keyword-import-rounds';

/**
 * Keyword imports (#3645): Prompts › Suggestions › Import. The browser reads
 * the file (lib/keyword-import.ts) and sends its keywords here in parts; the
 * API groups them with no model and writes prompts for the top groups in the
 * background, on the workspace's AI usage. Every failure comes back as a
 * value, as the suggestions' actions do.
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
  groups: number;
  topicGroups: number;
  groupsWritten: number;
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

interface GroupRow extends Omit<KeywordImportGroup, 'topicId'> {
  topic_id: string | null;
}

export type KeywordImportResult<T> =
  | ({ ok: true } & T)
  | { ok: false; failure: typeof ROUNDS_PER_DAY_USED }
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
  groups: number;
  topic_groups: number;
  groups_written: number;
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
    groups: row.groups,
    topicGroups: row.topic_groups,
    groupsWritten: row.groups_written,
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
      if (res.status !== 429) return await responseFailure(res);
      const body = await res.json().catch(() => ({}));
      if (body.code === ROUNDS_PER_DAY_USED) return { ok: false, failure: ROUNDS_PER_DAY_USED };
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
  stage?: SuggestionStage;
  promptsPerGroup: 3 | 5;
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

/** Its keywords are all in: they are grouped and the first round written, in the background. */
export async function startKeywordImport(importId: string): Promise<KeywordImportResult<object>> {
  await assertWritable();
  const result = await call<object>(`/${encodeURIComponent(importId)}/start`, { method: 'POST' });
  return result.ok ? { ok: true } : result;
}

/** Another round: prompts for the next groups, in the background. */
export async function writeNextKeywordGroups(
  importId: string,
): Promise<KeywordImportResult<object>> {
  await assertWritable();
  const result = await call<object>(`/${encodeURIComponent(importId)}/next`, { method: 'POST' });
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

/** Where an import stands, and its groups, best first. */
export async function getKeywordImport(
  importId: string,
): Promise<KeywordImportResult<{ import: KeywordImport; groups: KeywordImportGroup[] }>> {
  const result = await call<{ import: ImportRow; groups: GroupRow[] }>(
    `/${encodeURIComponent(importId)}`,
    { method: 'GET' },
  );
  return result.ok
    ? {
        ok: true,
        import: mapImport(result.data.import),
        groups: result.data.groups.map(({ topic_id, ...g }) => ({ ...g, topicId: topic_id })),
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
