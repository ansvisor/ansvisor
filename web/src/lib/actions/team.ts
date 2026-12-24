'use server';

import { randomBytes } from 'crypto';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { readMemberEmails } from '@/lib/member-emails';
import {
  brandAccessOf,
  brandReaders,
  readMemberBrandAccess,
  type BrandAccess,
} from '@/lib/brand-access';
import { customRolePermissionsOf, mayDoAdminWork } from '@/lib/custom-role-permissions';
import { ROLE_DEFAULT_PERMISSIONS, type Permission } from '@/lib/permissions';
import { enforceLimit, getOrgPlan } from '@/lib/guards/plan-guard';
import { hasFeature } from '@/config/plans';
import { assertWritable } from '@/lib/subscription-guard';
import { recordActivity } from '@/lib/activity-log/record';
import { sendInviteEmail } from '@/lib/invite-email';

export type TeamRole = 'admin' | 'manager' | 'analyst' | 'agency_partner';

/**
 * Which brands a person sees (BRAND-ACCESS D2): All brands, or the brands
 * shared with them (and the demo brand, which is everyone's). Admins always
 * have All brands (D3).
 */
export type BrandScope = 'all' | 'selected';

export interface BrandAccessChoice {
  scope: BrandScope;
  /** The brands shared, for Selected brands; empty for All brands. */
  brandIds: string[];
}

export interface TeamMember {
  userId: string;
  email: string;
  fullName: string | null;
  avatarUrl: string | null;
  role: TeamRole;
  /** The custom role they hold on that role (00670), or null. */
  customRoleId: string | null;
  createdAt: string;
  isCurrentUser: boolean;
  /**
   * The member's brand access. An admin reads everyone's; anyone else their
   * own, and the others' as All brands (which brands an admin shared with
   * someone is the admins' to see).
   */
  brandAccess: BrandAccessChoice;
}

export interface TeamInvitation {
  id: string;
  email: string;
  role: TeamRole;
  status: 'pending' | 'accepted' | 'expired' | 'revoked';
  invitedBy: string | null;
  expiresAt: string;
  createdAt: string;
  acceptedAt: string | null;
  /** The brands it shares: admins only (00390); All brands for anyone else. */
  brandAccess: BrandAccessChoice;
}

export interface TeamInfo {
  memberCount: number;
  pendingCount: number;
  seatsUsed: number;
  maxTeamMembers: number;
  canInvite: boolean;
  planName: string;
  /**
   * Whether the plan allows more than one brand: only then is there a brand
   * to choose (BRAND-ACCESS §9 Q1).
   */
  multiBrand: boolean;
}

/** A brand an admin may share, as the brand picker lists it. */
export interface ShareableBrand {
  id: string;
  name: string;
}

const ALL_BRANDS: BrandAccessChoice = { scope: 'all', brandIds: [] };

/** Brand ids a choice may name: a few hundred at most, each a uuid. */
const brandIdsSchema = z.array(z.guid()).max(500);

/** Brand access as the activity log keeps it: All brands, or how many. */
function brandAccessDetails(access: BrandAccessChoice): { brands: 'all' | number } {
  return { brands: access.scope === 'all' ? 'all' : access.brandIds.length };
}

async function getCurrentUserAndOrg() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) throw new Error('Unauthorized');

  const { data: profile } = await supabase
    .from('profiles')
    .select('id, role, organization_id')
    .eq('id', user.id)
    .single();

  if (!profile?.organization_id) throw new Error('No organization');

  return {
    user,
    profile: profile as { id: string; role: TeamRole; organization_id: string },
  };
}

// A stable code as the digest too: production keeps only that, and the
// browser says it in the person's language (serverErrors.admin_required, LOC-008).
const adminRequired = () =>
  Object.assign(new Error('Only admins can manage team members'), {
    code: 'admin_required',
    digest: 'admin_required',
  });

/**
 * What a member who manages the team without being an Admin may give: their
 * own permissions and brands. Null for an Admin, who may give anything.
 */
type TeamManagerLimits = { permissions: readonly Permission[]; brands: BrandAccess } | null;

