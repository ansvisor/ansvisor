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
export type ScimRefusalCode = 'plan' | 'no_sso' | 'google_connected';

export type CreateScimTokenResult =
  | { token: string; lastFour: string }
  | { error: string; code: ScimRefusalCode };

export type RevokeScimTokenResult = { ok: true } | { error: string; code: 'not_found' };

/** A group the identity provider pushed, with its mapping (00674, #3483 part 7). */
export interface ScimGroupView {
  id: string;
  displayName: string;
  members: number;
  mapping: {
    teamId: string | null;
    role: ScimMappedRole;
    customRoleId: string | null;
    priority: number;
  } | null;
}

export type ScimMappedRole = 'admin' | 'manager' | 'analyst';

export interface ScimMappingInput {
  groupId: string;
  teamId: string | null;
  role: ScimMappedRole;
  customRoleId: string | null;
  priority: number;
}

export type ScimMappingRefusalCode = 'plan' | 'not_found' | 'invalid' | 'priority_taken';

export type SaveScimMappingResult =
  | { ok: true; changed: number }
  | { error: string; code: ScimMappingRefusalCode };

export type RemoveScimMappingResult =
  | { ok: true; changed: number }
  | { error: string; code: 'not_found' };

/** A line of the sync log, as Admins read it: names, never an e-mail sent by the provider. */
export interface ScimLogEntry {
  id: string;
  at: string;
  event: string;
  outcome: 'ok' | 'skipped' | 'failed';
  reason: string | null;
  /** The person, the group, or the Admin it was about. */
  who: string | null;
  count: number | null;
  lastFour: string | null;
  /** For access_changed: the role, custom role and team given. */
  role: ScimMappedRole | null;
  roleName: string | null;
  teamName: string | null;
  /** For a Google Workspace sync (#3701): what it did. */
  sync: { added: number; removed: number; changed: number; skipped: number } | null;
}

export interface ScimLog {
  entries: ScimLogEntry[];
  /** Skipped or failed in the last 30 days. */
  problems: number;
}

const NO_PLAN = { error: 'SCIM comes with the Enterprise plan', code: 'plan' } as const;
const NO_SSO = { error: 'Connect company sign-in first', code: 'no_sso' } as const;
const GOOGLE_CONNECTED = {
  error: 'Disconnect Google Workspace first',
  code: 'google_connected',
} as const;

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

async function googleConnected(organizationId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from('directory_connections')
    .select('organization_id')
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
  // One source per workspace (#3701): never a token beside Google Workspace.
  if (await googleConnected(me.organizationId)) return GOOGLE_CONNECTED;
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

// ─── Groups and their mappings (#3483 part 7) ───────────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAPPED_ROLES: readonly ScimMappedRole[] = ['admin', 'manager', 'analyst'];

/** The groups the identity provider pushed, with their people and mappings (Admins). */
export async function getScimGroups(): Promise<ScimGroupView[] | null> {
  const me = await currentProfile();
  if (me.role !== 'admin') return null;
  const [{ data: groups, error }, { data: mappings, error: mappingError }] = await Promise.all([
    supabaseAdmin
      .from('scim_groups')
      .select('id, display_name')
      .eq('organization_id', me.organizationId)
      .order('display_name', { ascending: true }),
    supabaseAdmin
      .from('scim_group_mappings')
      .select('group_id, team_id, role, custom_role_id, priority')
      .eq('organization_id', me.organizationId),
  ]);
  if (error) throw new Error(error.message);
  if (mappingError) throw new Error(mappingError.message);
  const rows = (groups ?? []) as { id: string; display_name: string }[];
  const byGroup = new Map(
    (
      (mappings ?? []) as {
        group_id: string;
        team_id: string | null;
        role: ScimMappedRole;
        custom_role_id: string | null;
        priority: number;
      }[]
    ).map((m) => [m.group_id, m]),
  );
  const counts = await Promise.all(
    rows.map(async (g) => {
      const { count, error: countError } = await supabaseAdmin
        .from('scim_group_members')
        .select('*', { count: 'exact', head: true })
        .eq('group_id', g.id)
        .eq('organization_id', me.organizationId);
      if (countError) throw new Error(countError.message);
      return count ?? 0;
    }),
  );
  return rows
    .map((g, i) => {
      const m = byGroup.get(g.id);
      return {
        id: g.id,
        displayName: g.display_name,
        members: counts[i],
        mapping: m
          ? {
              teamId: m.team_id,
              role: m.role,
              customRoleId: m.custom_role_id,
              priority: m.priority,
            }
          : null,
      };
    })
    .sort(
      (a, b) =>
        (a.mapping?.priority ?? Infinity) - (b.mapping?.priority ?? Infinity) ||
        a.displayName.localeCompare(b.displayName),
    );
}

/** Gives the group's people its team and role now (00676). */
async function applyGroup(organizationId: string, groupId: string): Promise<number> {
  const { data, error } = await supabaseAdmin
    .from('scim_group_members')
    .select('identity_id')
    .eq('group_id', groupId)
    .eq('organization_id', organizationId);
  if (error) throw new Error(error.message);
  const ids = ((data ?? []) as { identity_id: string }[]).map((r) => r.identity_id);
  if (ids.length === 0) return 0;
  const { data: changed, error: applyError } = await supabaseAdmin.rpc('scim_apply_access', {
    p_organization_id: organizationId,
    p_identity_ids: ids,
  });
  if (applyError) throw new Error(applyError.message);
  return Number(changed) || 0;
}

async function groupName(organizationId: string, groupId: string): Promise<string | null> {
  if (!UUID_RE.test(groupId)) return null;
  const { data, error } = await supabaseAdmin
    .from('scim_groups')
    .select('display_name')
    .eq('id', groupId)
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as { display_name: string } | null)?.display_name ?? null;
}

