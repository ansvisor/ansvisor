'use server';

import { revalidatePath } from 'next/cache';
import { API_BASE_URL } from '@/config/api';
import { isChatStaff } from '@/lib/chat/staff';
import { DATA_SET_MAX_KEYWORDS } from '@/lib/prompt-data-sets';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { INDUSTRIES } from '@/types';

/**
 * The staff's Prompt data sets page (/dashboard/admin/prompt-data-sets,
 * 00740): starts writing an industry's set from a keyword list (the API
 * server does it in the background, server/src/lib/prompt-data-sets.js),
 * publishes a draft in place of the industry's published set, and deletes a
 * set. Ansvisor staff only (STAFF_EMAILS, lib/chat/staff.ts): anyone else is
 * told nothing is there. The sets are Ansvisor's own, no customer's.
 */

export type DataSetRefusal = 'invalid' | 'running' | 'unavailable';

/** How long the API has to say it started. */
const START_TIMEOUT_MS = 15_000;

async function assertStaff(): Promise<void> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) throw new Error('Not found');
}

const PAGE = '/dashboard/admin/prompt-data-sets';

export async function startPromptDataSet(input: {
  industry: string;
  language: string;
  keywords: string[];
}): Promise<{ ok: true } | { ok: false; reason: DataSetRefusal }> {
  await assertStaff();
  const { industry, language, keywords } = input ?? {};
  if (
    !(INDUSTRIES as readonly string[]).includes(industry) ||
    typeof language !== 'string' ||
    !Array.isArray(keywords) ||
    keywords.length < 1 ||
    keywords.length > DATA_SET_MAX_KEYWORDS
  ) {
    return { ok: false, reason: 'invalid' };
  }
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return { ok: false, reason: 'unavailable' };
  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}/api/internal/prompt-data-sets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cronSecret}` },
      body: JSON.stringify({ industry, language, keywords }),
      cache: 'no-store',
      signal: AbortSignal.timeout(START_TIMEOUT_MS),
    });
  } catch (err) {
    console.error('[prompt-data-sets] the API could not be reached', err);
    return { ok: false, reason: 'unavailable' };
  }
  if (res.status === 409) return { ok: false, reason: 'running' };
  if (res.status === 400) return { ok: false, reason: 'invalid' };
  if (!res.ok) return { ok: false, reason: 'unavailable' };
  revalidatePath(PAGE);
  return { ok: true };
}

/** Publishes a draft: it takes the place of the industry's published set. */
export async function publishPromptDataSet(id: string): Promise<{ ok: boolean }> {
  await assertStaff();
  const { data, error } = await supabaseAdmin.rpc('publish_prompt_data_set', { p_set_id: id });
  if (error) throw new Error(error.message);
  revalidatePath(PAGE);
  return { ok: data === true };
}

/** Deletes a set with its prompts. */
export async function deletePromptDataSet(id: string): Promise<{ ok: boolean }> {
  await assertStaff();
  const { data, error } = await supabaseAdmin
    .from('prompt_data_sets')
    .delete()
    .eq('id', id)
    .select('id');
  if (error) throw new Error(error.message);
  revalidatePath(PAGE);
  return { ok: (data?.length ?? 0) > 0 };
}