/**
 * Someone who may manage the team (#3649): an Admin, or a Manager whose
 * custom role (00670) holds `members`. Such a Manager acts within their own
 * access: never on an Admin or an Admin's invitation, never giving a role
 * with a permission they lack (Admin never), and never sharing a brand they
 * can't open themselves (mayGiveRole, withinOwnBrands).
 */
async function requireTeamManager() {
  const { user, profile } = await getCurrentUserAndOrg();
  if (profile.role === 'admin') return { user, profile, limits: null as TeamManagerLimits };
  if (profile.role !== 'manager') throw adminRequired();
  const permissions = await customRolePermissionsOf(user.id, profile.organization_id, 'manager');
  if (!permissions?.includes('members')) throw adminRequired();
  const { data: own, error } = await supabaseAdmin
    .from('profiles')
    .select('role, organization_id, brand_scope')
    .eq('id', user.id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const brands = await brandAccessOf(own, user.id, profile.organization_id);
  if (!brands) throw adminRequired();
  return { user, profile, limits: { permissions, brands } as TeamManagerLimits };
}

/** Whether the role is one the team manager may give: every permission of it theirs. */
function mayGiveRole(limits: TeamManagerLimits, role: TeamRole): boolean {
  if (!limits) return true;
  if (role === 'admin') return false;
  const needs = ROLE_DEFAULT_PERMISSIONS[role] as readonly Permission[] | undefined;
  return !!needs && needs.every((permission) => limits.permissions.includes(permission));
}

/** Whether the brands are all ones the team manager may open themselves. */
function withinOwnBrands(limits: TeamManagerLimits, access: BrandAccessChoice): boolean {
  if (!limits || limits.brands === 'all') return true;
  const own = limits.brands;
  return access.scope === 'selected' && access.brandIds.every((id) => own.includes(id));
}

/** A member the team manager may act on: in the workspace, and no Admin unless they are one. */
async function memberRoleFor(
  organizationId: string,
  userId: string,
  limits: TeamManagerLimits,
): Promise<{ role: TeamRole; customRoleId: string | null } | null> {
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('role, custom_role_id')
    .eq('id', userId)
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const role = data.role as TeamRole;
  if (limits && role === 'admin') throw adminRequired();
  return { role, customRoleId: (data.custom_role_id as string | null) ?? null };
}

export async function getTeamInfo(): Promise<TeamInfo> {
  const { profile } = await getCurrentUserAndOrg();

  const [{ count: memberCount }, { count: pendingCount }, plan] = await Promise.all([
    supabaseAdmin
      .from('profiles')
      .select('*', { count: 'exact', head: true })
      .eq('organization_id', profile.organization_id),
    supabaseAdmin
      .from('invitations')
      .select('*', { count: 'exact', head: true })
      .eq('organization_id', profile.organization_id)
      .eq('status', 'pending'),
    getOrgPlan(profile.organization_id),
  ]);

  const mc = memberCount ?? 0;
  const pc = pendingCount ?? 0;
  const seatsUsed = mc + pc;
  const max = plan.limits.maxTeamMembers;
  const canInvite = max === -1 || seatsUsed < max;

  return {
    memberCount: mc,
    pendingCount: pc,
    seatsUsed,
    maxTeamMembers: max,
    canInvite,
    planName: plan.name,
    multiBrand: plan.limits.maxBrands !== 1,
  };
}

/**
 * The organization's brands an admin may share with someone, oldest first:
 * not the demo brand, which everyone sees. Admins only.
 */
export async function listShareableBrands(): Promise<ShareableBrand[]> {
  const { profile, limits } = await requireTeamManager();
  const brands = await readShareableBrands(profile.organization_id);
  // A Manager who manages the team shares only their own brands.
  const own = limits?.brands;
  return !own || own === 'all' ? brands : brands.filter((b) => own.includes(b.id));
}

async function readShareableBrands(organizationId: string): Promise<ShareableBrand[]> {
  const { data, error } = await supabaseAdmin
    .from('brands')
    .select('id, name')
    .eq('organization_id', organizationId)
    .eq('is_demo', false)
    .order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((b) => ({ id: b.id as string, name: b.name as string }));
}

/**
 * A brand choice checked against the organization: All brands for an admin
 * (D3), and for Selected brands the organization's brands it names, at least
 * one. Null when there is none left to share.
 */
async function checkedChoice(
  organizationId: string,
  role: TeamRole,
  choice: BrandAccessChoice,
): Promise<BrandAccessChoice | null> {
  if (role === 'admin' || choice.scope !== 'selected') return ALL_BRANDS;
  const ids = brandIdsSchema.safeParse(choice.brandIds);
  if (!ids.success) return null;
  const shareable = new Set((await readShareableBrands(organizationId)).map((b) => b.id));
  const brandIds = [...new Set(ids.data)].filter((id) => shareable.has(id));
  return brandIds.length > 0 ? { scope: 'selected', brandIds } : null;
}

export async function listMembers(): Promise<TeamMember[]> {
  const { user, profile } = await getCurrentUserAndOrg();
  // Who sees everyone's brands: an Admin, or a custom role with `members` (00670).
  const managesTeam = await mayDoAdminWork(
    user.id,
    profile.organization_id,
    profile.role,
    'members',
  );
  const [members, access] = await Promise.all([
    readMembers(user.id, profile.organization_id),
    readMemberBrandAccess(profile.organization_id),
  ]);
  return members.map((member) => ({
    ...member,
    brandAccess:
      managesTeam || member.isCurrentUser ? (access.get(member.userId) ?? ALL_BRANDS) : ALL_BRANDS,
  }));
}

/**
 * The people an action of the brand may be assigned to, for the assignee
 * pickers (BRAND-ACCESS §3.1): the members who may use the brand, in the
 * team's order. The caller must use it too; a brand they can't reads as not
 * found.
 */
export async function listBrandMembers(brandId: string): Promise<TeamMember[]> {
  const { user, profile } = await getCurrentUserAndOrg();
  const [readers, members] = await Promise.all([
    brandReaders(profile.organization_id, [brandId]),
    readMembers(user.id, profile.organization_id),
  ]);
  if (!readers.has(user.id)) throw new Error('Brand not found');
  return members
    .filter((member) => readers.has(member.userId))
    .map((member) => ({ ...member, brandAccess: ALL_BRANDS }));
}

/** A person who can see a brand, as Brand settings › People lists them. */
export interface BrandPerson {
  userId: string;
  name: string;
  /** Admins only, as in Roles & access. */
  email: string | null;
  role: TeamRole;
  isCurrentUser: boolean;
  /**
   * Why they see it, for admins: All brands, or shared with them (Selected
   * brands). Null for anyone else: which brands an admin shared with
   * someone is the admins' to see.
   */
  access: 'all' | 'shared' | null;
}

export interface BrandPeople {
  people: BrandPerson[];
  /** The caller is an admin (Edit brands is in Settings › Team). */
  isAdmin: boolean;
  /** The demo brand: everyone sees it. */
  isDemo: boolean;
}

/**
 * Who can see the brand (BRAND-ACCESS §3.2, Brand settings › People, PR 13):
 * the organization's members who may use it, in the team's order. The
 * caller must see it too; a brand they can't reads as not found.
 */
export async function listBrandPeople(brandId: string): Promise<BrandPeople> {
  const { user, profile } = await getCurrentUserAndOrg();
  const isAdmin = profile.role === 'admin';
  const [readers, members, access, brand] = await Promise.all([
    brandReaders(profile.organization_id, [brandId]),
    readMembers(user.id, profile.organization_id),
    isAdmin ? readMemberBrandAccess(profile.organization_id) : null,
    supabaseAdmin
      .from('brands')
      .select('is_demo')
      .eq('id', brandId)
      .eq('organization_id', profile.organization_id)
      .maybeSingle(),
  ]);
  if (brand.error) throw new Error(brand.error.message);
  if (!brand.data || !readers.has(user.id)) throw new Error('Brand not found');
  const isDemo = brand.data.is_demo === true;
  return {
    isAdmin,
    isDemo,
    people: members
      .filter((member) => readers.has(member.userId))
      .map((member) => ({
        userId: member.userId,
        name: member.fullName?.trim() || member.email.split('@')[0] || '',
        email: isAdmin ? member.email || null : null,
        role: member.role,
        isCurrentUser: member.isCurrentUser,
        // Everyone sees the demo brand, whatever their brands.
        access:
          access && !isDemo
            ? access.get(member.userId)?.scope === 'selected'
              ? 'shared'
              : 'all'
            : null,
      })),
  };
}

/** The organization's members, the earliest first, with their e-mails. */
async function readMembers(
  userId: string,
  organizationId: string,
): Promise<Omit<TeamMember, 'brandAccess'>[]> {
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id, full_name, avatar_url, role, custom_role_id, created_at')
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: true });

  if (error) throw new Error(error.message);

  const userIds = (data ?? []).map((p) => p.id as string);
  if (userIds.length === 0) return [];

  const emailMap = await readMemberEmails(userIds);

  return (data ?? []).map((p) => ({
    userId: p.id as string,
    email: emailMap.get(p.id as string) ?? '',
    fullName: (p.full_name as string | null) ?? null,
    avatarUrl: (p.avatar_url as string | null) ?? null,
    role: p.role as TeamRole,
    customRoleId: (p.custom_role_id as string | null) ?? null,
    createdAt: p.created_at as string,
    isCurrentUser: p.id === userId,
  }));
}