/**
 * Maps a pushed group to a team and a role (Admins of a plan with SCIM);
 * its people get them at once. The team and custom role must be the
 * workspace's, and the custom role on the role (the database checks it too).
 */
export async function saveScimGroupMapping(
  input: ScimMappingInput,
): Promise<SaveScimMappingResult> {
  await assertWritable();
  const me = await requireAdmin();
  if (!(await scimAllowed(me.organizationId))) return NO_PLAN;
  const invalid = { error: 'Check the mapping', code: 'invalid' } as const;
  if (
    !MAPPED_ROLES.includes(input.role) ||
    !Number.isInteger(input.priority) ||
    input.priority < 1 ||
    input.priority > 1000 ||
    (input.teamId !== null && !UUID_RE.test(input.teamId)) ||
    (input.customRoleId !== null && !UUID_RE.test(input.customRoleId))
  ) {
    return invalid;
  }
  const name = await groupName(me.organizationId, input.groupId);
  if (!name) return { error: 'No such group', code: 'not_found' };
  if (input.teamId) {
    const { data, error } = await supabaseAdmin
      .from('teams')
      .select('id')
      .eq('id', input.teamId)
      .eq('organization_id', me.organizationId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return invalid;
  }
  if (input.customRoleId) {
    const { data, error } = await supabaseAdmin
      .from('custom_roles')
      .select('id')
      .eq('id', input.customRoleId)
      .eq('organization_id', me.organizationId)
      .eq('base_role', input.role)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return invalid;
  }

  const { error } = await supabaseAdmin.from('scim_group_mappings').upsert(
    {
      group_id: input.groupId,
      organization_id: me.organizationId,
      team_id: input.teamId,
      role: input.role,
      custom_role_id: input.customRoleId,
      priority: input.priority,
      created_by: me.user.id,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'group_id' },
  );
  if (error?.code === '23505') {
    return { error: 'Another group has this order', code: 'priority_taken' };
  }
  if (error) throw new Error(error.message);

  const changed = await applyGroup(me.organizationId, input.groupId);
  await recordActivity({
    organizationId: me.organizationId,
    actorId: me.user.id,
    action: 'team.scim_group_mapped',
    target: { type: 'scim_group', id: input.groupId },
    details: { name, role: input.role, priority: input.priority },
  });
  revalidatePath('/dashboard/settings');
  return { ok: true, changed };
}

/**
 * Stops using a group (Admins): its people keep their access from their
 * other mapped groups, else go back to the role for a first company sign-in.
 */
export async function removeScimGroupMapping(groupId: string): Promise<RemoveScimMappingResult> {
  await assertWritable();
  const me = await requireAdmin();
  const name = await groupName(me.organizationId, groupId);
  if (!name) return { error: 'No such group', code: 'not_found' };
  const { data, error } = await supabaseAdmin
    .from('scim_group_mappings')
    .delete()
    .eq('group_id', groupId)
    .eq('organization_id', me.organizationId)
    .select('group_id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) return { error: 'No such mapping', code: 'not_found' };
  const changed = await applyGroup(me.organizationId, groupId);
  await recordActivity({
    organizationId: me.organizationId,
    actorId: me.user.id,
    action: 'team.scim_group_unmapped',
    target: { type: 'scim_group', id: groupId },
    details: { name },
  });
  revalidatePath('/dashboard/settings');
  return { ok: true, changed };
}

// ─── The sync log ───────────────────────────────────────────────────────────

const LOG_DAYS = 30;
const LOG_ROWS = 200;

type EventRow = {
  id: string;
  at: string;
  event: string;
  outcome: 'ok' | 'skipped' | 'failed';
  reason: string | null;
  identity_id: string | null;
  group_id: string | null;
  user_id: string | null;
  detail: Record<string, unknown> | null;
};

async function namesOf(
  table: 'teams' | 'custom_roles' | 'scim_groups' | 'scim_identities',
  column: 'name' | 'display_name' | 'user_name',
  organizationId: string,
  ids: string[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (ids.length === 0) return out;
  const { data, error } = await supabaseAdmin
    .from(table)
    .select(`id, ${column}`)
    .eq('organization_id', organizationId)
    .in('id', ids);
  if (error) throw new Error(error.message);
  for (const row of (data ?? []) as Record<string, string>[]) out.set(row.id, row[column]);
  return out;
}

/** What the identity provider asked for in the last 30 days, newest first (Admins). */
export async function getScimLog(): Promise<ScimLog | null> {
  const me = await currentProfile();
  if (me.role !== 'admin') return null;
  const since = new Date(Date.now() - LOG_DAYS * 86_400_000).toISOString();
  const [{ data, error }, { count: problems, error: countError }] = await Promise.all([
    supabaseAdmin
      .from('scim_events')
      .select('id, at, event, outcome, reason, identity_id, group_id, user_id, detail')
      .eq('organization_id', me.organizationId)
      .gte('at', since)
      .order('at', { ascending: false })
      .limit(LOG_ROWS),
    supabaseAdmin
      .from('scim_events')
      .select('*', { count: 'exact', head: true })
      .eq('organization_id', me.organizationId)
      .gte('at', since)
      .neq('outcome', 'ok'),
  ]);
  if (error) throw new Error(error.message);
  if (countError) throw new Error(countError.message);
  const rows = (data ?? []) as EventRow[];
  const unique = (values: (string | null | undefined)[]) => [
    ...new Set(values.filter((v): v is string => typeof v === 'string' && UUID_RE.test(v))),
  ];

  // Names in the workspace only: a member's name (else their e-mail), a
  // group's, else the SCIM User's userName.
  const userIds = unique(rows.map((r) => r.user_id));
  const [{ data: people, error: peopleError }, groups, identities, teams, roles] =
    await Promise.all([
      userIds.length
        ? supabaseAdmin
            .from('profiles')
            .select('id, full_name')
            .eq('organization_id', me.organizationId)
            .in('id', userIds)
        : Promise.resolve({ data: [], error: null }),
      namesOf(
        'scim_groups',
        'display_name',
        me.organizationId,
        unique(rows.map((r) => r.group_id)),
      ),
      namesOf(
        'scim_identities',
        'user_name',
        me.organizationId,
        unique(rows.map((r) => r.identity_id)),
      ),
      namesOf(
        'teams',
        'name',
        me.organizationId,
        unique(rows.map((r) => r.detail?.team_id as string)),
      ),
      namesOf(
        'custom_roles',
        'name',
        me.organizationId,
        unique(rows.map((r) => r.detail?.custom_role_id as string)),
      ),
    ]);
  if (peopleError) throw new Error(peopleError.message);
  const members = (people ?? []) as { id: string; full_name: string | null }[];
  const emails = await readMemberEmails(members.filter((p) => !p.full_name).map((p) => p.id));
  const personName = new Map(members.map((p) => [p.id, p.full_name || emails.get(p.id) || null]));

  const entries = rows.map((r): ScimLogEntry => {
    const detail = r.detail ?? {};
    const groupEvent = r.event.startsWith('group_');
    const who =
      (groupEvent ? groups.get(r.group_id ?? '') : null) ??
      personName.get(r.user_id ?? '') ??
      identities.get(r.identity_id ?? '') ??
      groups.get(r.group_id ?? '') ??
      null;
    const count = [detail.count, detail.members, detail.removed].find(
      (v): v is number => typeof v === 'number',
    );
    const role = MAPPED_ROLES.find((x) => x === detail.role) ?? null;
    return {
      id: r.id,
      at: r.at,
      event: r.event,
      outcome: r.outcome,
      reason: r.reason,
      who,
      count: count ?? null,
      lastFour: typeof detail.last_four === 'string' ? detail.last_four : null,
      role,
      roleName: roles.get(detail.custom_role_id as string) ?? null,
      teamName: teams.get(detail.team_id as string) ?? null,
      sync:
        r.event === 'sync_finished'
          ? {
              added: Number(detail.added) || 0,
              removed: Number(detail.removed) || 0,
              changed: Number(detail.changed) || 0,
              skipped: Number(detail.skipped) || 0,
            }
          : null,
    };
  });
  return { entries, problems: problems ?? 0 };
}
