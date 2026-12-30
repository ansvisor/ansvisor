'use server';

import { revalidatePath } from 'next/cache';
import { isChatStaff } from '@/lib/chat/staff';
import { fitResumedBrand } from '@/lib/prompt-capacity';
import { isUuid } from '@/lib/staff-accounts';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * Stop a brand, or start it again, from Ansvisor staff's page for its
 * account (/dashboard/admin/accounts/[id], 00624), so nothing that costs
 * runs for a brand we don't want to pay for, while its account's other
 * brands go on.
 *
 * Stopping sets brands.staff_stopped_at and pauses the brand (is_active
 * false): the daily tracking and every background job skip a paused brand,
 * and the on-demand tracking refuses it. The database keeps a stopped brand
 * paused (brands_staff_stopped_paused), so the customer can't resume it;
 * their brand's settings say Ansvisor stopped it. Starting again clears the
 * column and resumes the brand, in one update; its newest prompts past the
 * plan's room then wait, as when a person resumes it (fitResumedBrand). Only the server writes the
 * column (a trigger refuses it from an end user's JWT), so this writes with
 * the admin client, keyed by both the brand and its workspace. Each change is
 * logged with the workspace's other staff changes (staff_account_changes).
 *
 * Staff only (STAFF_EMAILS, lib/chat/staff.ts): anyone else is told nothing
 * is there. A refusal comes back as a reason the page words; an error from
 * the database is thrown.
 */

export type BrandStopResult = { ok: true } | { ok: false; reason: 'invalid' | 'not_found' };

/** The staff member's e-mail; anyone else is told nothing is there. */
async function staffEmail(): Promise<string> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) throw new Error('Not found');
  return (user.email ?? '').trim().toLowerCase();
}

/** Stops the workspace's brand (`stop`), or starts it again, and logs who did it. */
export async function setBrandStopped(
  organizationId: string,
  brandId: string,
  stop: boolean,
): Promise<BrandStopResult> {
  const email = await staffEmail();
  if (!isUuid(organizationId) || !isUuid(brandId) || typeof stop !== 'boolean') {
    return { ok: false, reason: 'invalid' };
  }

  // The workspace's own brand, never its demo brand (sample data, nothing runs on it).
  const { data: brand, error } = await supabaseAdmin
    .from('brands')
    .select('id, name, organization_id, is_active, staff_stopped_at')
    .eq('id', brandId)
    .eq('organization_id', organizationId)
    .eq('is_demo', false)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!brand) return { ok: false, reason: 'not_found' };
  if (Boolean(brand.staff_stopped_at) === stop) return { ok: true };

  const stoppedAt = stop ? new Date().toISOString() : null;
  const { error: updateError } = await supabaseAdmin
    .from('brands')
    .update({ staff_stopped_at: stoppedAt, is_active: !stop })
    .eq('id', brand.id)
    .eq('organization_id', organizationId);
  if (updateError) throw new Error(updateError.message);
  if (!stop) {
    try {
      await fitResumedBrand(organizationId, brand.id);
    } catch (err) {
      // Stopped again, as it was: it must not track past the plan.
      const { error: undoError } = await supabaseAdmin
        .from('brands')
        .update({ staff_stopped_at: brand.staff_stopped_at, is_active: false })
        .eq('id', brand.id)
        .eq('organization_id', organizationId);
      if (undoError) console.error('[staff-brand-stop] A failed start was not undone', undoError);
      throw err;
    }
  }

  const { error: logError } = await supabaseAdmin.from('staff_account_changes').insert({
    organization_id: organizationId,
    staff_email: email,
    action: stop ? 'brand_stopped' : 'brand_started',
    details: {
      before: {
        brand_id: brand.id,
        brand_name: brand.name,
        is_active: brand.is_active !== false,
        staff_stopped_at: brand.staff_stopped_at ?? null,
      },
      after: {
        brand_id: brand.id,
        brand_name: brand.name,
        is_active: !stop,
        staff_stopped_at: stoppedAt,
      },
    },
  });
  // The change stays; a failed log line is said in the server's log.
  if (logError) {
    console.error('[staff-brand-stop] Could not log the change for brand', brand.id, logError);
  }

  revalidatePath(`/dashboard/admin/accounts/${organizationId}`);
  revalidatePath('/dashboard/admin/accounts');
  return { ok: true };
}
