'use server';

import { revalidatePath } from 'next/cache';
import { isChatStaff } from '@/lib/chat/staff';
import { isUuid } from '@/lib/staff-accounts';
import {
  STAFF_PITCH_COLUMNS,
  extendedPitchExpiry,
  staffPitchActions,
  toStaffPitch,
  type StaffPitch,
  type StaffPitchRow,
} from '@/lib/staff-pitches';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * Ansvisor staff's actions on a workspace's pitch project (00677, the
 * owner's mockup G), from the staff page for its account:
 *
 * - Extend: once, by PITCH_EXTENSION_DAYS (from its end, or from now for an
 *   ended one, which runs again). Its reminders are sent again for the new end.
 * - End now: tracking stops as at its end; the grace period and its deletion
 *   follow from now, the same as for one that ran out (no "ended" e-mail:
 *   staff tell the customer).
 * - Delete now: the brand and everything under it, its answers in batches
 *   first as the server deletes a brand (brand-delete.js); its row in
 *   brand_pitches stays for the month's count and the 90-day rule.
 *
 * Only the server writes a pitch's columns, so these write with the admin
 * client, every read and write keyed by both the pitch and its workspace.
 * Each change is logged with the workspace's other staff changes. Staff only
 * (STAFF_EMAILS); anyone else is told nothing is there. A refusal comes back
 * as a reason the page words; an error from the database is thrown.
 */

export type StaffPitchResult =
  | { ok: true }
  | { ok: false; reason: 'invalid' | 'not_found' | 'not_allowed' };

/** Answers deleted per statement, as the server's brand-delete.js does. */
const RESULT_BATCH = 2000;

async function staffEmail(): Promise<string> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) throw new Error('Not found');
  return (user.email ?? '').trim().toLowerCase();
}

/** The workspace's own pitch, or null. */
async function pitchOf(organizationId: string, pitchId: string): Promise<StaffPitch | null> {
  const { data, error } = await supabaseAdmin
    .from('brand_pitches')
    .select(STAFF_PITCH_COLUMNS)
    .eq('id', pitchId)
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? toStaffPitch(data as StaffPitchRow) : null;
}

async function log(
  organizationId: string,
  email: string,
  action: 'pitch_extended' | 'pitch_ended' | 'pitch_deleted',
  pitch: StaffPitch,
  after: Record<string, unknown>,
) {
  const { error } = await supabaseAdmin.from('staff_account_changes').insert({
    organization_id: organizationId,
    staff_email: email,
    action,
    details: {
      before: {
        pitch_id: pitch.id,
        brand_name: pitch.brandName,
        expires_at: pitch.expiresAt,
        ended_at: pitch.endedAt,
      },
      after: { pitch_id: pitch.id, brand_name: pitch.brandName, ...after },
    },
  });
  // The change stays; a failed log line is said in the server's log.
  if (error) console.error('[staff-pitch] Could not log the change for pitch', pitch.id, error);
}

function refresh(organizationId: string) {
  revalidatePath(`/dashboard/admin/accounts/${organizationId}`);
}

/** Reads the pitch and checks the action is open to it; a refusal otherwise. */
async function load(
  organizationId: string,
  pitchId: string,
  action: 'extend' | 'end' | 'delete',
): Promise<{ pitch: StaffPitch } | Extract<StaffPitchResult, { ok: false }>> {
  if (!isUuid(organizationId) || !isUuid(pitchId)) return { ok: false, reason: 'invalid' };
  const pitch = await pitchOf(organizationId, pitchId);
  if (!pitch) return { ok: false, reason: 'not_found' };
  if (!staffPitchActions(pitch)[action]) return { ok: false, reason: 'not_allowed' };
  return { pitch };
}