/**
 * The organization's pending invitations, as everyone in Settings › Team sees
 * them. Only admins read invitations themselves (00390: an invitation names
 * the brands it shares), so the list comes from the server, without the
 * token or the brands.
 */
export async function listInvitations(): Promise<TeamInvitation[]> {
  const { user, profile } = await getCurrentUserAndOrg();
  // An Admin, or a custom role with `members` (00670): who sees what an invitation shares.
  const isAdmin = await mayDoAdminWork(user.id, profile.organization_id, profile.role, 'members');

  const { data, error } = await supabaseAdmin
    .from('invitations')
    .select(
      'id, email, role, status, invited_by, expires_at, created_at, accepted_at, brand_scope, brand_ids',
    )
    .eq('organization_id', profile.organization_id)
    .eq('status', 'pending')
    .order('created_at', { ascending: false });

  if (error) throw new Error(error.message);

  return (data ?? []).map((i) => ({
    id: i.id as string,
    email: i.email as string,
    role: i.role as TeamRole,
    status: i.status as TeamInvitation['status'],
    invitedBy: (i.invited_by as string | null) ?? null,
    expiresAt: i.expires_at as string,
    createdAt: i.created_at as string,
    acceptedAt: (i.accepted_at as string | null) ?? null,
    brandAccess:
      isAdmin && i.brand_scope === 'selected'
        ? { scope: 'selected', brandIds: (i.brand_ids as string[] | null) ?? [] }
        : ALL_BRANDS,
  }));
}

