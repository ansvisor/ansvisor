import type { NextResponse } from 'next/server';
import type { ScimContext } from '@/lib/scim/auth';
import { logScimEvent } from '@/lib/scim/events';
import { ilikeExact, type ScimGroupFilter } from '@/lib/scim/filter';
import { isScimId, SCIM_SCHEMAS, scimError, scimJson } from '@/lib/scim/http';
import { supabaseAdmin } from '@/lib/supabase/admin';

/**
 * SCIM Groups, #3483 part 7 (00674, 00676). The identity provider pushes
 * groups and their members (the workspace's SCIM Users). A group an Admin
 * mapped to a team and a role gives its people both: after every change to
 * a group's members, scim_apply_access (00676) sets the access of the people
 * it touched. Every read and write is limited to the token's workspace; a
 * member that isn't one of its SCIM Users is refused (and the composite keys
 * of 00674 refuse it too).
 */

const GROUP_COLUMNS = 'id, display_name, external_id, created_at, updated_at';

/** The most members one request may name. */
const MAX_MEMBERS = 10_000;

interface GroupRow {
  id: string;
  display_name: string;
  external_id: string | null;
  created_at: string;
  updated_at: string;
}

type Member = { value: string; display: string };

type Refusal = { status: number; detail: string; scimType?: Parameters<typeof scimError>[2] };

const isRefusal = (value: unknown): value is Refusal =>
  typeof value === 'object' && value !== null && 'detail' in value && 'status' in value;

const refuse = (r: Refusal) => scimError(r.status, r.detail, r.scimType);
const notFound = () => scimError(404, 'No such Group in this workspace.', 'noTarget');
const duplicate = () =>
  scimError(409, 'A Group with this displayName or externalId is already here.', 'uniqueness');
const UNIQUE = '23505';

// ─── Reading what the provider sent ─────────────────────────────────────────

function name(value: unknown): string | Refusal {
  if (typeof value !== 'string' || value.trim() === '' || value.trim().length > 256) {
    return { status: 400, detail: 'displayName is required, up to 256.', scimType: 'invalidValue' };
  }
  return value.trim();
}

function externalId(value: unknown): string | null | Refusal {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > 255) {
    return { status: 400, detail: 'externalId must be a string.', scimType: 'invalidValue' };
  }
  return value;
}

/** SCIM `members` ([{ value }]) as ids. */
function memberIds(value: unknown): string[] | Refusal {
  if (value === undefined || value === null) return [];
  const list = Array.isArray(value) ? value : [value];
  if (list.length > MAX_MEMBERS) {
    return {
      status: 400,
      detail: `At most ${MAX_MEMBERS} members a request.`,
      scimType: 'invalidValue',
    };
  }
  const ids: string[] = [];
  for (const item of list) {
    const id =
      typeof item === 'object' && item !== null ? (item as { value?: unknown }).value : item;
    if (typeof id !== 'string' || !isScimId(id)) {
      return { status: 400, detail: 'A member must be a User’s id.', scimType: 'invalidValue' };
    }
    ids.push(id.toLowerCase());
  }
  return [...new Set(ids)];
}

/** What a PATCH does to a group. */
interface GroupChange {
  displayName?: string;
  externalId?: string | null;
  /** The whole list, when an operation replaced it. */
  replace?: string[];
  add: string[];
  remove: string[];
  removeAll: boolean;
}

const MEMBER_FILTER_RE = /^members\[\s*value\s+eq\s+"([^"]+)"\s*\]$/i;

