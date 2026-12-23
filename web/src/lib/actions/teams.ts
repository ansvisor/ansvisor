'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { hasFeature } from '@/config/plans';
import { assertWritable } from '@/lib/subscription-guard';
import { recordActivity } from '@/lib/activity-log/record';
import { MAX_TEAMS } from '@/lib/permissions';
import type { BrandAccessChoice } from '@/lib/actions/team';

/**
 * Teams (00670, 00672; #3649 part 4a), as Settings › Team & access › Teams
 * shows and changes them. A team gives its people brands: All brands, or the
 * workspace's brands it names, on top of their own (can_access_brand). One
 * team per person; people join one in Members (setMemberTeam). Only Admins
 * make, change or delete a team, on a plan with custom roles (Enterprise, the
 * agency plans, self-hosted). Written with the service role, keyed by the
 * Admin's workspace. A team's AI share (teams.ai_share_pct, 00673) is the
 * most of the workspace's monthly AI usage its people may use: whole
 * percents, all teams together at most 100%.
 */

export interface Team {
  id: string;
  name: string;
  /** All brands, or the workspace's brands it names. */
  brands: BrandAccessChoice;
  /** Its people, by id. */
  memberIds: string[];
  /** Its share of the monthly AI usage, in percent; null: no share of its own. */
  aiSharePct: number | null;
}

export interface TeamsView {
  teams: Team[];
  /** The workspace's plan has teams. */
  available: boolean;
  /** The caller is an Admin: they make, change and delete teams. */
  canManage: boolean;
}

/** A refusal's stable code, for the browser to say it in the person's language. */
export type TeamRefusalCode =
  | 'invalid'
  | 'name_taken'
  | 'limit'
  | 'not_found'
  | 'plan'
  | 'no_brands'
  | 'share_total';

export type SaveTeamResult = { team: Team } | { error: string; code: TeamRefusalCode };

export type DeleteTeamResult = { ok: true } | { error: string; code: TeamRefusalCode };

export type SetMemberTeamResult =
  | { ok: true }
  | { error: string; code: TeamRefusalCode | 'member_not_found' };

const teamInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  brands: z.object({
    scope: z.enum(['all', 'selected']),
    brandIds: z.array(z.guid()).max(500),
  }),
  aiSharePct: z.number().int().min(1).max(100).nullable().optional(),
});

export type TeamInput = z.input<typeof teamInputSchema>;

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
  Object.assign(new Error('Only admins can manage teams'), {
    code: 'admin_required',
    digest: 'admin_required',
  });

async function requireTeamsAdmin() {
  const me = await currentProfile();
  if (me.role !== 'admin') throw adminRequired();
  return me;
}

async function teamsAvailable(organizationId: string): Promise<boolean> {
  return hasFeature(await getOrgPlan(organizationId), 'custom_roles');
}

const INVALID = { error: 'Check the team’s name and brands', code: 'invalid' } as const;
const NAME_TAKEN = { error: 'A team with this name already exists', code: 'name_taken' } as const;
const NOT_FOUND = { error: 'Team not found', code: 'not_found' } as const;
const NO_PLAN = { error: 'Teams come with Enterprise and agency plans', code: 'plan' } as const;
const NO_BRANDS = { error: 'Choose at least one brand', code: 'no_brands' } as const;
const LIMIT = { error: `A workspace has at most ${MAX_TEAMS} teams`, code: 'limit' } as const;
const SHARE_TOTAL = {
  error: 'The teams’ AI shares add up to more than 100%',
  code: 'share_total',
} as const;

/**
 * A refusal the database gave a team's write (check_team, 00670), as the
 * browser says it: the shares over 100%, the teams over the limit, or a
 * name a team made at the same time took. Null: not one of those.
 */
function teamWriteRefusal(error: { code?: string; message?: string }) {
  if (error.code === '23505') return NAME_TAKEN;
  if (error.code !== '23514') return null;
  return /AI shares/.test(error.message ?? '') ? SHARE_TOTAL : LIMIT;
}

/**
 * The team's brands checked against the workspace: All brands, or the
 * workspace's brands it names (not the demo brand, which everyone sees), at
 * least one. Null when none is left.
 */
