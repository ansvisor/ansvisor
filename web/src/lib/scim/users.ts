import type { NextResponse } from 'next/server';
import { planRefusal, scimPlanGives, type ScimContext } from '@/lib/scim/auth';
import { ilikeExact, type ScimUserFilter } from '@/lib/scim/filter';
import { isScimId, SCIM_SCHEMAS, scimError, scimJson } from '@/lib/scim/http';
import { supabaseAdmin } from '@/lib/supabase/admin';

/**
 * SCIM Users, #3483 part 6 (00674, 00675). A SCIM User is an identity in the
 * workspace: its userName, work e-mail, names and whether it is active. It is
 * tied to the person's account when one is known: a member of the workspace
 * with that e-mail when the provider creates it, else the account of their
 * first company sign-in (lib/sso-join.ts).
 *
 *   * Only e-mails on the workspace's company sign-in domains.
 *   * Turning someone off (active false) or deleting them takes everyone in
 *     the workspace who is that person out of it at once, signed out; their
 *     work and history stay. Never the workspace's last Admin.
 *   * Turning them back on lets them in again at their next company sign-in.
 *
 * Every read and write is limited to the token's workspace.
 */

const IDENTITY_COLUMNS =
  'id, user_id, user_name, external_id, email, given_name, family_name, active, created_at, updated_at';

interface IdentityRow {
  id: string;
  user_id: string | null;
  user_name: string;
  external_id: string | null;
  email: string | null;
  given_name: string | null;
  family_name: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

/** What a SCIM User sets. */
export interface ScimUserFields {
  userName: string;
  externalId: string | null;
  email: string | null;
  givenName: string | null;
  familyName: string | null;
  active: boolean;
}

type Refusal = {
  status: number;
  detail: string;
  scimType?: Parameters<typeof scimError>[2];
  /** The sync log's reason, when it is one. */
  reason?: string;
};

const isRefusal = (value: unknown): value is Refusal =>
  typeof value === 'object' && value !== null && 'detail' in value && 'status' in value;

const refuse = (refusal: Refusal) => scimError(refusal.status, refusal.detail, refusal.scimType);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ─── Reading what the provider sent ─────────────────────────────────────────

function text(value: unknown, max: number): string | null | Refusal {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    return { status: 400, detail: 'Expected a string.', scimType: 'invalidValue' };
  }
  const trimmed = value.trim();
  if (trimmed.length > max) {
    return { status: 400, detail: `A value is longer than ${max}.`, scimType: 'invalidValue' };
  }
  return trimmed === '' ? null : trimmed;
}

/** SCIM booleans, also as Microsoft Entra ID sends them: "True" and "False". */
function bool(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string' && /^(true|false)$/i.test(value)) {
    return value.toLowerCase() === 'true';
  }
  return null;
}

/** The work e-mail from SCIM `emails`: the primary one, else the work one, else the first. */
function emailFrom(value: unknown): string | null | Refusal {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value)) {
    return { status: 400, detail: 'emails must be a list.', scimType: 'invalidValue' };
  }
  const entries = value.filter(
    (e): e is { value: unknown; primary?: unknown; type?: unknown } =>
      typeof e === 'object' && e !== null && 'value' in e,
  );
  const chosen =
    entries.find((e) => bool(e.primary) === true) ??
    entries.find((e) => typeof e.type === 'string' && e.type.toLowerCase() === 'work') ??
    entries[0];
  if (!chosen) return null;
  return normaliseEmail(chosen.value);
}

function normaliseEmail(value: unknown): string | null | Refusal {
  const email = text(value, 320);
  if (isRefusal(email) || email === null) return email;
  if (!EMAIL_RE.test(email)) {
    return { status: 400, detail: 'The e-mail address is not valid.', scimType: 'invalidValue' };
  }
  return email.toLowerCase();
}

/** A User resource as POST and PUT send it. */
export function parseUserResource(body: Record<string, unknown>): ScimUserFields | Refusal {
  const userName = text(body.userName, 320);
  if (isRefusal(userName)) return userName;
  if (!userName) {
    return { status: 400, detail: 'userName is required.', scimType: 'invalidValue' };
  }
  const externalId = text(body.externalId, 255);
  if (isRefusal(externalId)) return externalId;
  const name = (typeof body.name === 'object' && body.name !== null ? body.name : {}) as Record<
    string,
    unknown
  >;
  const givenName = text(name.givenName, 256);
  if (isRefusal(givenName)) return givenName;
  const familyName = text(name.familyName, 256);
  if (isRefusal(familyName)) return familyName;
  const email = emailFrom(body.emails);
  if (isRefusal(email)) return email;
  const active = body.active === undefined ? true : bool(body.active);
  if (active === null) {
    return { status: 400, detail: 'active must be true or false.', scimType: 'invalidValue' };
  }
  return { userName, externalId, email, givenName, familyName, active };
}