/** RFC 7644 §3.5.2 for a Group, in the shapes Okta and Microsoft Entra ID send. */
export function parseGroupPatch(body: Record<string, unknown>): GroupChange | Refusal {
  const schemas = body.schemas;
  if (!Array.isArray(schemas) || !schemas.includes(SCIM_SCHEMAS.patch)) {
    return { status: 400, detail: 'A PATCH needs the PatchOp schema.', scimType: 'invalidSyntax' };
  }
  const operations = body.Operations ?? body.operations;
  if (!Array.isArray(operations) || operations.length === 0 || operations.length > 100) {
    return { status: 400, detail: 'Operations must be a list.', scimType: 'invalidSyntax' };
  }
  const change: GroupChange = { add: [], remove: [], removeAll: false };
  for (const raw of operations) {
    if (typeof raw !== 'object' || raw === null) {
      return { status: 400, detail: 'An operation must be an object.', scimType: 'invalidSyntax' };
    }
    const op = String((raw as { op?: unknown }).op ?? '').toLowerCase();
    const path = (raw as { path?: unknown }).path;
    const value = (raw as { value?: unknown }).value;
    if (op !== 'add' && op !== 'replace' && op !== 'remove') {
      return { status: 400, detail: `Unknown operation "${op}".`, scimType: 'invalidSyntax' };
    }
    if (path !== undefined && typeof path !== 'string') {
      return { status: 400, detail: 'path must be a string.', scimType: 'invalidPath' };
    }
    const key = (path ?? '').trim();
    const lower = key.toLowerCase();
    const filtered = MEMBER_FILTER_RE.exec(key);

    if (filtered) {
      if (op !== 'remove') {
        return {
          status: 400,
          detail: 'Only remove takes a member filter.',
          scimType: 'invalidPath',
        };
      }
      if (!isScimId(filtered[1])) {
        return { status: 400, detail: 'A member must be a User’s id.', scimType: 'invalidValue' };
      }
      change.remove.push(filtered[1].toLowerCase());
    } else if (lower === 'members') {
      if (op === 'remove' && (value === undefined || value === null)) {
        change.removeAll = true;
        change.add = [];
        change.replace = undefined;
        continue;
      }
      const ids = memberIds(value);
      if (isRefusal(ids)) return ids;
      if (op === 'add') change.add.push(...ids);
      else if (op === 'remove') change.remove.push(...ids);
      else {
        change.replace = ids;
        change.add = [];
        change.remove = [];
        change.removeAll = false;
      }
    } else if (lower === 'displayname') {
      if (op === 'remove') {
        return { status: 400, detail: 'displayName can’t be removed.', scimType: 'mutability' };
      }
      const n = name(value);
      if (isRefusal(n)) return n;
      change.displayName = n;
    } else if (lower === 'externalid') {
      const id = op === 'remove' ? null : externalId(value);
      if (isRefusal(id)) return id;
      change.externalId = id;
    } else if (lower === '') {
      if (op === 'remove') {
        return { status: 400, detail: 'remove needs a path.', scimType: 'noTarget' };
      }
      if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return { status: 400, detail: 'value must be an object.', scimType: 'invalidValue' };
      }
      const object = value as Record<string, unknown>;
      if ('displayName' in object) {
        const n = name(object.displayName);
        if (isRefusal(n)) return n;
        change.displayName = n;
      }
      if ('externalId' in object) {
        const id = externalId(object.externalId);
        if (isRefusal(id)) return id;
        change.externalId = id;
      }
      if ('members' in object) {
        const ids = memberIds(object.members);
        if (isRefusal(ids)) return ids;
        if (op === 'add') change.add.push(...ids);
        else change.replace = ids;
      }
    }
    // Any other attribute isn't kept here: left alone.
  }
  return change;
}

// ─── The workspace's groups ─────────────────────────────────────────────────

async function readGroup(ctx: ScimContext, id: string): Promise<GroupRow | null> {
  if (!isScimId(id)) return null;
  const { data, error } = await supabaseAdmin
    .from('scim_groups')
    .select(GROUP_COLUMNS)
    .eq('id', id)
    .eq('organization_id', ctx.organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as GroupRow | null) ?? null;
}

async function memberIdsOf(ctx: ScimContext, groupId: string): Promise<string[]> {
  const { data, error } = await supabaseAdmin
    .from('scim_group_members')
    .select('identity_id')
    .eq('group_id', groupId)
    .eq('organization_id', ctx.organizationId);
  if (error) throw new Error(error.message);
  return ((data ?? []) as { identity_id: string }[]).map((r) => r.identity_id);
}

/** The groups' members, with their userNames, in the workspace. */
async function membersOf(ctx: ScimContext, groupIds: string[]): Promise<Map<string, Member[]>> {
  const out = new Map<string, Member[]>(groupIds.map((id) => [id, []]));
  if (groupIds.length === 0) return out;
  const { data, error } = await supabaseAdmin
    .from('scim_group_members')
    .select('group_id, identity_id')
    .eq('organization_id', ctx.organizationId)
    .in('group_id', groupIds);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as { group_id: string; identity_id: string }[];
  const names = await userNames(ctx, [...new Set(rows.map((r) => r.identity_id))]);
  for (const row of rows) {
    out
      .get(row.group_id)
      ?.push({ value: row.identity_id, display: names.get(row.identity_id) ?? '' });
  }
  return out;
}

async function userNames(ctx: ScimContext, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 500) {
    const { data, error } = await supabaseAdmin
      .from('scim_identities')
      .select('id, user_name')
      .eq('organization_id', ctx.organizationId)
      .in('id', ids.slice(i, i + 500));
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as { id: string; user_name: string }[]) {
      out.set(row.id, row.user_name);
    }
  }
  return out;
}