/** Extends the workspace's pitch once, by PITCH_EXTENSION_DAYS. */
export async function extendPitchProject(
  organizationId: string,
  pitchId: string,
): Promise<StaffPitchResult> {
  const email = await staffEmail();
  const found = await load(organizationId, pitchId, 'extend');
  if (!('pitch' in found)) return found;
  const { pitch } = found;
  const now = new Date();
  const expiresAt = extendedPitchExpiry(pitch.expiresAt, now).toISOString();

  // Only while it is still the extension we read: a second click finds extended_at set.
  const { data: marked, error } = await supabaseAdmin
    .from('brand_pitches')
    .update({
      expires_at: expiresAt,
      extended_at: now.toISOString(),
      ended_at: null,
      ended_by: null,
      ending_mailed_at: null,
      ended_mailed_at: null,
      deleting_mailed_at: null,
    })
    .eq('id', pitch.id)
    .eq('organization_id', organizationId)
    .is('extended_at', null)
    .is('converted_at', null)
    .is('deleted_at', null)
    .select('id');
  if (error) throw new Error(error.message);
  if ((marked ?? []).length === 0) return { ok: false, reason: 'not_allowed' };

  if (pitch.brandId) {
    // An ended pitch runs again; one the customer paused stays paused.
    const brandUpdate: { pitch_expires_at: string; is_active?: boolean } = {
      pitch_expires_at: expiresAt,
    };
    if (pitch.endedAt || new Date(pitch.expiresAt) <= now) brandUpdate.is_active = true;
    const { error: brandError } = await supabaseAdmin
      .from('brands')
      .update(brandUpdate)
      .eq('id', pitch.brandId)
      .eq('organization_id', organizationId)
      .not('pitch_expires_at', 'is', null)
      .is('staff_stopped_at', null);
    if (brandError) throw new Error(brandError.message);
  }

  await log(organizationId, email, 'pitch_extended', pitch, { expires_at: expiresAt });
  refresh(organizationId);
  return { ok: true };
}

/** Ends the workspace's running pitch now: its grace period starts today. */
export async function endPitchProject(
  organizationId: string,
  pitchId: string,
): Promise<StaffPitchResult> {
  const email = await staffEmail();
  const found = await load(organizationId, pitchId, 'end');
  if (!('pitch' in found)) return found;
  const { pitch } = found;
  // Its end must stay after its start (brand_pitches_expires_after_start).
  const now = new Date(Math.max(Date.now(), new Date(pitch.startedAt).getTime() + 1000));
  const at = now.toISOString();

  const { data: marked, error } = await supabaseAdmin
    .from('brand_pitches')
    .update({ expires_at: at, ended_at: at, ended_by: 'staff', ending_mailed_at: at })
    .eq('id', pitch.id)
    .eq('organization_id', organizationId)
    .is('ended_at', null)
    .is('converted_at', null)
    .is('deleted_at', null)
    .select('id');
  if (error) throw new Error(error.message);
  if ((marked ?? []).length === 0) return { ok: false, reason: 'not_allowed' };

  if (pitch.brandId) {
    const { error: brandError } = await supabaseAdmin
      .from('brands')
      .update({ pitch_expires_at: at, is_active: false })
      .eq('id', pitch.brandId)
      .eq('organization_id', organizationId)
      .not('pitch_expires_at', 'is', null);
    if (brandError) throw new Error(brandError.message);
  }

  await log(organizationId, email, 'pitch_ended', pitch, { expires_at: at, ended_at: at });
  refresh(organizationId);
  return { ok: true };
}

/** Deletes the workspace's pitch and everything under it now. */
export async function deletePitchProject(
  organizationId: string,
  pitchId: string,
): Promise<StaffPitchResult> {
  const email = await staffEmail();
  const found = await load(organizationId, pitchId, 'delete');
  if (!('pitch' in found)) return found;
  const { pitch } = found;
  const brandId = pitch.brandId;
  if (!brandId) return { ok: false, reason: 'not_allowed' };

  // Still a pitch of this workspace: never an ordinary brand or another workspace's.
  const { data: brand, error: brandError } = await supabaseAdmin
    .from('brands')
    .select('id')
    .eq('id', brandId)
    .eq('organization_id', organizationId)
    .not('pitch_expires_at', 'is', null)
    .maybeSingle();
  if (brandError) throw new Error(brandError.message);
  if (!brand) return { ok: false, reason: 'not_found' };

  // Its answers in batches, then the brand row with what is left under it.
  for (;;) {
    const { data, error } = await supabaseAdmin.rpc('delete_brand_results_batch', {
      p_brand_id: brandId,
      p_limit: RESULT_BATCH,
    });
    if (error) throw new Error(error.message);
    if ((Number(data) || 0) === 0) break;
  }
  const { error: deleteError } = await supabaseAdmin
    .from('brands')
    .delete()
    .eq('id', brandId)
    .eq('organization_id', organizationId)
    .not('pitch_expires_at', 'is', null);
  if (deleteError) throw new Error(deleteError.message);

  const at = new Date().toISOString();
  const { error: markError } = await supabaseAdmin
    .from('brand_pitches')
    .update({
      deleted_at: at,
      ended_at: pitch.endedAt ?? at,
      ended_by: pitch.endedBy ?? 'staff',
    })
    .eq('id', pitch.id)
    .eq('organization_id', organizationId);
  if (markError) throw new Error(markError.message);

  await log(organizationId, email, 'pitch_deleted', pitch, { deleted_at: at });
  refresh(organizationId);
  revalidatePath('/dashboard/admin/accounts');
  return { ok: true };
}
