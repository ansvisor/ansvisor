'use server';

import { revalidatePath } from 'next/cache';
import { isChatStaff } from '@/lib/chat/staff';
import { isUuid } from '@/lib/staff-accounts';
import {
  parsePromptWriting,
  storedFromWriting,
  writingFromStored,
} from '@/lib/staff-prompt-writing';
import { writingWindowEnd } from '@/lib/staff-prompt-writing-load';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * Save a workspace's allowance of prompts AI writes (00765) from Ansvisor
 * staff's page for its account: writing on or off, its own monthly number,
 * more or less than the plan's, and extra until the month's count starts
 * again. The server reads it at the next ask (lib/prompt-writing.js).
 *
 * Only the server writes the column (the guard trigger refuses it from an
 * end user's JWT), so this writes with the admin client, keyed by the
 * workspace's id from the page. Each change is logged with the workspace's
 * other staff changes (staff_account_changes).
 *
 * Staff only (STAFF_EMAILS, lib/chat/staff.ts): anyone else is told nothing
 * is there. A refusal comes back as a reason the card words; an error from
 * the database is thrown.
 */

export type PromptWritingSaveResult = { ok: true } | { ok: false; reason: 'invalid' | 'not_found' };

/** The staff member's e-mail; anyone else is told nothing is there. */
async function staffEmail(): Promise<string> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) throw new Error('Not found');
  return (user.email ?? '').trim().toLowerCase();
}

export async function savePromptWriting(
  organizationId: string,
  input: unknown,
): Promise<PromptWritingSaveResult> {
  const email = await staffEmail();
  const after = parsePromptWriting(input);
  if (!isUuid(organizationId) || !after) return { ok: false, reason: 'invalid' };

  const { data: org, error } = await supabaseAdmin
    .from('organizations')
    .select('id, subscription_status, subscription_ends_at, prompt_writing')
    .eq('id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!org) return { ok: false, reason: 'not_found' };

  const before = writingFromStored(org.prompt_writing);
  if (JSON.stringify(before) === JSON.stringify(after)) return { ok: true };

  const { error: updateError } = await supabaseAdmin
    .from('organizations')
    .update({ prompt_writing: storedFromWriting(after, writingWindowEnd(org)) })
    .eq('id', org.id);
  if (updateError) throw new Error(updateError.message);

  const { error: logError } = await supabaseAdmin.from('staff_account_changes').insert({
    organization_id: org.id,
    staff_email: email,
    action: 'prompt_writing_changed',
    details: { before: { prompt_writing: before }, after: { prompt_writing: after } },
  });
  // The change stays; a failed log line is said in the server's log.
  if (logError) {
    console.error('[staff-prompt-writing] Could not log the change for account', org.id, logError);
  }

  revalidatePath(`/dashboard/admin/accounts/${org.id}`);
  return { ok: true };
}