/** RFC 7644 §3.5.2: a PATCH's Operations applied to the User as it is. */
export function applyUserPatch(
  current: ScimUserFields,
  body: Record<string, unknown>,
): ScimUserFields | Refusal {
  const schemas = body.schemas;
  if (!Array.isArray(schemas) || !schemas.includes(SCIM_SCHEMAS.patch)) {
    return { status: 400, detail: 'A PATCH needs the PatchOp schema.', scimType: 'invalidSyntax' };
  }
  const operations = body.Operations ?? body.operations;
  if (!Array.isArray(operations) || operations.length === 0 || operations.length > 100) {
    return { status: 400, detail: 'Operations must be a list.', scimType: 'invalidSyntax' };
  }
  const next = { ...current };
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
    const result = path
      ? setPath(next, path, op === 'remove' ? undefined : value)
      : op === 'remove'
        ? { status: 400, detail: 'remove needs a path.', scimType: 'noTarget' as const }
        : setObject(next, value);
    if (isRefusal(result)) return result;
  }
  return next;
}

function setObject(next: ScimUserFields, value: unknown): Refusal | void {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { status: 400, detail: 'value must be an object.', scimType: 'invalidValue' };
  }
  for (const [key, item] of Object.entries(value)) {
    if (key === 'name' && typeof item === 'object' && item !== null) {
      for (const [part, partValue] of Object.entries(item)) {
        const result = setPath(next, `name.${part}`, partValue);
        if (isRefusal(result)) return result;
      }
      continue;
    }
    const result = setPath(next, key, item);
    if (isRefusal(result)) return result;
  }
}

/** One attribute; `undefined` removes it. Attributes Ansvisor doesn't keep are left alone. */
function setPath(next: ScimUserFields, path: string, value: unknown): Refusal | void {
  const key = path.trim().toLowerCase();
  if (key === 'active') {
    const active = bool(value);
    if (active === null) {
      return { status: 400, detail: 'active must be true or false.', scimType: 'invalidValue' };
    }
    next.active = active;
  } else if (key === 'username') {
    const userName = text(value, 320);
    if (isRefusal(userName)) return userName;
    if (!userName) {
      return { status: 400, detail: 'userName can’t be removed.', scimType: 'mutability' };
    }
    next.userName = userName;
  } else if (key === 'externalid') {
    const externalId = text(value, 255);
    if (isRefusal(externalId)) return externalId;
    next.externalId = externalId;
  } else if (key === 'name.givenname' || key === 'name.familyname') {
    const part = text(value, 256);
    if (isRefusal(part)) return part;
    if (key === 'name.givenname') next.givenName = part;
    else next.familyName = part;
  } else if (key === 'emails') {
    const email = emailFrom(value);
    if (isRefusal(email)) return email;
    next.email = email;
  } else if (/^emails\[.*\]\.value$/.test(key)) {
    const email = normaliseEmail(value);
    if (isRefusal(email)) return email;
    next.email = email;
  }
}

// ─── The workspace's identities ─────────────────────────────────────────────

function fieldsOf(row: IdentityRow): ScimUserFields {
  return {
    userName: row.user_name,
    externalId: row.external_id,
    email: row.email,
    givenName: row.given_name,
    familyName: row.family_name,
    active: row.active,
  };
}

export function toScimUser(row: IdentityRow, base: string) {
  const formatted = [row.given_name, row.family_name].filter(Boolean).join(' ');
  return {
    schemas: [SCIM_SCHEMAS.user],
    id: row.id,
    ...(row.external_id && { externalId: row.external_id }),
    userName: row.user_name,
    ...(formatted && {
      name: {
        ...(row.given_name && { givenName: row.given_name }),
        ...(row.family_name && { familyName: row.family_name }),
        formatted,
      },
      displayName: formatted,
    }),
    ...(row.email && { emails: [{ value: row.email, type: 'work', primary: true }] }),
    active: row.active,
    meta: {
      resourceType: 'User',
      created: row.created_at,
      lastModified: row.updated_at,
      location: `${base}/Users/${row.id}`,
    },
  };
}

async function readIdentity(ctx: ScimContext, id: string): Promise<IdentityRow | null> {
  if (!isScimId(id)) return null;
  const { data, error } = await supabaseAdmin
    .from('scim_identities')
    .select(IDENTITY_COLUMNS)
    .eq('id', id)
    .eq('organization_id', ctx.organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as IdentityRow | null) ?? null;
}

