'use server';

import { revalidatePath } from 'next/cache';
import { hasFeature } from '@/config/plans';
import { recordActivity } from '@/lib/activity-log/record';
import {
  CUSTOMER_ID_RE,
  DirectoryError,
  googleServiceAccountEmail,
  listGoogleGroups,
} from '@/lib/directory/google';
import { GOOGLE_PREFIX, syncGoogleWorkspace } from '@/lib/directory/google-sync';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { readMemberEmails } from '@/lib/member-emails';
import { createGroup, deleteGroup } from '@/lib/scim/groups';
import { getScimEndpoint } from '@/lib/scim/endpoint';
import type { ScimContext } from '@/lib/scim/auth';
import { saveScimGroupMapping, type ScimMappedRole } from '@/lib/actions/scim';
import { assertWritable } from '@/lib/subscription-guard';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * Settings › Team & access › Provisioning: Google Workspace (#3701, 00687).
 * An Admin of a plan with company sign-in connects their workspace's Google
 * directory by its customer ID, after a super admin gave Ansvisor's service
 * account a read-only admin role; picks the groups whose people get Ansvisor
 * and maps each to a team and a role; and sees the hourly sync. A workspace
 * has one source: a SCIM token or Google Workspace. Everything is keyed by
 * the Admin's own workspace from their profile; a Google group id from the
 * page is used only when Google lists it for that workspace's customer ID.
 */

export type GoogleSyncStatus = 'pending' | 'ok' | 'failed' | 'paused';

export interface GoogleWorkspaceSettings {
  /** This install has Ansvisor's service account (GOOGLE_WORKSPACE_SYNC_KEY). */
  configured: boolean;
  /** The service account a super admin gives the role to. Never a key. */
  serviceAccount: string | null;
  /** A SCIM token is in use: Google can't be connected beside it. */
  scimTokenInUse: boolean;
  connection: {
    customerId: string;
    status: GoogleSyncStatus;
    lastError: string | null;
    pendingRemovals: number | null;
    lastSyncAt: string | null;
    lastSuccessAt: string | null;
    connectedAt: string;
    connectedByName: string | null;
    /** People from Google who have access now. */
    people: number;
  } | null;
}

export type GoogleRefusalCode =
  | 'plan'
  | 'no_sso'
  | 'scim_token'
  | 'not_configured'
  | 'invalid'
  | 'not_authorized'
  | 'not_found'
  | 'rate_limited'
  | 'unreachable'
  | 'connected'
  | 'not_connected'
  | 'priority_taken'
  | 'busy'
  | 'failed';

type Refusal = { error: string; code: GoogleRefusalCode };

export type ConnectGoogleResult = { ok: true; groups: number } | Refusal;
export type GoogleOkResult = { ok: true } | Refusal;

export interface GoogleGroupView {
  googleId: string;
  name: string;
  email: string;
  /** Direct members, as Google counts them. */
  members: number;
  /** Picked: the group in Ansvisor and its mapping. */
  picked: {
    groupId: string;
    teamId: string | null;
    role: ScimMappedRole;
    customRoleId: string | null;
    priority: number;
  } | null;
}

export interface PickGoogleGroupInput {
  googleId: string;
  teamId: string | null;
  role: ScimMappedRole;
  customRoleId: string | null;
  priority: number;
}

export type SyncGoogleResult =
  | { ok: true; added: number; removed: number; changed: number }
  | { ok: false; status: 'paused'; removals: number }
  | Refusal;

const refusal = (code: GoogleRefusalCode, error: string): Refusal => ({ error, code });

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
  Object.assign(new Error('Only admins can manage provisioning'), {
    code: 'admin_required',
    digest: 'admin_required',
  });

async function requireAdmin() {
  const me = await currentProfile();
  if (me.role !== 'admin') throw adminRequired();
  return me;
}

async function planAllows(organizationId: string): Promise<boolean> {
  return hasFeature(await getOrgPlan(organizationId), 'sso_saml');
}

/** The workspace's SCIM context (its sign-in domains), or null without company sign-in. */
async function scimContext(organizationId: string): Promise<ScimContext | null> {
  const { data, error } = await supabaseAdmin
    .from('sso_connections')
    .select('id, sso_domains!sso_domains_connection_id_fkey(domain)')
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const domains = ((data as { sso_domains: { domain: string }[] | null }).sso_domains ?? []).map(
    (d) => d.domain.toLowerCase(),
  );
  return { organizationId, tokenId: 'google_workspace', domains };
}

async function scimTokenInUse(organizationId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from('scim_tokens')
    .select('id')
    .eq('organization_id', organizationId)
    .is('revoked_at', null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data);
}

type ConnectionRow = {
  customer_id: string;
  status: GoogleSyncStatus;
  last_error: string | null;
  pending_removals: number | null;
  last_sync_at: string | null;
  last_success_at: string | null;
  connected_by: string | null;
  created_at: string;
};

async function connectionOf(organizationId: string): Promise<ConnectionRow | null> {
  const { data, error } = await supabaseAdmin
    .from('directory_connections')
    .select(
      'customer_id, status, last_error, pending_removals, last_sync_at, last_success_at, connected_by, created_at',
    )
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as ConnectionRow | null) ?? null;
}