async function checkedBrands(
  organizationId: string,
  brands: BrandAccessChoice,
): Promise<BrandAccessChoice | null> {
  if (brands.scope === 'all') return { scope: 'all', brandIds: [] };
  const ids = [...new Set(brands.brandIds)];
  if (ids.length === 0) return null;
  const { data, error } = await supabaseAdmin
    .from('brands')
    .select('id')
    .eq('organization_id', organizationId)
    .eq('is_demo', false)
    .in('id', ids);
  if (error) throw new Error(error.message);
  const found = new Set(((data ?? []) as { id: string }[]).map((b) => b.id));
  const brandIds = ids.filter((id) => found.has(id));
  return brandIds.length > 0 ? { scope: 'selected', brandIds } : null;
}

/** Adds the team's Selected brands (those it has already stay). */
async function addTeamBrands(
  organizationId: string,
  teamId: string,
  brands: BrandAccessChoice,
  userId: string,
) {
  if (brands.scope !== 'selected' || brands.brandIds.length === 0) return;
  const { error } = await supabaseAdmin.from('team_brands').upsert(
    brands.brandIds.map((brand_id) => ({
      team_id: teamId,
      organization_id: organizationId,
      brand_id,
      added_by: userId,
    })),
    { onConflict: 'team_id,brand_id', ignoreDuplicates: true },
  );
  if (error) throw new Error(error.message);
}

/** Takes away the team's brands not among `brands` (all of them for All brands). */
async function removeOtherTeamBrands(
  organizationId: string,
  teamId: string,
  brands: BrandAccessChoice,
) {
  const keep = brands.scope === 'selected' ? brands.brandIds : [];
  let removal = supabaseAdmin
    .from('team_brands')
    .delete()
    .eq('team_id', teamId)
    .eq('organization_id', organizationId);
  if (keep.length > 0) removal = removal.not('brand_id', 'in', `(${keep.join(',')})`);
  const { error } = await removal;
  if (error) throw new Error(error.message);
}

/** Whether another team of the workspace has this name, case aside. */
async function nameTaken(organizationId: string, name: string, teamId?: string) {
  const { data, error } = await supabaseAdmin
    .from('teams')
    .select('id, name')
    .eq('organization_id', organizationId);
  if (error) throw new Error(error.message);
  const wanted = name.trim().toLocaleLowerCase();
  return ((data ?? []) as { id: string; name: string }[]).some(
    (team) => team.id !== teamId && team.name.trim().toLocaleLowerCase() === wanted,
  );
}

type TeamRow = {
  id: string;
  name: string;
  brand_scope: string;
  ai_share_pct: number | string | null;
};

const sharePctOf = (row: TeamRow): number | null =>
  row.ai_share_pct == null ? null : Number(row.ai_share_pct);

/** The workspace's teams, oldest first, with their brands and people. Everyone may read them. */
export async function listTeams(): Promise<TeamsView> {
  const me = await currentProfile();
  const [teams, brands, members, available] = await Promise.all([
    supabaseAdmin
      .from('teams')
      .select('id, name, brand_scope, ai_share_pct')
      .eq('organization_id', me.organizationId)
      .order('created_at', { ascending: true }),
    supabaseAdmin
      .from('team_brands')
      .select('team_id, brand_id')
      .eq('organization_id', me.organizationId),
    supabaseAdmin
      .from('team_members')
      .select('team_id, user_id')
      .eq('organization_id', me.organizationId),
    teamsAvailable(me.organizationId),
  ]);
  for (const read of [teams, brands, members]) {
    if (read.error) throw new Error(read.error.message);
  }
  const brandsOf = new Map<string, string[]>();
  for (const row of (brands.data ?? []) as { team_id: string; brand_id: string }[]) {
    brandsOf.set(row.team_id, [...(brandsOf.get(row.team_id) ?? []), row.brand_id]);
  }
  const membersOf = new Map<string, string[]>();
  for (const row of (members.data ?? []) as { team_id: string; user_id: string }[]) {
    membersOf.set(row.team_id, [...(membersOf.get(row.team_id) ?? []), row.user_id]);
  }
  return {
    teams: ((teams.data ?? []) as TeamRow[]).map((row) => ({
      id: row.id,
      name: row.name,
      brands:
        row.brand_scope === 'all'
          ? { scope: 'all', brandIds: [] }
          : { scope: 'selected', brandIds: brandsOf.get(row.id) ?? [] },
      memberIds: membersOf.get(row.id) ?? [],
      aiSharePct: sharePctOf(row),
    })),
    available,
    canManage: me.role === 'admin',
  };
}

