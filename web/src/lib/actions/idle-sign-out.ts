'use server';

import { revalidatePath } from 'next/cache';
import { hasFeature } from '@/config/plans';
import { recordActivity } from '@/lib/activity-log/record';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { isIdleTimeoutMinutes, type IdleTimeoutMinutes } from '@/lib/idle-sign-out';
import { assertWritable } from '@/lib/subscription-guard';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * Settings › Team & access › Sign-in & security › Sign out when idle (00678,
 * #3486): how long people may be inactive before the dashboard signs them
 * out, or off. Admins of a plan with idle_sign_out (Enterprise, the agency
 * plans, self-host) only.
 *
 * Keyed by the Admin's own workspace from their profile, never by an id from
 * the page; written with the admin client after that check.
 */

export interface IdleSignOutSettings {
  /** Whether the plan has it at all. */
  allowed: boolean;
  /** Minutes without activity before signing out; null is off. */
  minutes: IdleTimeoutMinutes | null;
}

export type IdleSignOutResult =
  | { ok: true }
  | { ok: false; reason: 'not_admin' | 'plan' | 'invalid' };

async function adminWorkspace(): Promise<{ organizationId: string; userId: string } | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile } = await supabase
    .from('profiles')
    .select('role, organization_id')
    .eq('id', user.id)
    .single();
  const row = profile as { role: string; organization_id: string | null } | null;
  if (!row?.organization_id || row.role !== 'admin') return null;
  return { organizationId: row.organization_id, userId: user.id };
}

/** The workspace's setting, or null for anyone who isn't an Admin. */
export async function getIdleSignOutSettings(): Promise<IdleSignOutSettings | null> {
  const admin = await adminWorkspace();
  if (!admin) return null;
  const [plan, { data, error }] = await Promise.all([
    getOrgPlan(admin.organizationId),
    supabaseAdmin
      .from('organizations')
      .select('idle_timeout_minutes')
      .eq('id', admin.organizationId)
      .single(),
  ]);
  if (error) throw new Error(error.message);
  const stored = (data as { idle_timeout_minutes: number | null } | null)?.idle_timeout_minutes;
  return {
    allowed: hasFeature(plan, 'idle_sign_out'),
    minutes: isIdleTimeoutMinutes(stored) ? stored : null,
  };
}

/** Saves the limit (one of the presets) or turns it off (null). */
export async function saveIdleSignOut(input: {
  minutes: number | null;
}): Promise<IdleSignOutResult> {
  await assertWritable();
  const admin = await adminWorkspace();
  if (!admin) return { ok: false, reason: 'not_admin' };
  const minutes = input?.minutes ?? null;
  if (minutes !== null && !isIdleTimeoutMinutes(minutes)) return { ok: false, reason: 'invalid' };
  const plan = await getOrgPlan(admin.organizationId);
  if (!hasFeature(plan, 'idle_sign_out')) return { ok: false, reason: 'plan' };

  const { error } = await supabaseAdmin
    .from('organizations')
    .update({ idle_timeout_minutes: minutes })
    .eq('id', admin.organizationId);
  if (error) throw new Error(error.message);

  await recordActivity({
    organizationId: admin.organizationId,
    actorId: admin.userId,
    action: 'team.idle_sign_out_changed',
    details: { minutes },
  });
  revalidatePath('/dashboard', 'layout');
  return { ok: true };
}
