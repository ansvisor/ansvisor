'use server';

import { getLocale } from 'next-intl/server';
import { revalidatePath } from 'next/cache';
import { isChatStaff } from '@/lib/chat/staff';
import { MAX_RECIPIENTS, recipientOf } from '@/lib/purchase-requests';
import { isUuid } from '@/lib/staff-accounts';
import { readRequestRecipients } from '@/lib/staff-purchase-requests';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * The staff Requests page's changes (/dashboard/admin/requests, 00816): a
 * request dealt with or not, and whom the e-mail goes to. Written with the
 * admin client: the tables are the servers' only. Staff only (STAFF_EMAILS,
 * lib/chat/staff.ts): anyone else is told nothing is there.
 */

/** The staff member's e-mail; anyone else is told nothing is there. */
async function staffEmail(): Promise<string> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) throw new Error('Not found');
  return (user.email ?? '').trim().toLowerCase();
}

export async function setPurchaseRequestDone(id: string, done: boolean): Promise<{ ok: boolean }> {
  const email = await staffEmail();
  if (!isUuid(id) || typeof done !== 'boolean') return { ok: false };
  const { error } = await supabaseAdmin
    .from('purchase_requests')
    .update({ done_at: done ? new Date().toISOString() : null, done_by: done ? email : null })
    .eq('id', id);
  if (error) {
    console.error('[staff-purchase-requests] Could not save', error.message);
    return { ok: false };
  }
  revalidatePath('/dashboard/admin/requests');
  return { ok: true };
}

export type RecipientResult =
  | { ok: true }
  | { ok: false; reason: 'address' | 'full' | 'last' | 'failed' };

/** Adds an address to those e-mailed (`on`), or takes it away; one always stays. */
export async function setRequestRecipient(address: string, on: boolean): Promise<RecipientResult> {
  await staffEmail();
  const email = typeof address === 'string' ? recipientOf(address) : null;
  if (!email) return { ok: false, reason: 'address' };
  const others = (await readRequestRecipients()).filter((one) => one !== email);
  const recipients = on ? [...others, email] : others;
  if (recipients.length > MAX_RECIPIENTS) return { ok: false, reason: 'full' };
  if (!recipients.length) return { ok: false, reason: 'last' };
  const { error } = await supabaseAdmin.from('purchase_request_settings').upsert({
    id: true,
    recipients,
    // The e-mail speaks the language of whoever keeps the list.
    locale: await getLocale(),
    updated_at: new Date().toISOString(),
  });
  if (error) {
    console.error('[staff-purchase-requests] Could not save the list', error.message);
    return { ok: false, reason: 'failed' };
  }
  revalidatePath('/dashboard/admin/requests');
  return { ok: true };
}