/** A refusal's stable code, for the browser to say it in the person's language (LOC-008). */
export type TeamErrorCode =
  | 'invalid_email'
  | 'no_brands'
  | 'already_member'
  | 'already_invited'
  | 'admin_all_brands'
  | 'beyond_own_access'
  | 'not_found';

export type InviteMemberResult =
  | { inviteLink: string; emailSent: boolean }
  | { error: string; code?: TeamErrorCode };

/**
 * User-facing failures (bad email, existing member, duplicate pending invite,
 * insert errors) come back as a VALUE: production masks every error thrown
 * from a server action, so the actionable message (e.g. "A pending invitation
 * already exists for this email") would otherwise reach users as the
 * meaningless digest string (#550).
 */
/**
 * Where Supabase's invite e-mail sends the invitee: /auth/confirm, which
 * verifies the e-mail's OTP (signing a new invitee in) and then forwards to
 * the invitation page. The live Invite User template appends
 * `&token_hash=…&type=invite` to `{{ .RedirectTo }}`, so it must already
 * carry a query string: the bare /invite/{token} link (#3320) arrived as
 * /invite/{token}&token_hash=…, an invitation that doesn't exist. The
 * invitation page still repairs such links (app/[locale]/invite/[token]).
 */
function inviteEmailRedirect(appUrl: string, token: string): string {
  return `${appUrl}/auth/confirm?next=${encodeURIComponent(`/invite/${token}`)}`;
}

/**
 * E-mail an invitation; true when one went out. Supabase's invite mail goes
 * only to BRAND-NEW addresses: for one already registered it answers with an
 * error (in `error`, it doesn't throw), so that person got nothing and
 * couldn't join. Then the API sends our own invite e-mail, with the same
 * link (sendInviteEmail). False when neither went out, so the UI tells the
 * inviter to share the link. Logs the invitation and organization ids, never
 * the address (PII in persistent logs).
 */
