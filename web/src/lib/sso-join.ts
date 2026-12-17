import { isWithinLimit } from '@/config/plans';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { supabaseAdmin } from '@/lib/supabase/admin';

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
 */
export type SsoJoinOutcome = 'joined' | 'member' | 'other_workspace' | 'seats' | 'no_connection';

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

  const { data: profile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('organization_id')
    .eq('id', userId)
    .maybeSingle();
  if (profileError) throw new Error(profileError.message);
  const current = (profile as { organization_id: string | null } | null)?.organization_id ?? null;
  if (current === organizationId) return 'member';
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
  if (result?.joined) return 'joined';
  if (result?.reason === 'already_member') return 'member';
  if (result?.reason === 'other_workspace') return 'other_workspace';
  return 'no_connection';
}
