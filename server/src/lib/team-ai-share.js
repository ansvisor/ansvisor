/**
 * A team's AI share (00673, #3649 part 4b): the most of the workspace's
 * monthly AI usage a team's people may use (teams.ai_share_pct). The
 * database holds it: reserve_ai_usage with the caller's team, and
 * reserve_chat_ai_usage with the chat author's. Here: whose team a call is
 * for (the request's person, requestUserId), and the refusal said in plain
 * words (plan-guard.js teamShareUsedUp) when the team's share, not the
 * workspace's budget, is used up.
 * Work no person started (scheduled runs, tracking) has no team.
 */
import supabaseAdmin from '../config/supabase.js';
import { requestUserId } from './request-scope.js';

/**
 * The person's team in the workspace: its id, name and share (a percent, or
 * null for none of its own); null without a team or a person.
 * @param {string} orgId
 * @param {string|null} userId
 * @returns {Promise<{ id: string, name: string, sharePct: number|null }|null>}
 */
export async function teamOf(orgId, userId) {
  if (!orgId || !userId) return null;
  const { data: member, error } = await supabaseAdmin
    .from('team_members')
    .select('team_id')
    .eq('user_id', userId)
    .eq('organization_id', orgId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!member) return null;
  const { data: team, error: teamError } = await supabaseAdmin
    .from('teams')
    .select('id, name, ai_share_pct')
    .eq('id', member.team_id)
    .eq('organization_id', orgId)
    .maybeSingle();
  if (teamError) throw new Error(teamError.message);
  if (!team) return null;
  return {
    id: team.id,
    name: team.name,
    sharePct: team.ai_share_pct === null ? null : Number(team.ai_share_pct),
  };
}

/** The team of the person the current request is for (`userId` when given). */
export function actorTeam(orgId, userId = requestUserId()) {
  return teamOf(orgId, userId);
}

/**
 * Whether a hold of `costUsd` still fits the team's share, as the database
 * checked it (team_ai_share_fits): asked after a refusal, to say which
 * limit it was. True for no team, or one without a share.
 */
export async function teamShareFits(orgId, team, { since, budgetUsd, costUsd }) {
  if (!team || team.sharePct === null || budgetUsd === null) return true;
  const { data, error } = await supabaseAdmin.rpc('team_ai_share_fits', {
    p_organization_id: orgId,
    p_team_id: team.id,
    p_since: since,
    p_budget: budgetUsd,
    p_cost: costUsd,
  });
  if (error) throw new Error(error.message);
  return data !== false;
}