export function toScimGroup(row: GroupRow, members: Member[] | null, base: string) {
  return {
    schemas: [SCIM_SCHEMAS.group],
    id: row.id,
    displayName: row.display_name,
    ...(row.external_id && { externalId: row.external_id }),
    ...(members && {
      members: members.map((m) => ({ ...m, $ref: `${base}/Users/${m.value}` })),
    }),
    meta: {
      resourceType: 'Group',
      created: row.created_at,
      lastModified: row.updated_at,
      location: `${base}/Groups/${row.id}`,
    },
  };
}

/** The ids that aren't the workspace's SCIM Users, of those given. */
async function unknownMembers(ctx: ScimContext, ids: string[]): Promise<string[]> {
  const known = await userNames(ctx, ids);
  return ids.filter((id) => !known.has(id));
}

const notAUser = (id: string): Refusal => ({
  status: 400,
  detail: `Member ${id} isn’t a User in this workspace.`,
  scimType: 'invalidValue',
});

/** Adds and removes members, then gives the people touched their groups' access. */
async function changeMembers(
  ctx: ScimContext,
  groupId: string,
  add: string[],
  remove: string[],
): Promise<void> {
  const removing = remove.filter((id) => !add.includes(id));
  for (let i = 0; i < removing.length; i += 500) {
    const { error } = await supabaseAdmin
      .from('scim_group_members')
      .delete()
      .eq('group_id', groupId)
      .eq('organization_id', ctx.organizationId)
      .in('identity_id', removing.slice(i, i + 500));
    if (error) throw new Error(error.message);
  }
  for (let i = 0; i < add.length; i += 500) {
    const { error } = await supabaseAdmin.from('scim_group_members').upsert(
      add.slice(i, i + 500).map((identity_id) => ({
        group_id: groupId,
        identity_id,
        organization_id: ctx.organizationId,
      })),
      { onConflict: 'group_id,identity_id', ignoreDuplicates: true },
    );
    if (error) throw new Error(error.message);
  }
  if (add.length > 0) {
    await logScimEvent(ctx, 'group_members_added', { groupId, detail: { count: add.length } });
  }
  if (removing.length > 0) {
    await logScimEvent(ctx, 'group_members_removed', {
      groupId,
      detail: { count: removing.length },
    });
  }
  await applyAccess(ctx, [...add, ...removing]);
}

async function applyAccess(ctx: ScimContext, identityIds: string[]) {
  if (identityIds.length === 0) return;
  const { error } = await supabaseAdmin.rpc('scim_apply_access', {
    p_organization_id: ctx.organizationId,
    p_identity_ids: identityIds,
  });
  if (error) throw new Error(error.message);
}

async function answer(ctx: ScimContext, base: string, id: string, withMembers = true) {
  const row = await readGroup(ctx, id);
  if (!row) return notFound();
  const members = withMembers ? ((await membersOf(ctx, [id])).get(id) ?? []) : null;
  return scimJson(toScimGroup(row, members, base));
}

// ─── The endpoints' work ────────────────────────────────────────────────────

export async function listGroups(
  ctx: ScimContext,
  base: string,
  filter: ScimGroupFilter | null,
  startIndex: number,
  count: number,
  withMembers: boolean,
): Promise<NextResponse> {
  let query = supabaseAdmin
    .from('scim_groups')
    .select(GROUP_COLUMNS, { count: 'exact' })
    .eq('organization_id', ctx.organizationId);
  if (filter?.attribute === 'displayName') {
    query = query.ilike('display_name', ilikeExact(filter.value));
  }
  if (filter?.attribute === 'externalId') query = query.eq('external_id', filter.value);
  const from = startIndex - 1;
  const {
    data,
    error,
    count: total,
  } = await query
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .range(from, from + Math.max(count, 1) - 1);
  if (error) throw new Error(error.message);
  const rows = count === 0 ? [] : ((data ?? []) as GroupRow[]);
  const members = withMembers
    ? await membersOf(
        ctx,
        rows.map((r) => r.id),
      )
    : null;
  return scimJson({
    schemas: [SCIM_SCHEMAS.list],
    totalResults: total ?? rows.length,
    startIndex,
    itemsPerPage: rows.length,
    Resources: rows.map((row) => toScimGroup(row, members?.get(row.id) ?? null, base)),
  });
}

export async function getGroup(ctx: ScimContext, base: string, id: string, withMembers: boolean) {
  return answer(ctx, base, id, withMembers);
}