/** Makes a team (Admins only), with its brands. */
export async function createTeam(input: TeamInput): Promise<SaveTeamResult> {
  await assertWritable();
  const me = await requireTeamsAdmin();
  if (!(await teamsAvailable(me.organizationId))) return NO_PLAN;
  const parsed = teamInputSchema.safeParse(input);
  if (!parsed.success) return INVALID;
  const brands = await checkedBrands(me.organizationId, parsed.data.brands);
  if (!brands) return NO_BRANDS;
  if (await nameTaken(me.organizationId, parsed.data.name)) return NAME_TAKEN;
  const aiSharePct = parsed.data.aiSharePct ?? null;

  const { data, error } = await supabaseAdmin
    .from('teams')
    .insert({
      organization_id: me.organizationId,
      name: parsed.data.name,
      brand_scope: brands.scope,
      ai_share_pct: aiSharePct,
      created_by: me.user.id,
    })
    .select('id, name, brand_scope')
    .single();
  if (error) {
    // The database's limits (check_team), also when two were made at once.
    const refusal = teamWriteRefusal(error);
    if (refusal) return refusal;
    throw new Error(error.message);
  }
  const teamId = (data as TeamRow).id;
  await addTeamBrands(me.organizationId, teamId, brands, me.user.id);

  await recordActivity({
    organizationId: me.organizationId,
    actorId: me.user.id,
    action: 'team.team_created',
    target: { type: 'team', id: teamId },
    details: { name: parsed.data.name, brands: brandsDetail(brands), aiSharePct },
  });
  revalidatePath('/dashboard/settings');
  return { team: { id: teamId, name: parsed.data.name, brands, memberIds: [], aiSharePct } };
}

/** Brand access as the activity log keeps it: All brands, or how many. */
const brandsDetail = (brands: BrandAccessChoice): 'all' | number =>
  brands.scope === 'all' ? 'all' : brands.brandIds.length;

/**
 * Changes a team's name and brands (Admins only). Its people reach the new
 * brands from their next page; brands taken away, from then too.
 */
export async function updateTeam(teamId: string, input: TeamInput): Promise<SaveTeamResult> {
  await assertWritable();
  const me = await requireTeamsAdmin();
  if (!(await teamsAvailable(me.organizationId))) return NO_PLAN;
  if (!z.guid().safeParse(teamId).success) return NOT_FOUND;
  const parsed = teamInputSchema.safeParse(input);
  if (!parsed.success) return INVALID;
  const brands = await checkedBrands(me.organizationId, parsed.data.brands);
  if (!brands) return NO_BRANDS;

  const { data: found, error: readError } = await supabaseAdmin
    .from('teams')
    .select('id, ai_share_pct')
    .eq('id', teamId)
    .eq('organization_id', me.organizationId)
    .maybeSingle();
  if (readError) throw new Error(readError.message);
  if (!found) return NOT_FOUND;
  if (await nameTaken(me.organizationId, parsed.data.name, teamId)) return NAME_TAKEN;
  // Left out: the share stays as it is.
  const aiSharePct =
    parsed.data.aiSharePct === undefined ? sharePctOf(found as TeamRow) : parsed.data.aiSharePct;

  // The name and share first, which the database may refuse (the shares over
  // 100%), before any brand changes.
  const { error: shareError } = await supabaseAdmin
    .from('teams')
    .update({ name: parsed.data.name, ai_share_pct: aiSharePct })
    .eq('id', teamId)
    .eq('organization_id', me.organizationId);
  if (shareError) {
    const refusal = teamWriteRefusal(shareError);
    if (refusal) return refusal;
    throw new Error(shareError.message);
  }

  // New brands first, the scope next, the brands taken away last: halfway, the
  // team never reaches more than its old brands and its new ones together.
  await addTeamBrands(me.organizationId, teamId, brands, me.user.id);
  const { error } = await supabaseAdmin
    .from('teams')
    .update({ brand_scope: brands.scope })
    .eq('id', teamId)
    .eq('organization_id', me.organizationId);
  if (error) throw new Error(error.message);
  await removeOtherTeamBrands(me.organizationId, teamId, brands);

  const { data: members, error: membersError } = await supabaseAdmin
    .from('team_members')
    .select('user_id')
    .eq('team_id', teamId)
    .eq('organization_id', me.organizationId);
  if (membersError) throw new Error(membersError.message);

  await recordActivity({
    organizationId: me.organizationId,
    actorId: me.user.id,
    action: 'team.team_updated',
    target: { type: 'team', id: teamId },
    details: { name: parsed.data.name, brands: brandsDetail(brands), aiSharePct },
  });
  revalidatePath('/dashboard/settings');
  return {
    team: {
      id: teamId,
      name: parsed.data.name,
      brands,
      memberIds: ((members ?? []) as { user_id: string }[]).map((m) => m.user_id),
      aiSharePct,
    },
  };
}