const notFound = () => scimError(404, 'No such User in this workspace.', 'noTarget');

const UNIQUE = '23505';
const duplicate = () =>
  scimError(
    409,
    'A User with this userName, e-mail or externalId is already in this workspace.',
    'uniqueness',
  );

/** A line in the sync log (Admins, part 7). Never an e-mail address. */
async function logEvent(
  ctx: ScimContext,
  event: string,
  extra: {
    outcome?: 'ok' | 'skipped' | 'failed';
    reason?: string;
    identityId?: string | null;
    userId?: string | null;
    detail?: Record<string, unknown>;
  } = {},
) {
  const { error } = await supabaseAdmin.from('scim_events').insert({
    organization_id: ctx.organizationId,
    event,
    outcome: extra.outcome ?? 'ok',
    reason: extra.reason ?? null,
    identity_id: extra.identityId ?? null,
    user_id: extra.userId ?? null,
    detail: extra.detail ?? {},
  });
  if (error) console.error('[scim] could not log', event, error.message);
}

/** The work e-mail a User has, and whether it may come in. */
function checkEmail(ctx: ScimContext, fields: ScimUserFields): string | Refusal {
  const email =
    fields.email ?? (EMAIL_RE.test(fields.userName) ? fields.userName.toLowerCase() : null);
  if (!email) {
    return {
      status: 400,
      detail: 'A User needs a work e-mail: in emails, or as the userName.',
      scimType: 'invalidValue',
    };
  }
  const domain = email.slice(email.lastIndexOf('@') + 1);
  if (!ctx.domains.includes(domain)) {
    return {
      status: 400,
      detail: `${domain} is not one of this workspace’s company sign-in domains in Ansvisor.`,
      scimType: 'invalidValue',
      reason: 'other_domain',
    };
  }
  return email;
}

// ─── The endpoints' work ────────────────────────────────────────────────────

export async function listUsers(
  ctx: ScimContext,
  base: string,
  filter: ScimUserFilter | null,
  startIndex: number,
  count: number,
): Promise<NextResponse> {
  let query = supabaseAdmin
    .from('scim_identities')
    .select(IDENTITY_COLUMNS, { count: 'exact' })
    .eq('organization_id', ctx.organizationId);
  if (filter?.attribute === 'userName') query = query.ilike('user_name', ilikeExact(filter.value));
  if (filter?.attribute === 'externalId') query = query.eq('external_id', filter.value);
  if (filter?.attribute === 'email') query = query.eq('email', filter.value);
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
  const rows = count === 0 ? [] : ((data ?? []) as IdentityRow[]);
  return scimJson({
    schemas: [SCIM_SCHEMAS.list],
    totalResults: total ?? rows.length,
    startIndex,
    itemsPerPage: rows.length,
    Resources: rows.map((row) => toScimUser(row, base)),
  });
}

export async function getUser(ctx: ScimContext, base: string, id: string) {
  const row = await readIdentity(ctx, id);
  return row ? scimJson(toScimUser(row, base)) : notFound();
}

export async function createUser(
  ctx: ScimContext,
  base: string,
  body: Record<string, unknown>,
): Promise<NextResponse> {
  const fields = parseUserResource(body);
  if (isRefusal(fields)) return refuse(fields);
  const email = checkEmail(ctx, fields);
  if (isRefusal(email)) {
    if (email.reason) {
      await logEvent(ctx, 'user_skipped', { outcome: 'skipped', reason: email.reason });
    }
    return refuse(email);
  }

  // A member of the workspace with this e-mail is this person; an account
  // already tied to an identity stays with it.
  const { data: memberId, error: memberError } = await supabaseAdmin.rpc('scim_member_for_email', {
    p_organization_id: ctx.organizationId,
    p_email: email,
  });
  if (memberError) throw new Error(memberError.message);
  let userId = (memberId as string | null) ?? null;
  if (userId) {
    const { data: taken, error: takenError } = await supabaseAdmin
      .from('scim_identities')
      .select('id')
      .eq('user_id', userId)
      .eq('organization_id', ctx.organizationId)
      .maybeSingle();
    if (takenError) throw new Error(takenError.message);
    if (taken) userId = null;
  }

  const { data, error } = await supabaseAdmin
    .from('scim_identities')
    .insert({
      organization_id: ctx.organizationId,
      user_id: userId,
      user_name: fields.userName,
      external_id: fields.externalId,
      email,
      given_name: fields.givenName,
      family_name: fields.familyName,
      active: true,
    })
    .select(IDENTITY_COLUMNS)
    .single();
  if (error?.code === UNIQUE) return duplicate();
  if (error) throw new Error(error.message);
  let row = data as IdentityRow;
  await logEvent(ctx, 'user_created', {
    identityId: row.id,
    userId,
    detail: { linked: userId !== null },
  });

  // Created turned off: as if turned off right after.
  if (!fields.active) {
    const off = await deactivate(ctx, row.id);
    if (off) return off;
    row = (await readIdentity(ctx, row.id)) ?? row;
  }
  return scimJson(toScimUser(row, base), 201, { Location: `${base}/Users/${row.id}` });
}

