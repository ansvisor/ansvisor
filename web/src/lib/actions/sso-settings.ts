'use server';

import { revalidatePath } from 'next/cache';
import { hasFeature } from '@/config/plans';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { isSsoDefaultRole, type SsoDefaultRole } from '@/lib/sso';
import { assertWritable } from '@/lib/subscription-guard';
import { recordActivity } from '@/lib/activity-log/record';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * Settings › Team & access › Company sign-in (SAML SSO, 00639): what a
 * workspace Admin sees of their company sign-in and may change. Ansvisor
 * staff connect it (the staff account page); here the Admin turns "Only
 * company sign-in" on or off and picks the role and brands a person gets
 * the first time they sign in.
 *
 * Admins of a plan with SSO (sso_saml, Enterprise) only. Keyed by the
 * Admin's own workspace from their profile, never by an id from the page;
 * written with the admin client because the table is server-written.
 */

export interface SsoSettings {
  /** Whether the plan has company sign-in at all. */
  allowed: boolean;
  /** Whether Ansvisor connected it for this workspace. */
  connected: boolean;
  domains: string[];
  enforce: boolean;
  defaultRole: SsoDefaultRole;
  brandScope: 'all' | 'selected';
  brandIds: string[];
  /** The workspace's brands an Admin may pick for new people. */
  brands: { id: string; name: string }[];
}

export type SsoSettingsResult =
  | { ok: true }
  | { ok: false; reason: 'not_admin' | 'plan' | 'not_connected' | 'invalid' | 'brands' };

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

/** The Admin's company sign-in, or null for anyone who isn't an Admin. */
export async function getSsoSettings(): Promise<SsoSettings | null> {
  const admin = await adminWorkspace();
  if (!admin) return null;
  const plan = await getOrgPlan(admin.organizationId);
  const [{ data: connection, error }, { data: brands, error: brandError }] = await Promise.all([
    supabaseAdmin
      .from('sso_connections')
      .select(
        'default_role, brand_scope, brand_ids, enforce, sso_domains!sso_domains_connection_id_fkey(domain)',
      )
      .eq('organization_id', admin.organizationId)
      .maybeSingle(),
    supabaseAdmin
      .from('brands')
      .select('id, name')
      .eq('organization_id', admin.organizationId)
      .eq('is_demo', false)
      .order('name'),
  ]);
  if (error) throw new Error(error.message);
  if (brandError) throw new Error(brandError.message);
  const row = connection as {
    default_role: SsoDefaultRole;
    brand_scope: 'all' | 'selected';
    brand_ids: string[] | null;
    enforce: boolean;
    sso_domains: { domain: string }[] | null;
  } | null;
  return {
    allowed: hasFeature(plan, 'sso_saml'),
    connected: Boolean(row),
    domains: (row?.sso_domains ?? []).map((d) => d.domain).sort(),
    enforce: row?.enforce ?? false,
    defaultRole: row?.default_role ?? 'analyst',
    brandScope: row?.brand_scope ?? 'all',
    brandIds: row?.brand_ids ?? [],
    brands: (brands ?? []).map((b) => ({ id: b.id as string, name: b.name as string })),
  };
}

/** A connection's settings as one text, to tell whether a save changed any. */
function settingsKey(row: {
  enforce: boolean;
  default_role: string;
  brand_scope: string;
  brand_ids: string[] | null;
}): string {
  const brands = [...(row.brand_ids ?? [])].sort();
  return JSON.stringify([row.enforce, row.default_role, row.brand_scope, brands]);
}

/** Saves "Only company sign-in" and what new people get. */
export async function saveSsoSettings(input: {
  enforce: boolean;
  defaultRole: string;
  brandScope: string;
  brandIds: string[];
}): Promise<SsoSettingsResult> {
  await assertWritable();
  const admin = await adminWorkspace();
  if (!admin) return { ok: false, reason: 'not_admin' };
  if (
    !input ||
    typeof input.enforce !== 'boolean' ||
    !isSsoDefaultRole(input.defaultRole) ||
    (input.brandScope !== 'all' && input.brandScope !== 'selected')
  ) {
    return { ok: false, reason: 'invalid' };
  }
  const plan = await getOrgPlan(admin.organizationId);
  if (!hasFeature(plan, 'sso_saml')) return { ok: false, reason: 'plan' };

  let brandIds: string[] = [];
  if (input.brandScope === 'selected') {
    const wanted = [...new Set(Array.isArray(input.brandIds) ? input.brandIds : [])].filter(
      (id): id is string => typeof id === 'string',
    );
    if (wanted.length === 0) return { ok: false, reason: 'brands' };
    const { data: own, error } = await supabaseAdmin
      .from('brands')
      .select('id')
      .eq('organization_id', admin.organizationId)
      .eq('is_demo', false)
      .in('id', wanted);
    if (error) throw new Error(error.message);
    brandIds = (own ?? []).map((b) => b.id as string);
    if (brandIds.length !== wanted.length) return { ok: false, reason: 'brands' };
  }

  const { data: before } = await supabaseAdmin
    .from('sso_connections')
    .select('enforce, default_role, brand_scope, brand_ids')
    .eq('organization_id', admin.organizationId)
    .maybeSingle();
  const had = before ? settingsKey(before) : null;

  const { data: updated, error } = await supabaseAdmin
    .from('sso_connections')
    .update({
      enforce: input.enforce,
      default_role: input.defaultRole,
      brand_scope: input.brandScope,
      brand_ids: brandIds,
      updated_at: new Date().toISOString(),
    })
    .eq('organization_id', admin.organizationId)
    .select('id');
  if (error) throw new Error(error.message);
  if (!updated || updated.length === 0) return { ok: false, reason: 'not_connected' };

  // Saved without a change: nothing for the activity log.
  const has = settingsKey({
    enforce: input.enforce,
    default_role: input.defaultRole,
    brand_scope: input.brandScope,
    brand_ids: brandIds,
  });
  if (has !== had) {
    await recordActivity({
      organizationId: admin.organizationId,
      actorId: admin.userId,
      action: 'security.sso_settings_changed',
      target: { type: 'sso_connection', id: updated[0].id as string },
      details: {
        enforce: input.enforce,
        role: input.defaultRole,
        brands: input.brandScope === 'all' ? 'all' : brandIds.length,
      },
    });
  }

  revalidatePath('/dashboard/settings/team');
  revalidatePath('/dashboard/settings/roles-access');
  return { ok: true };
}
