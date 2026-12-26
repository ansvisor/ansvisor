import { isWithinLimit } from '@/config/plans';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { recordActivity } from '@/lib/activity-log/record';

/**
 * After a person's SSO sign-in (auth callback): put them in the workspace
 * whose connection they came through (join_sso_organization, 00639).
 *
 * The provider id comes from the person's own session (app_metadata, set by
 * Supabase Auth), never from a request, and the connection is looked up by
 * it, so nobody can pick the workspace they join.
 *
 *   * joined / member: go on.
 *   * seats: the workspace has no seat left (maxTeamMembers); they aren't
 *     added and are signed out.
 *   * no_connection: the connection was removed; signed out.
 *   * other_workspace: they already belong to another workspace and stay
 *     there (go on).
 *   * deactivated: the company's identity provider turned them off by SCIM
 *     (00675); they aren't added and are signed out.
 *
 * With SCIM, someone the provider added is tied to their account here
 * (scim_identity_at_sign_in), and gets the names it sent.
 */
export type SsoJoinOutcome =
  | 'joined'
  | 'member'
  | 'other_workspace'
  | 'seats'
  | 'no_connection'
  | 'deactivated';

/** Postgres' code for a function that isn't there, and PostgREST's for one not in its cache. */
const MISSING_FUNCTION = new Set(['42883', 'PGRST202']);

/** The person's SCIM identity in the workspace: none, active or turned off. */
async function scimIdentity(
  organizationId: string,
  userId: string,
  link: boolean,
): Promise<'none' | 'active' | 'inactive'> {
  const { data, error } = await supabaseAdmin.rpc('scim_identity_at_sign_in', {
    p_organization_id: organizationId,
    p_user_id: userId,
    p_link: link,
  });
  // Before 00675 is applied there is no SCIM to ask.
  if (error && MISSING_FUNCTION.has(error.code ?? '')) return 'none';
  if (error) throw new Error(error.message);
  return data === 'inactive' || data === 'active' ? data : 'none';
}

export async function joinSsoWorkspace(
  userId: string,
  providerId: string,
): Promise<SsoJoinOutcome> {
  const { data: connection, error } = await supabaseAdmin
    .from('sso_connections')
    .select('organization_id')
    .eq('provider_id', providerId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!connection) return 'no_connection';
  const organizationId = (connection as { organization_id: string }).organization_id;

  // Turned off by the company's identity provider: kept out.
  if ((await scimIdentity(organizationId, userId, false)) === 'inactive') return 'deactivated';

  const { data: profile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('organization_id')
    .eq('id', userId)
    .maybeSingle();
  if (profileError) throw new Error(profileError.message);
  const current = (profile as { organization_id: string | null } | null)?.organization_id ?? null;
  if (current === organizationId) {
    await scimIdentity(organizationId, userId, true);
    return 'member';
  }
  if (current) return 'other_workspace';

  const [{ count: members, error: countError }, { count: invites }] = await Promise.all([
    supabaseAdmin
      .from('profiles')
      .select('*', { count: 'exact', head: true })
      .eq('organization_id', organizationId),
    supabaseAdmin
      .from('invitations')
      .select('*', { count: 'exact', head: true })
      .eq('organization_id', organizationId)
      .eq('status', 'pending'),
  ]);
  if (countError) throw new Error(countError.message);
  const plan = await getOrgPlan(organizationId, supabaseAdmin as never);
  if (!isWithinLimit(plan, 'maxTeamMembers', (members ?? 0) + (invites ?? 0))) return 'seats';

  const { data: joined, error: joinError } = await supabaseAdmin.rpc('join_sso_organization', {
    p_user_id: userId,
    p_provider_id: providerId,
  });
  if (joinError) throw new Error(joinError.message);
  const result = joined as { joined?: boolean; reason?: string } | null;
  if (result?.joined || result?.reason === 'already_member') {
    await scimIdentity(organizationId, userId, true);
    if (!result.joined) return 'member';
    await recordActivity({
      organizationId,
      actorId: userId,
      action: 'team.member_joined',
      target: { type: 'member', id: userId },
      details: { via: 'sso' },
    });
    return 'joined';
  }
  if (result?.reason === 'other_workspace') return 'other_workspace';
  return 'no_connection';
}