async function emailInvitation(
  invitationId: string,
  email: string,
  redirectTo: string,
  token: string,
  organizationId: string,
): Promise<boolean> {
  let supabaseError: unknown = null;
  try {
    const { error } = await supabaseAdmin.auth.admin.inviteUserByEmail(email, {
      redirectTo,
      data: { invitation_token: token },
    });
    supabaseError = error ?? null;
  } catch (err) {
    supabaseError = err;
  }
  if (!supabaseError) return true;
  const sent = await sendInviteEmail(invitationId);
  if (!sent) {
    console.warn(
      `[invite] invite email not sent (invitation=${invitationId}, org=${organizationId})`,
      supabaseError,
    );
  }
  return sent;
}

export async function inviteMember(
  email: string,
  role: TeamRole,
  brands: BrandAccessChoice = ALL_BRANDS,
): Promise<InviteMemberResult> {
  await assertWritable();
  const { user, profile, limits } = await requireTeamManager();
  const normalizedEmail = email.trim().toLowerCase();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    return { error: 'Invalid email address', code: 'invalid_email' };
  }

  // The brands it shares, kept by the invitation until it is accepted.
  const access = await checkedChoice(profile.organization_id, role, brands);
  if (!access) return { error: 'Choose at least one brand', code: 'no_brands' };
  if (!mayGiveRole(limits, role) || !withinOwnBrands(limits, access)) {
    return { error: 'You can only give access you have yourself', code: 'beyond_own_access' };
  }

  const [{ count: memberCount }, { count: inviteCount }] = await Promise.all([
    supabaseAdmin
      .from('profiles')
      .select('*', { count: 'exact', head: true })
      .eq('organization_id', profile.organization_id),
    supabaseAdmin
      .from('invitations')
      .select('*', { count: 'exact', head: true })
      .eq('organization_id', profile.organization_id)
      .eq('status', 'pending'),
  ]);

  const total = (memberCount ?? 0) + (inviteCount ?? 0);
  await enforceLimit(profile.organization_id, 'maxTeamMembers', total);

  const { data: existingMember } = await supabaseAdmin
    .from('profiles')
    .select('id')
    .eq('organization_id', profile.organization_id)
    .limit(1);

  if (existingMember && existingMember.length > 0) {
    const { data: authUsers } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 200 });
    const matched = authUsers?.users?.find((u) => u.email?.toLowerCase() === normalizedEmail);
    if (matched) {
      const { data: matchedProfile } = await supabaseAdmin
        .from('profiles')
        .select('organization_id')
        .eq('id', matched.id)
        .maybeSingle();
      if (matchedProfile?.organization_id === profile.organization_id) {
        return { error: 'This user is already a member of your team', code: 'already_member' };
      }
    }
  }

  const token = randomBytes(32).toString('hex');
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';

  // The link we surface to the admin (dashboard "share this link directly" +
  // clipboard) is the direct, self-contained accept page. It looks the
  // invitation up by token and routes to sign-up/accept on its own, so it
  // NEVER depends on Supabase's email OTP params.
  //
  // Previously this returned an /auth/confirm link, which only works
  // once the invite EMAIL template appends token_hash + type. Opened directly
  // (which is exactly what the "share this link" affordance does) it has
  // neither, so /auth/confirm bounced to /sign-in?error=auth_confirm_missing_params.
  // resendInvitation already returned this direct form; inviteMember now matches.
  const shareLink = `${appUrl}/invite/${token}`;

  const emailRedirectTo = inviteEmailRedirect(appUrl, token);

  const { data: invitation, error: insertError } = await supabaseAdmin
    .from('invitations')
    .insert({
      organization_id: profile.organization_id,
      email: normalizedEmail,
      role,
      token,
      invited_by: user.id,
      brand_scope: access.scope,
      brand_ids: access.brandIds,
    })
    .select()
    .single();

  if (insertError) {
    if (insertError.code === '23505') {
      return {
        error: 'A pending invitation already exists for this email',
        code: 'already_invited',
      };
    }
    return { error: insertError.message };
  }

  const emailSent = await emailInvitation(
    invitation.id as string,
    normalizedEmail,
    emailRedirectTo,
    token,
    profile.organization_id,
  );

  // The activity log (00602): the role and brands it gives, never the address.
  await recordActivity({
    organizationId: profile.organization_id,
    actorId: user.id,
    action: 'team.member_invited',
    target: { type: 'invitation', id: invitation.id as string },
    details: { role, ...brandAccessDetails(access) },
  });

  revalidatePath('/dashboard/settings');
  return { inviteLink: shareLink, emailSent };
}

