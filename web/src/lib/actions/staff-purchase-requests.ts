'use server';

import { getLocale } from 'next-intl/server';
import { revalidatePath } from 'next/cache';
import { isChatStaff } from '@/lib/chat/staff';
import { askAccessOpenedEmail } from '@/lib/access-opened-email';
import { MAX_RECIPIENTS, recipientOf } from '@/lib/purchase-requests';
import {
  ONCE_PROMPTS,
  madeByHand,
  simulationAccess,
  type AccessOrg,
  type AccessRow,
} from '@/lib/simulation/access';
import { simulationEnabled } from '@/lib/simulation/flag';
import { isUuid } from '@/lib/staff-accounts';
import { readRequestRecipients } from '@/lib/staff-purchase-requests';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { saveSimulationAllowance } from './staff-simulation';

/**
 * The staff Requests page's changes (/dashboard/admin/requests, 00816): a
 * request dealt with or not, the simulation opened for who asked to try it, and
 * whom the e-mail goes to. Written with the admin client: the tables are the servers' only. Staff only (STAFF_EMAILS,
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

/**
 * Opens Customer Simulation for a workspace that asked to try it (00846): 10
 * prompts to start with, which staff can change on the account's page, and for
 * 14 days where the account was made by hand. Then marks the request done and
 * e-mails who asked; `mailed` is false where that e-mail surely or maybe didn't
 * go out. One that already has prompts keeps its number.
 */
export async function giveSimulationAccess(
  id: string,
): Promise<{ ok: true; mailed: boolean } | { ok: false }> {
  await staffEmail();
  // Off, nobody can simulate yet: no e-mail may say it is open.
  if (!simulationEnabled() || !isUuid(id)) return { ok: false };
  const { data: request, error } = await supabaseAdmin
    .from('purchase_requests')
    .select(
      'kind, organizations(id, plan, contract_plan, subscription_status, trial_without_card, plan_overrides, simulation_allowances(monthly_prompts, free_from))',
    )
    .eq('id', id)
    .maybeSingle();
  if (error) {
    console.error('[staff-purchase-requests] Could not read', error.message);
    return { ok: false };
  }
  const org = [request?.organizations].flat()[0] as
    | (AccessOrg & { id: string; simulation_allowances: unknown })
    | undefined;
  if (request?.kind !== 'simulation_access' || !org) return { ok: false };
  const own = ([org.simulation_allowances].flat()[0] ?? null) as AccessRow | null;
  if (!simulationAccess(org, own).open) {
    const given = await saveSimulationAllowance(org.id, ONCE_PROMPTS, madeByHand(org));
    if (!given.ok) return { ok: false };
  }
  if (!(await setPurchaseRequestDone(id, true)).ok) return { ok: false };
  return { ok: true, mailed: await askAccessOpenedEmail(id) };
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