/** PUT (the whole User) and PATCH (some of it) end here. */
async function saveUser(
  ctx: ScimContext,
  base: string,
  row: IdentityRow,
  next: ScimUserFields,
): Promise<NextResponse> {
  const email = checkEmail(ctx, next);
  if (isRefusal(email)) return refuse(email);
  if (!row.active && next.active && !(await scimPlanGives(ctx.organizationId))) {
    return planRefusal();
  }

  // Turned off first: when that's refused, nothing else changes.
  if (row.active && !next.active) {
    const off = await deactivate(ctx, row.id);
    if (off) return off;
  }

  const changes: Record<string, string | boolean | null> = {};
  if (next.userName !== row.user_name) changes.user_name = next.userName;
  if (next.externalId !== row.external_id) changes.external_id = next.externalId;
  if (email !== row.email) changes.email = email;
  if (next.givenName !== row.given_name) changes.given_name = next.givenName;
  if (next.familyName !== row.family_name) changes.family_name = next.familyName;
  const fieldsChanged = Object.keys(changes);
  const reactivated = !row.active && next.active;
  if (reactivated) changes.active = true;

  if (Object.keys(changes).length > 0) {
    const { error } = await supabaseAdmin
      .from('scim_identities')
      .update({ ...changes, updated_at: new Date().toISOString() })
      .eq('id', row.id)
      .eq('organization_id', ctx.organizationId);
    if (error?.code === UNIQUE) return duplicate();
    if (error) throw new Error(error.message);
  }
  if (fieldsChanged.length > 0) {
    await logEvent(ctx, 'user_updated', {
      identityId: row.id,
      userId: row.user_id,
      detail: { fields: fieldsChanged },
    });
  }
  if (reactivated) {
    await logEvent(ctx, 'user_reactivated', { identityId: row.id, userId: row.user_id });
  }

  const saved = await readIdentity(ctx, row.id);
  return saved ? scimJson(toScimUser(saved, base)) : notFound();
}

export async function replaceUser(
  ctx: ScimContext,
  base: string,
  id: string,
  body: Record<string, unknown>,
) {
  const row = await readIdentity(ctx, id);
  if (!row) return notFound();
  const next = parseUserResource(body);
  if (isRefusal(next)) return refuse(next);
  return saveUser(ctx, base, row, next);
}

export async function patchUser(
  ctx: ScimContext,
  base: string,
  id: string,
  body: Record<string, unknown>,
) {
  const row = await readIdentity(ctx, id);
  if (!row) return notFound();
  const next = applyUserPatch(fieldsOf(row), body);
  if (isRefusal(next)) return refuse(next);
  return saveUser(ctx, base, row, next);
}

export async function deleteUser(ctx: ScimContext, id: string) {
  if (!isScimId(id)) return notFound();
  const off = await deactivate(ctx, id, true);
  return off ?? scimJson(null, 204);
}

/**
 * Takes the person out (00675's scim_deactivate_identity); with `remove`,
 * the identity goes too. Null when done, else the answer to send.
 */
async function deactivate(
  ctx: ScimContext,
  identityId: string,
  remove = false,
): Promise<NextResponse | null> {
  const { data, error } = await supabaseAdmin.rpc('scim_deactivate_identity', {
    p_organization_id: ctx.organizationId,
    p_identity_id: identityId,
    p_delete: remove,
  });
  if (error) throw new Error(error.message);
  const result = (data ?? {}) as { found?: boolean; refused?: string; signed_out?: boolean };
  if (!result.found) return notFound();
  if (result.refused === 'last_admin') {
    return scimError(
      400,
      'This person is the workspace’s last Admin in Ansvisor. Make someone else an Admin first.',
      'mutability',
    );
  }
  if (result.signed_out === false) {
    console.error('[scim] removed from the workspace but sessions not ended', identityId);
  }
  return null;
}