/** Open while the workspace is read-only: it takes back access, never gives it. */
export async function revokeInvitation(invitationId: string) {
  const { user, profile, limits } = await requireTeamManager();

  // An Admin by their own access; a Manager who manages the team never an Admin's invitation.
  const { error } = limits
    ? await supabaseAdmin
        .from('invitations')
        .update({ status: 'revoked' })
        .eq('id', invitationId)
        .eq('organization_id', profile.organization_id)
        .neq('role', 'admin')
    : await (await createClient())
        .from('invitations')
        .update({ status: 'revoked' })
        .eq('id', invitationId)
        .eq('organization_id', profile.organization_id);

  if (error) throw new Error(error.message);
  await recordActivity({
    organizationId: profile.organization_id,
    actorId: user.id,
    action: 'team.invite_revoked',
    target: { type: 'invitation', id: invitationId },
  });
  revalidatePath('/dashboard/settings');
}

export async function resendInvitation(invitationId: string) {
  await assertWritable();
  const { profile, limits } = await requireTeamManager();

  const { data: invitation, error } = await supabaseAdmin
    .from('invitations')
    .select('*')
    .eq('id', invitationId)
    .eq('organization_id', profile.organization_id)
    .single();

  if (error || !invitation) throw new Error('Invitation not found');
  if (invitation.status !== 'pending') {
    throw new Error('Only pending invitations can be resent');
  }
  // Sending it again gives its access again: only access the sender may give.
  const invited: BrandAccessChoice =
    invitation.brand_scope === 'selected'
      ? { scope: 'selected', brandIds: (invitation.brand_ids as string[] | null) ?? [] }
      : ALL_BRANDS;
  if (!mayGiveRole(limits, invitation.role as TeamRole) || !withinOwnBrands(limits, invited)) {
    throw adminRequired();
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
  const inviteLink = `${appUrl}/invite/${invitation.token}`;

  const newExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  await supabaseAdmin
    .from('invitations')
    .update({ expires_at: newExpiresAt })
    .eq('id', invitationId);

  // The link stays valid whether or not an e-mail goes out.
  const emailSent = await emailInvitation(
    invitation.id as string,
    invitation.email as string,
    inviteEmailRedirect(appUrl, invitation.token as string),
    invitation.token as string,
    profile.organization_id,
  );

  revalidatePath('/dashboard/settings');
  return { inviteLink, emailSent };
}

/**
 * A member's role: a built-in role, or a custom role of the workspace
 * (00670), which sets its base as their role. A built-in role takes their
 * custom role away. A custom role needs the plan's custom roles; a Manager
 * who manages the team gives only one whose permissions are all theirs.
 */
export async function updateMemberRole(
  userId: string,
  role: TeamRole,
  customRoleId: string | null = null,
) {
  await assertWritable();
  const { user, profile, limits } = await requireTeamManager();

  if (userId === user.id) {
    throw new Error('You cannot change your own role');
  }

  let customRole: { name: string } | null = null;
  if (customRoleId) {
    const picked = await readCustomRole(profile.organization_id, customRoleId);
    if (!picked) throw new Error('Role not found');
    if (!hasFeature(await getOrgPlan(profile.organization_id), 'custom_roles')) {
      throw new Error('Custom roles come with Enterprise and agency plans');
    }
    if (limits && !picked.permissions.every((p) => limits.permissions.includes(p))) {
      throw adminRequired();
    }
    role = picked.baseRole;
    customRole = { name: picked.name };
  } else if (!mayGiveRole(limits, role)) {
    throw adminRequired();
  }

  // The role before, for the activity log: only a member of this workspace
  // (never an Admin for a Manager who manages the team).
  const before = await memberRoleFor(profile.organization_id, userId, limits);

  const { error } = await supabaseAdmin
    .from('profiles')
    .update({ role, custom_role_id: customRoleId })
    .eq('id', userId)
    .eq('organization_id', profile.organization_id);

  if (error) throw new Error(error.message);
  if (before && (before.role !== role || before.customRoleId !== customRoleId)) {
    await recordActivity({
      organizationId: profile.organization_id,
      actorId: user.id,
      action: 'team.role_changed',
      target: { type: 'member', id: userId },
      details: {
        role,
        previousRole: before.role as string,
        ...(customRole ? { customRole: customRole.name } : {}),
      },
    });
  }
  revalidatePath('/dashboard/settings');
}

/** One of the workspace's custom roles, as a member is given it; null when it isn't one. */
async function readCustomRole(
  organizationId: string,
  roleId: string,
): Promise<{ name: string; baseRole: TeamRole; permissions: Permission[] } | null> {
  if (!z.guid().safeParse(roleId).success) return null;
  const { data, error } = await supabaseAdmin
    .from('custom_roles')
    .select('name, base_role, permissions')
    .eq('id', roleId)
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  return {
    name: data.name as string,
    baseRole: data.base_role as TeamRole,
    permissions: (data.permissions as Permission[] | null) ?? [],
  };
}

export type SetMemberBrandsResult =
  | { brandAccess: BrandAccessChoice }
  | { error: string; code?: TeamErrorCode };

/**
 * An admin's Edit brands (BRAND-ACCESS §3.2, Q2: admins only): All brands,
 * or the organization's brands named (at least one). An admin always has
 * All brands, and so does the caller (admins can't narrow themselves).
 * Written in one transaction (set_member_brand_access, 00471): the person
 * sees the new brands from their next page.
 */
export async function setMemberBrands(
  userId: string,
  brands: BrandAccessChoice,
): Promise<SetMemberBrandsResult> {
  await assertWritable();
  const { user, profile, limits } = await requireTeamManager();
  if (userId === user.id)
    return { error: 'Admins always have All brands', code: 'admin_all_brands' };

  const { data: member, error: memberError } = await supabaseAdmin
    .from('profiles')
    .select('role')
    .eq('id', userId)
    .eq('organization_id', profile.organization_id)
    .maybeSingle();
  if (memberError) throw new Error(memberError.message);
  if (!member) return { error: 'Member not found', code: 'not_found' };
  if (member.role === 'admin') {
    return { error: 'Admins always have All brands', code: 'admin_all_brands' };
  }

  const access = await checkedChoice(profile.organization_id, member.role as TeamRole, brands);
  if (!access) return { error: 'Choose at least one brand', code: 'no_brands' };
  if (!withinOwnBrands(limits, access)) {
    return { error: 'You can only give access you have yourself', code: 'beyond_own_access' };
  }

  const { data, error } = await supabaseAdmin.rpc('set_member_brand_access', {
    p_organization_id: profile.organization_id,
    p_user_id: userId,
    p_brand_scope: access.scope,
    p_brand_ids: access.brandIds,
    p_granted_by: user.id,
  });
  if (error) return { error: error.message };

  await recordActivity({
    organizationId: profile.organization_id,
    actorId: user.id,
    action: 'team.brand_access_changed',
    target: { type: 'member', id: userId },
    details: brandAccessDetails(access),
  });

  revalidatePath('/dashboard/settings');
  return {
    brandAccess:
      access.scope === 'all'
        ? ALL_BRANDS
        : { scope: 'selected', brandIds: (data as string[] | null) ?? access.brandIds },
  };
}

/** Open while the workspace is read-only: it takes back access, never gives it. */
export async function removeMember(userId: string) {
  const { user, profile, limits } = await requireTeamManager();

  if (userId === user.id) {
    throw new Error('You cannot remove yourself from the team');
  }
  // A Manager who manages the team never removes an Admin.
  if (limits) await memberRoleFor(profile.organization_id, userId, limits);

  const { error } = await supabaseAdmin
    .from('profiles')
    .update({ organization_id: null })
    .eq('id', userId)
    .eq('organization_id', profile.organization_id);

  if (error) throw new Error(error.message);

  // The member's author stays, but no longer as them: only they may unlink
  // themself from a session, so once they're gone only the service client
  // can, and the author would read "Another member is this author" forever.
  // A retry finds the profile already out and clears the link then.
  const { error: authorError } = await supabaseAdmin
    .from('content_authors')
    .update({ user_id: null })
    .eq('organization_id', profile.organization_id)
    .eq('user_id', userId);

  if (authorError) throw new Error(authorError.message);
  await recordActivity({
    organizationId: profile.organization_id,
    actorId: user.id,
    action: 'team.member_removed',
    target: { type: 'member', id: userId },
  });
  revalidatePath('/dashboard/settings');
}

export type AcceptInvitationResult = { organizationId: string; role: TeamRole } | { error: string };

/** Postgres' code for a function that isn't there, and PostgREST's for one not in its cache. */
const MISSING_FUNCTION = new Set(['42883', 'PGRST202']);

/**
 * User-facing failures (stale/invalid token, expired invite, wrong signed-in
 * account) come back as a VALUE: production masks every error thrown from a
 * server action, so the most actionable message in this flow — telling the
 * user which email to sign in with — would otherwise reach them as the
 * meaningless digest string (#550).
 *
 * Open while the workspace is read-only: the invited person's own account
 * joins, and finds the workspace read-only.
 */
export async function acceptInvitation(token: string): Promise<AcceptInvitationResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) throw new Error('You must be signed in to accept an invitation');

  const { data: invitation, error } = await supabaseAdmin
    .from('invitations')
    .select('*')
    .eq('token', token)
    .maybeSingle();

  if (error || !invitation) return { error: 'Invitation not found' };

  if (invitation.status !== 'pending') {
    return { error: 'This invitation is no longer valid' };
  }

  const expiresAt = new Date(invitation.expires_at as string);
  if (expiresAt.getTime() < Date.now()) {
    await supabaseAdmin.from('invitations').update({ status: 'expired' }).eq('id', invitation.id);
    return { error: 'This invitation has expired' };
  }

  const inviteEmail = (invitation.email as string).toLowerCase();
  const userEmail = user.email?.toLowerCase() ?? '';
  if (inviteEmail !== userEmail) {
    return { error: `This invitation was sent to ${inviteEmail}. Please sign in with that email.` };
  }

  // The person joins with the invitation's role and brands, and the
  // invitation is used, in one transaction (00471): a Selected-brands
  // invitation never leaves them with All brands.
  const { error: acceptErr } = await supabaseAdmin.rpc('accept_invitation', {
    p_invitation_id: invitation.id,
    p_user_id: user.id,
  });

  if (acceptErr && MISSING_FUNCTION.has(acceptErr.code ?? '')) {
    // Before 00471 is applied: as before, for an All-brands invitation only.
    if (invitation.brand_scope === 'selected') {
      return { error: 'This invitation can’t be accepted yet. Please try again later.' };
    }
    const { error: profileErr } = await supabaseAdmin
      .from('profiles')
      .update({
        organization_id: invitation.organization_id,
        role: invitation.role,
        onboarding_completed: true,
      })
      .eq('id', user.id);
    if (profileErr) return { error: profileErr.message };
    await supabaseAdmin
      .from('invitations')
      .update({ status: 'accepted', accepted_at: new Date().toISOString() })
      .eq('id', invitation.id);
  } else if (acceptErr) {
    return { error: acceptErr.message };
  }

  revalidatePath('/dashboard');

  return {
    organizationId: invitation.organization_id as string,
    role: invitation.role as TeamRole,
  };
}

export async function getInvitationByToken(token: string) {
  const { data, error } = await supabaseAdmin
    .from('invitations')
    .select('id, email, role, status, expires_at, organization_id, organizations(name)')
    .eq('token', token)
    .maybeSingle();

  if (error || !data) return null;

  return {
    id: data.id as string,
    email: data.email as string,
    role: data.role as TeamRole,
    status: data.status as TeamInvitation['status'],
    expiresAt: data.expires_at as string,
    organizationId: data.organization_id as string,
    organizationName: (data.organizations as unknown as { name: string } | null)?.name ?? null,
  };
}