export async function createGroup(ctx: ScimContext, base: string, body: Record<string, unknown>) {
  const displayName = name(body.displayName);
  if (isRefusal(displayName)) return refuse(displayName);
  const extId = externalId(body.externalId);
  if (isRefusal(extId)) return refuse(extId);
  const members = memberIds(body.members);
  if (isRefusal(members)) return refuse(members);
  const unknown = await unknownMembers(ctx, members);
  if (unknown.length > 0) return refuse(notAUser(unknown[0]));

  const { data, error } = await supabaseAdmin
    .from('scim_groups')
    .insert({
      organization_id: ctx.organizationId,
      display_name: displayName,
      external_id: extId,
    })
    .select(GROUP_COLUMNS)
    .single();
  if (error?.code === UNIQUE) return duplicate();
  if (error) throw new Error(error.message);
  const row = data as GroupRow;
  await logScimEvent(ctx, 'group_created', {
    groupId: row.id,
    detail: { members: members.length },
  });
  await changeMembers(ctx, row.id, members, []);
  const res = await answer(ctx, base, row.id);
  return res.status === 200
    ? scimJson(await res.json(), 201, { Location: `${base}/Groups/${row.id}` })
    : res;
}

/** Renames the group, when asked. Null when done, else the answer to send. */
async function rename(
  ctx: ScimContext,
  row: GroupRow,
  displayName: string | undefined,
  extId: string | null | undefined,
): Promise<NextResponse | null> {
  const changes: Record<string, string | null> = {};
  if (displayName !== undefined && displayName !== row.display_name) {
    changes.display_name = displayName;
  }
  if (extId !== undefined && extId !== row.external_id) changes.external_id = extId;
  if (Object.keys(changes).length === 0) return null;
  const { error } = await supabaseAdmin
    .from('scim_groups')
    .update({ ...changes, updated_at: new Date().toISOString() })
    .eq('id', row.id)
    .eq('organization_id', ctx.organizationId);
  if (error?.code === UNIQUE) return duplicate();
  if (error) throw new Error(error.message);
  await logScimEvent(ctx, 'group_updated', {
    groupId: row.id,
    detail: { fields: Object.keys(changes) },
  });
  return null;
}

export async function replaceGroup(
  ctx: ScimContext,
  base: string,
  id: string,
  body: Record<string, unknown>,
) {
  const row = await readGroup(ctx, id);
  if (!row) return notFound();
  const displayName = name(body.displayName);
  if (isRefusal(displayName)) return refuse(displayName);
  const extId = externalId(body.externalId);
  if (isRefusal(extId)) return refuse(extId);
  const members = memberIds(body.members);
  if (isRefusal(members)) return refuse(members);
  const unknown = await unknownMembers(ctx, members);
  if (unknown.length > 0) return refuse(notAUser(unknown[0]));

  const renamed = await rename(ctx, row, displayName, extId);
  if (renamed) return renamed;
  const current = await memberIdsOf(ctx, id);
  await changeMembers(
    ctx,
    id,
    members.filter((m) => !current.includes(m)),
    current.filter((m) => !members.includes(m)),
  );
  return answer(ctx, base, id);
}

export async function patchGroup(
  ctx: ScimContext,
  base: string,
  id: string,
  body: Record<string, unknown>,
) {
  const row = await readGroup(ctx, id);
  if (!row) return notFound();
  const change = parseGroupPatch(body);
  if (isRefusal(change)) return refuse(change);
  const adding = change.replace ?? change.add;
  const unknown = await unknownMembers(ctx, [...new Set(adding)]);
  if (unknown.length > 0) return refuse(notAUser(unknown[0]));

  const renamed = await rename(ctx, row, change.displayName, change.externalId);
  if (renamed) return renamed;

  if (change.replace || change.removeAll || change.add.length > 0 || change.remove.length > 0) {
    const current = await memberIdsOf(ctx, id);
    if (change.replace) {
      await changeMembers(
        ctx,
        id,
        change.replace.filter((m) => !current.includes(m)),
        current.filter((m) => !change.replace!.includes(m)),
      );
    } else {
      const removing = (
        change.removeAll ? current : change.remove.filter((m) => current.includes(m))
      ).filter((m) => !change.add.includes(m));
      const adding = [...new Set(change.add)].filter((m) => !current.includes(m));
      await changeMembers(ctx, id, adding, removing);
    }
  }
  return answer(ctx, base, id);
}

export async function deleteGroup(ctx: ScimContext, id: string) {
  const row = await readGroup(ctx, id);
  if (!row) return notFound();
  const members = await memberIdsOf(ctx, id);
  const { error } = await supabaseAdmin
    .from('scim_groups')
    .delete()
    .eq('id', id)
    .eq('organization_id', ctx.organizationId);
  if (error) throw new Error(error.message);
  await logScimEvent(ctx, 'group_deleted', { groupId: id, detail: { members: members.length } });
  // Their mapping went with the group: their access follows their other groups.
  await applyAccess(ctx, members);
  return scimJson(null, 204);
}