/**
 * Deletes a team (Admins only). Its people leave it and keep their own
 * brands; the team's brands are no longer theirs. Open while the workspace
 * is read-only: it only takes access away.
 */
export async function deleteTeam(teamId: string): Promise<DeleteTeamResult> {
  const me = await requireTeamsAdmin();
  if (!z.guid().safeParse(teamId).success) return NOT_FOUND;
  const { data, error } = await supabaseAdmin
    .from('teams')
    .delete()
    .eq('id', teamId)
    .eq('organization_id', me.organizationId)
    .select('id, name')
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return NOT_FOUND;

  await recordActivity({
    organizationId: me.organizationId,
    actorId: me.user.id,
    action: 'team.team_deleted',
    target: { type: 'team', id: teamId },
    details: { name: data.name as string },
  });
  revalidatePath('/dashboard/settings');
  return { ok: true };
}

/**
 * Puts a person of the workspace in a team, or takes them out of theirs
 * (`teamId` null), from Members or the team's editor (Admins only). One team
 * per person: joining one leaves the other.
 */
export async function setMemberTeam(
  userId: string,
  teamId: string | null,
): Promise<SetMemberTeamResult> {
  await assertWritable();
  const me = await requireTeamsAdmin();
  const memberNotFound = { error: 'Member not found', code: 'member_not_found' } as const;
  if (!z.guid().safeParse(userId).success) return memberNotFound;
  if (teamId !== null && !z.guid().safeParse(teamId).success) return NOT_FOUND;

  const [member, team] = await Promise.all([
    supabaseAdmin
      .from('profiles')
      .select('id')
      .eq('id', userId)
      .eq('organization_id', me.organizationId)
      .maybeSingle(),
    teamId === null
      ? null
      : supabaseAdmin
          .from('teams')
          .select('id, name')
          .eq('id', teamId)
          .eq('organization_id', me.organizationId)
          .maybeSingle(),
  ]);
  if (member.error) throw new Error(member.error.message);
  if (team?.error) throw new Error(team.error.message);
  if (!member.data) return memberNotFound;

  if (teamId === null) {
    const { error } = await supabaseAdmin
      .from('team_members')
      .delete()
      .eq('user_id', userId)
      .eq('organization_id', me.organizationId);
    if (error) throw new Error(error.message);
  } else {
    if (!team?.data) return NOT_FOUND;
    if (!(await teamsAvailable(me.organizationId))) return NO_PLAN;
    const { error } = await supabaseAdmin.from('team_members').upsert(
      {
        user_id: userId,
        organization_id: me.organizationId,
        team_id: teamId,
        added_by: me.user.id,
        added_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' },
    );
    if (error) throw new Error(error.message);
  }

  await recordActivity({
    organizationId: me.organizationId,
    actorId: me.user.id,
    action: 'team.member_team_changed',
    target: { type: 'member', id: userId },
    details: { team: (team?.data?.name as string | undefined) ?? null },
  });
  revalidatePath('/dashboard/settings');
  return { ok: true };
}
