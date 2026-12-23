'use server';

import { revalidatePath } from 'next/cache';
import { hasFeature } from '@/config/plans';
import { recordActivity } from '@/lib/activity-log/record';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { readMemberEmails } from '@/lib/member-emails';
import { generateScimToken } from '@/lib/scim/token';
import { assertWritable } from '@/lib/subscription-guard';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * Settings › Team & access › Provisioning (SCIM), #3483 part 5: the
 * workspace's SCIM token. An Admin of a plan with company sign-in (sso_saml,
 * Enterprise) whose sign-in Ansvisor has connected (00639) makes one; it is
 * shown once, and only its hash and last four characters are kept (00674).
 * Making one again replaces it, and the old one stops at once. Keyed by the
 * Admin's own workspace from their profile, never by an id from the page.
 */

export interface ScimSettings {
  /** The plan has company sign-in, which SCIM needs. */
  allowed: boolean;
  /** Ansvisor connected the workspace's company sign-in. */
  ssoConnected: boolean;
  /** The token in use, or null. */
  token: {
    lastFour: string;
    createdAt: string;
    /** Who made it, while they are still in the workspace. */
    createdByName: string | null;
    lastUsedAt: string | null;
  } | null;
}

/** A refusal's stable code, for the browser to say it in the person's language. */
export type ScimRefusalCode = 'plan' | 'no_sso';

export type CreateScimTokenResult =
  | { token: string; lastFour: string }
  | { error: string; code: ScimRefusalCode };

export type RevokeScimTokenResult = { ok: true } | { error: string; code: 'not_found' };

const NO_PLAN = { error: 'SCIM comes with the Enterprise plan', code: 'plan' } as const;
const NO_SSO = { error: 'Connect company sign-in first', code: 'no_sso' } as const;

async function currentProfile() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Unauthorized');
  const { data: profile } = await supabase
    .from('profiles')
    .select('role, organization_id')
    .eq('id', user.id)
    .single();
  if (!profile?.organization_id) throw new Error('No organization');
  return { user, role: profile.role as string, organizationId: profile.organization_id as string };
}

// A stable code as the digest too (serverErrors.admin_required, LOC-008).
const adminRequired = () =>
  Object.assign(new Error('Only admins can manage SCIM'), {
    code: 'admin_required',
    digest: 'admin_required',
  });

async function requireAdmin() {
  const me = await currentProfile();
  if (me.role !== 'admin') throw adminRequired();
  return me;
}

async function scimAllowed(organizationId: string): Promise<boolean> {
  return hasFeature(await getOrgPlan(organizationId), 'sso_saml');
}

async function ssoConnected(organizationId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from('sso_connections')
    .select('id')
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data);
}

type TokenRow = {
  last_four: string;
  created_at: string;
  created_by: string | null;
  last_used_at: string | null;
};

async function activeToken(organizationId: string): Promise<TokenRow | null> {
  const { data, error } = await supabaseAdmin
    .from('scim_tokens')
    .select('last_four, created_at, created_by, last_used_at')
    .eq('organization_id', organizationId)
    .is('revoked_at', null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as TokenRow | null) ?? null;
}

/** The workspace's SCIM token and what it needs, or null for anyone who isn't an Admin. */
export async function getScimSettings(): Promise<ScimSettings | null> {
  const me = await currentProfile();
  if (me.role !== 'admin') return null;
  const [allowed, connected, token] = await Promise.all([
    scimAllowed(me.organizationId),
    ssoConnected(me.organizationId),
    activeToken(me.organizationId),
  ]);
  let createdByName: string | null = null;
  if (token?.created_by) {
    // Only someone still in the workspace is named: by their name, else
    // their e-mail (which lives in auth, not on the profile).
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .select('full_name')
      .eq('id', token.created_by)
      .eq('organization_id', me.organizationId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const row = data as { full_name: string | null } | null;
    createdByName = row
      ? row.full_name ||
        ((await readMemberEmails([token.created_by])).get(token.created_by) ?? null)
      : null;
  }
  return {
    allowed,
    ssoConnected: connected,
    token: token
      ? {
          lastFour: token.last_four,
          createdAt: token.created_at,
          createdByName,
          lastUsedAt: token.last_used_at,
        }
      : null,
  };
}

/**
 * Makes the workspace's SCIM token (Admins only), replacing the one in use:
 * the old one stops at once. The token is in the answer, and nowhere else.
 */
export async function createScimToken(): Promise<CreateScimTokenResult> {
  await assertWritable();
  const me = await requireAdmin();
  if (!(await scimAllowed(me.organizationId))) return NO_PLAN;
  if (!(await ssoConnected(me.organizationId))) return NO_SSO;
  const replacing = Boolean(await activeToken(me.organizationId));

  const { token, hash, lastFour } = generateScimToken();
  const { error } = await supabaseAdmin.rpc('replace_scim_token', {
    p_organization_id: me.organizationId,
    p_hash: hash,
    p_last_four: lastFour,
    p_actor: me.user.id,
  });
  if (error) throw new Error(error.message);

  await recordActivity({
    organizationId: me.organizationId,
    actorId: me.user.id,
    action: replacing ? 'team.scim_token_replaced' : 'team.scim_token_created',
    target: { type: 'scim_token' },
    details: { lastFour },
  });
  revalidatePath('/dashboard/settings');
  return { token, lastFour };
}

/**
 * Stops the workspace's SCIM token (Admins only): the identity provider can
 * no longer add or remove anyone. Open while the workspace is read-only: it
 * only takes access away.
 */
export async function revokeScimToken(): Promise<RevokeScimTokenResult> {
  const me = await requireAdmin();
  const token = await activeToken(me.organizationId);
  const { data, error } = await supabaseAdmin.rpc('revoke_scim_token', {
    p_organization_id: me.organizationId,
    p_actor: me.user.id,
  });
  if (error) throw new Error(error.message);
  if (!data) return { error: 'No SCIM token in use', code: 'not_found' };

  await recordActivity({
    organizationId: me.organizationId,
    actorId: me.user.id,
    action: 'team.scim_token_revoked',
    target: { type: 'scim_token' },
    details: { lastFour: token?.last_four ?? null },
  });
  revalidatePath('/dashboard/settings');
  return { ok: true };
}