const fromDirectoryError = (err: unknown): Refusal | null => {
  if (!(err instanceof DirectoryError)) return null;
  switch (err.code) {
    case 'not_configured':
    case 'not_authorized':
    case 'not_found':
    case 'rate_limited':
    case 'unreachable':
      return refusal(err.code, 'Google didn’t answer as expected');
    default:
      return refusal('failed', 'Google didn’t answer as expected');
  }
};

/** The Google Workspace connection and what it needs, or null for anyone who isn't an Admin. */
export async function getGoogleWorkspaceSettings(): Promise<GoogleWorkspaceSettings | null> {
  const me = await currentProfile();
  if (me.role !== 'admin') return null;
  const [row, tokenInUse] = await Promise.all([
    connectionOf(me.organizationId),
    scimTokenInUse(me.organizationId),
  ]);
  let connection: GoogleWorkspaceSettings['connection'] = null;
  if (row) {
    const [{ count, error: countError }, named] = await Promise.all([
      supabaseAdmin
        .from('scim_identities')
        .select('id', { count: 'exact', head: true })
        .eq('organization_id', me.organizationId)
        .eq('active', true)
        .like('external_id', `${GOOGLE_PREFIX}%`),
      row.connected_by
        ? supabaseAdmin
            .from('profiles')
            .select('full_name')
            .eq('id', row.connected_by)
            .eq('organization_id', me.organizationId)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);
    if (countError) throw new Error(countError.message);
    if (named.error) throw new Error(named.error.message);
    const profile = named.data as { full_name: string | null } | null;
    // Only someone still in the workspace is named.
    const connectedByName = profile
      ? profile.full_name ||
        ((await readMemberEmails([row.connected_by!])).get(row.connected_by!) ?? null)
      : null;
    connection = {
      customerId: row.customer_id,
      status: row.status,
      lastError: row.last_error,
      pendingRemovals: row.pending_removals,
      lastSyncAt: row.last_sync_at,
      lastSuccessAt: row.last_success_at,
      connectedAt: row.created_at,
      connectedByName,
      people: count ?? 0,
    };
  }
  const serviceAccount = googleServiceAccountEmail();
  return {
    configured: serviceAccount !== null,
    serviceAccount,
    scimTokenInUse: tokenInUse,
    connection,
  };
}

/**
 * Connects the workspace's Google directory (Admins of a plan with company
 * sign-in). Google must already let Ansvisor's service account read the
 * customer's groups: that's checked here, before anything is saved.
 */
export async function connectGoogleWorkspace(customerId: string): Promise<ConnectGoogleResult> {
  await assertWritable();
  const me = await requireAdmin();
  const id = typeof customerId === 'string' ? customerId.trim() : '';
  if (!CUSTOMER_ID_RE.test(id)) return refusal('invalid', 'Check the customer ID');
  if (!(await planAllows(me.organizationId))) {
    return refusal('plan', 'Provisioning comes with the Enterprise plan');
  }
  if (!(await scimContext(me.organizationId))) {
    return refusal('no_sso', 'Connect company sign-in first');
  }
  if (await scimTokenInUse(me.organizationId)) {
    return refusal('scim_token', 'Revoke the SCIM token first');
  }
  if (await connectionOf(me.organizationId)) {
    return refusal('connected', 'Google Workspace is already connected');
  }
  if (!googleServiceAccountEmail()) {
    return refusal('not_configured', 'Google Workspace isn’t set up on this install');
  }

  let groups: number;
  try {
    groups = (await listGoogleGroups(id)).length;
  } catch (err) {
    const refused = fromDirectoryError(err);
    if (refused) return refused;
    throw err;
  }

  const { error } = await supabaseAdmin.from('directory_connections').insert({
    organization_id: me.organizationId,
    provider: 'google_workspace',
    customer_id: id,
    connected_by: me.user.id,
  });
  if (error?.code === '23505') {
    return refusal('connected', 'Google Workspace is already connected');
  }
  if (error) throw new Error(error.message);
  await recordActivity({
    organizationId: me.organizationId,
    actorId: me.user.id,
    action: 'team.google_workspace_connected',
    target: { type: 'directory_connection' },
    details: { customerId: id },
  });
  revalidatePath('/dashboard/settings');
  return { ok: true, groups };
}

/**
 * Disconnects Google Workspace (Admins). Nobody is added or removed from
 * then on; the people it brought in keep their access, team and role.
 * Open while read-only: it only stops the sync.
 */
export async function disconnectGoogleWorkspace(): Promise<GoogleOkResult> {
  const me = await requireAdmin();
  const { data, error } = await supabaseAdmin
    .from('directory_connections')
    .delete()
    .eq('organization_id', me.organizationId)
    .select('customer_id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0)
    return refusal('not_connected', 'Google Workspace isn’t connected');
  await recordActivity({
    organizationId: me.organizationId,
    actorId: me.user.id,
    action: 'team.google_workspace_disconnected',
    target: { type: 'directory_connection' },
    details: { customerId: (data[0] as { customer_id: string }).customer_id },
  });
  revalidatePath('/dashboard/settings');
  return { ok: true };
}

type PickedRow = {
  id: string;
  external_id: string;
};

type MappingRow = {
  group_id: string;
  team_id: string | null;
  role: ScimMappedRole;
  custom_role_id: string | null;
  priority: number;
};

/** The workspace's picked Google groups: Ansvisor id by Google id. */
async function pickedGroups(organizationId: string): Promise<Map<string, string>> {
  const { data, error } = await supabaseAdmin
    .from('scim_groups')
    .select('id, external_id')
    .eq('organization_id', organizationId)
    .like('external_id', `${GOOGLE_PREFIX}%`);
  if (error) throw new Error(error.message);
  return new Map(
    ((data ?? []) as PickedRow[]).map((r) => [r.external_id.slice(GOOGLE_PREFIX.length), r.id]),
  );
}

/** Google's groups for the workspace, with the ones picked and their mappings (Admins). */
export async function getGoogleWorkspaceGroups(): Promise<
  { groups: GoogleGroupView[] } | Refusal | null
> {
  const me = await currentProfile();
  if (me.role !== 'admin') return null;
  const row = await connectionOf(me.organizationId);
  if (!row) return refusal('not_connected', 'Google Workspace isn’t connected');
  let google;
  try {
    google = await listGoogleGroups(row.customer_id);
  } catch (err) {
    const refused = fromDirectoryError(err);
    if (refused) return refused;
    throw err;
  }
  const picked = await pickedGroups(me.organizationId);
  const ids = [...picked.values()];
  const mappings = new Map<string, MappingRow>();
  if (ids.length > 0) {
    const { data, error } = await supabaseAdmin
      .from('scim_group_mappings')
      .select('group_id, team_id, role, custom_role_id, priority')
      .eq('organization_id', me.organizationId)
      .in('group_id', ids);
    if (error) throw new Error(error.message);
    for (const m of (data ?? []) as MappingRow[]) mappings.set(m.group_id, m);
  }
  const groups = google.map((g): GoogleGroupView => {
    const groupId = picked.get(g.id);
    const m = groupId ? mappings.get(groupId) : undefined;
    return {
      googleId: g.id,
      name: g.name,
      email: g.email,
      members: g.members,
      picked:
        groupId && m
          ? {
              groupId,
              teamId: m.team_id,
              role: m.role,
              customRoleId: m.custom_role_id,
              priority: m.priority,
            }
          : null,
    };
  });
  groups.sort(
    (a, b) =>
      (a.picked?.priority ?? Infinity) - (b.picked?.priority ?? Infinity) ||
      a.name.localeCompare(b.name),
  );
  return { groups };
}

/**
 * Picks a Google group, or changes its mapping (Admins of a plan with
 * company sign-in): its people get Ansvisor, with this team and role, at
 * the sync that follows.
 */
export async function pickGoogleGroup(input: PickGoogleGroupInput): Promise<GoogleOkResult> {
  await assertWritable();
  const me = await requireAdmin();
  if (!(await planAllows(me.organizationId))) {
    return refusal('plan', 'Provisioning comes with the Enterprise plan');
  }
  const row = await connectionOf(me.organizationId);
  if (!row) return refusal('not_connected', 'Google Workspace isn’t connected');
  if (typeof input?.googleId !== 'string') return refusal('invalid', 'Check the group');

  const picked = await pickedGroups(me.organizationId);
  let groupId = picked.get(input.googleId);
  let created = false;
  if (!groupId) {
    // Only a group Google lists for this workspace's customer ID.
    let google;
    try {
      google = (await listGoogleGroups(row.customer_id)).find((g) => g.id === input.googleId);
    } catch (err) {
      const refused = fromDirectoryError(err);
      if (refused) return refused;
      throw err;
    }
    if (!google) return refusal('not_found', 'Google has no such group');
    const ctx = await scimContext(me.organizationId);
    if (!ctx) return refusal('no_sso', 'Connect company sign-in first');
    const res = await createGroup(ctx, getScimEndpoint(), {
      displayName: google.name,
      externalId: `${GOOGLE_PREFIX}${google.id}`,
    });
    if (res.status !== 201) return refusal('failed', 'Couldn’t pick the group');
    groupId = ((await res.json()) as { id: string }).id;
    created = true;
  }

  const saved = await saveScimGroupMapping({
    groupId,
    teamId: input.teamId,
    role: input.role,
    customRoleId: input.customRoleId,
    priority: input.priority,
  });
  if ('error' in saved) {
    // A group picked just now with no mapping isn't picked.
    if (created) {
      const ctx = await scimContext(me.organizationId);
      if (ctx) await deleteGroup(ctx, groupId);
    }
    const code: GoogleRefusalCode =
      saved.code === 'priority_taken' || saved.code === 'plan' || saved.code === 'not_found'
        ? saved.code
        : 'invalid';
    return refusal(code, saved.error);
  }
  return { ok: true };
}

/**
 * Stops using a picked group (Admins): its people keep access from their
 * other picked groups; who is in none loses it at the next sync.
 */
export async function unpickGoogleGroup(groupId: string): Promise<GoogleOkResult> {
  await assertWritable();
  const me = await requireAdmin();
  const picked = await pickedGroups(me.organizationId);
  const googleId = [...picked.entries()].find(([, id]) => id === groupId)?.[0];
  if (!googleId) return refusal('not_found', 'No such group');
  const { data: named, error: nameError } = await supabaseAdmin
    .from('scim_groups')
    .select('display_name')
    .eq('id', groupId)
    .eq('organization_id', me.organizationId)
    .maybeSingle();
  if (nameError) throw new Error(nameError.message);
  const ctx = await scimContext(me.organizationId);
  if (!ctx) return refusal('no_sso', 'Connect company sign-in first');
  const res = await deleteGroup(ctx, groupId);
  if (res.status !== 204) return refusal('not_found', 'No such group');
  await recordActivity({
    organizationId: me.organizationId,
    actorId: me.user.id,
    action: 'team.scim_group_unmapped',
    target: { type: 'scim_group', id: groupId },
    details: { name: (named as { display_name: string } | null)?.display_name ?? null },
  });
  revalidatePath('/dashboard/settings');
  return { ok: true };
}

/** At most one sync an Admin starts a minute. */
const SYNC_NOW_EVERY_MS = 60_000;

/**
 * Syncs now (Admins). With `confirmRemovals`, the Admin's yes to a sync that
 * waited because it would remove many people. Open while read-only: the sync
 * then only takes access away (lib/directory/google-sync.ts).
 */
export async function syncGoogleWorkspaceNow(
  options: { confirmRemovals?: boolean } = {},
): Promise<SyncGoogleResult> {
  const me = await requireAdmin();
  const row = await connectionOf(me.organizationId);
  if (!row) return refusal('not_connected', 'Google Workspace isn’t connected');
  if (
    !options.confirmRemovals &&
    row.last_sync_at &&
    Date.now() - new Date(row.last_sync_at).getTime() < SYNC_NOW_EVERY_MS
  ) {
    return refusal('busy', 'It just synced. Try again in a minute.');
  }
  const confirm = options.confirmRemovals === true && row.status === 'paused';
  const outcome = await syncGoogleWorkspace(me.organizationId, { confirmRemovals: confirm });
  if (confirm && outcome.status === 'ok') {
    await recordActivity({
      organizationId: me.organizationId,
      actorId: me.user.id,
      action: 'team.google_workspace_removals_confirmed',
      target: { type: 'directory_connection' },
      details: { removed: outcome.removed },
    });
  }
  revalidatePath('/dashboard/settings');
  switch (outcome.status) {
    case 'ok':
      return { ok: true, added: outcome.added, removed: outcome.removed, changed: outcome.changed };
    case 'paused':
      return { ok: false, status: 'paused', removals: outcome.removals };
    case 'busy':
      return refusal('busy', 'A sync is running');
    case 'not_connected':
      return refusal('not_connected', 'Google Workspace isn’t connected');
    default: {
      const code = outcome.error as GoogleRefusalCode;
      return refusal(
        [
          'not_configured',
          'not_authorized',
          'not_found',
          'rate_limited',
          'unreachable',
          'no_sso',
        ].includes(code)
          ? code
          : 'failed',
        'The sync stopped',
      );
    }
  }
}
