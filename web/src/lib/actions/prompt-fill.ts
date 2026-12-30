'use server';

import { createClient } from '@/lib/supabase/server';
import { API_BASE_URL } from '@/config/api';
import { assertWritable } from '@/lib/subscription-guard';
import { NO_ANSWER, apiFailure, isTransientStatus, type ReadFailure } from '@/lib/api-failure';
import { readAllPromptSuggestions, type PromptSuggestion } from '@/lib/actions/prompt-suggestions';
import { readBrand, readPromptFill, readPrompts } from '@/lib/playbooks/store';
import {
  UNLIMITED_FILL,
  fillIds,
  type FillSource,
  type FillSplit,
  type PromptFill,
} from '@/lib/prompts/fill';
import { isWritingRefusal } from '@/lib/prompts/writing-limits';

/**
 * The Playbook's prompt fill (00785): the split of the brand's free slots to
 * start from, the fill as it stands, and its list to review. The API plans
 * and writes it; tracking the reviewed ones is trackAllSuggestions. The fill
 * is read as the person, so row-level security decides the brand.
 */

/** Calls the API as the person; a failure comes back as a value. */
async function callFills<T>(
  path: string,
  body?: unknown,
): Promise<{ ok: true; data: T } | ReadFailure | { ok: false; failure: string }> {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return { ok: false, failure: 'session', retryable: false };
  try {
    const res = await fetch(`${API_BASE_URL}/api/prompt-fills/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, data: data as T };
    if (data.code === 'writing' || isWritingRefusal(data.code)) {
      return { ok: false, failure: data.code };
    }
    return {
      ok: false,
      failure: apiFailure(res.status, data),
      retryable: isTransientStatus(res.status),
    };
  } catch {
    return NO_ANSWER;
  }
}

/** The workspace's free prompt slots; null when the brand can't be read. */
async function freeSlots(brandId: string): Promise<number | null> {
  const supabase = await createClient();
  const brand = await readBrand(supabase, brandId);
  if (!brand) return null;
  const { promptLocationsUsed, promptLocationLimit } = await readPrompts(
    supabase,
    brandId,
    brand.organizationId,
  );
  return promptLocationLimit === null
    ? UNLIMITED_FILL
    : Math.max(0, promptLocationLimit - promptLocationsUsed);
}

/** `free`: every free slot, which can be more than one list fills (split.total). */
export type FillSplitRead = { ok: true; split: FillSplit; free: number } | { ok: false };

/** The split to start from. No AI: it reads what each source has. */
export async function getPromptFillSplit(brandId: string): Promise<FillSplitRead> {
  const free = await freeSlots(brandId);
  if (free === null) return { ok: false };
  if (free === 0) return { ok: true, split: { total: 0, sources: [] }, free };
  const read = await callFills<FillSplit>(`${encodeURIComponent(brandId)}/plan?free=${free}`);
  return read.ok ? { ok: true, split: read.data, free } : { ok: false };
}

/** The brand's latest fill; null without one. */
export async function getPromptFill(brandId: string): Promise<PromptFill | null> {
  return readPromptFill(await createClient(), brandId);
}

export interface FillReview {
  fill: PromptFill;
  /** Its suggestions still waiting for a decision, in its sources' order. */
  suggestions: PromptSuggestion[];
  /** The plan's free slots now. */
  free: number;
}

/** The fill's list to review; null when there is none. */
export async function getPromptFillReview(brandId: string): Promise<FillReview | null> {
  const [fill, open, free] = await Promise.all([
    getPromptFill(brandId),
    readAllPromptSuggestions(brandId),
    freeSlots(brandId),
  ]);
  if (!fill) return null;
  const byId = new Map(open.map((s) => [s.id, s]));
  return {
    fill,
    suggestions: fillIds(fill).flatMap((id) => byId.get(id) ?? []),
    free: free ?? 0,
  };
}

export type StartFillResult = { ok: true } | { ok: false; failure: string };

/** Has the split written, in the background. `later`: the sources left for the next daily run. */
export async function startPromptFill(
  brandId: string,
  input: { mix: Partial<Record<FillSource, number>>; own: string[]; later: FillSource[] },
): Promise<StartFillResult> {
  await assertWritable({ brandId });
  const started = await callFills(encodeURIComponent(brandId), input);
  return started.ok ? { ok: true } : { ok: false, failure: started.failure };
}

/** The person has decided on the fill's list, so the step stops asking for it. */
export async function finishPromptFill(brandId: string, runId: string): Promise<{ ok: boolean }> {
  await assertWritable({ brandId });
  return { ok: (await callFills(`${encodeURIComponent(brandId)}/reviewed`, { runId })).ok };
}
