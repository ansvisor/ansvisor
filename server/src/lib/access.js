/**
 * Resource ownership guards for authenticated `/api` routes.
 *
 * All DB access in this server goes through `supabaseAdmin`, which bypasses
 * Row Level Security. That means a route that takes a `:brandId` / `:id` /
 * `:jobId` and queries by it directly will happily return (or mutate) another
 * organization's data unless it first checks that the resource belongs to the
 * caller's org. These helpers centralize that check.
 *
 * Each helper throws an Error tagged with `.status` (404 / 403) so route
 * handlers can do `const status = error.status || 500` in their catch block —
 * the same pattern already used in routes/prompts.js.
 *
 * Every brand belongs to an organization (`brands.organization_id` is not
 * null), self-hosted installs included, so a caller without one (no profile,
 * or one that left its organization) reaches no brand: 403 `not_in_workspace`.
 *
 * Brand access (BRAND-ACCESS spec §5.2, 00388): within the organization, a
 * person reaches every brand with All brands, and with Selected brands only
 * those granted to them (member_brands), as the database's can_access_brand
 * has it: an Admin always has All brands, and the demo brand is everyone's.
 * A person's team (00670, 00672) adds its brands: every brand when the team
 * has All brands, else the team's (teamReach).
 * The caller's organization, role and scope are read once per request
 * (lib/request-scope.js). Everyone starts with All brands, so until someone
 * is narrowed every answer is the organization check's.
 */
import supabaseAdmin from '../config/supabase.js';
import { logger } from './logger.js';
import { oncePerRequest } from './request-scope.js';
import { selectInChunks } from './chunked-in.js';
import { readAllRpcRows } from './rpc-pages.js';

function accessError(message, status, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

/**
 * A resource of another organization: said in plain words, as a toast or an
 * MCP client shows it. 403, never 401, which means a bad or expired session.
 */
export const NOT_IN_WORKSPACE = "This brand isn't in your workspace";
const notInWorkspace = () => accessError(NOT_IN_WORKSPACE, 403, 'not_in_workspace');

/** A brand of the organization the person has no access to (Selected brands). */
export const NO_BRAND_ACCESS = "You don't have access to this brand";
const noBrandAccess = () => accessError(NO_BRAND_ACCESS, 403, 'no_brand_access');

/**
 * The caller's brand access: their organization and role, whether they have
 * All brands, and with Selected brands the brands granted. Read once per
 * request.
 * @param {string} userId
 * @returns {Promise<{ orgId: string|null, role: string|null, all: boolean, brandIds: Set<string> }>}
 */
export function brandAccessOf(userId) {
  return oncePerRequest(`brand-access:${userId}`, async () => {
    const profile = await readProfile(userId);
    const orgId = profile?.organization_id || null;
    const role = profile?.role ?? null;
    // An Admin always has All brands (D3); All brands is everyone's default.
    if (role === 'admin' || profile?.brand_scope !== 'selected') {
      return { orgId, role, all: true, brandIds: new Set() };
    }
    // Grants are kept within the person's organization; without one, none count.
    if (!orgId) return { orgId, role, all: false, brandIds: new Set() };
    const [{ data: grants, error: grantError }, teams] = await Promise.all([
      supabaseAdmin
        .from('member_brands')
        .select('brand_id')
        .eq('user_id', userId)
        .eq('organization_id', orgId),
      teamReach(orgId, userId),
    ]);
    if (grantError) throw new Error(grantError.message);
    const team = teams.get(userId);
    // A team with All brands gives every brand (00672).
    if (team?.all) return { orgId, role, all: true, brandIds: new Set() };
    return {
      orgId,
      role,
      all: false,
      brandIds: new Set([...(grants ?? []).map((g) => g.brand_id), ...(team?.brandIds ?? [])]),
    };
  });
}

/**
 * What each person's team gives them in the organization (00670, 00672, as
 * can_access_brand reads it): every brand when the team has All brands, else
 * the team's brands. People without a team aren't in the map; with `userId`,
 * that person's only. A read that fails throws.
 * @param {string} orgId
 * @param {string} [userId]
 * @returns {Promise<Map<string, { all: boolean, brandIds: Set<string> }>>}
 */
export async function teamReach(orgId, userId) {
  const members = await readAllRpcRows('team_members', (from, to) => {
    const query = supabaseAdmin
      .from('team_members')
      .select('user_id, team_id')
      .eq('organization_id', orgId);
    return (userId ? query.eq('user_id', userId) : query).order('user_id').range(from, to);
  });
  if (members.error) throw new Error(members.error.message);
  // No one in a team (most workspaces): nothing more to read.
  if (!members.data?.length) return new Map();
  const teamIds = [...new Set(members.data.map((row) => row.team_id))];
  const [teams, teamBrands] = await Promise.all([
    supabaseAdmin
      .from('teams')
      .select('id, brand_scope')
      .eq('organization_id', orgId)
      .in('id', teamIds),
    readAllRpcRows('team_brands', (from, to) =>
      supabaseAdmin
        .from('team_brands')
        .select('team_id, brand_id')
        .eq('organization_id', orgId)
        .in('team_id', teamIds)
        .order('team_id')
        .order('brand_id')
        .range(from, to),
    ),
  ]);
  for (const read of [teams, teamBrands]) {
    if (read.error) throw new Error(read.error.message);
  }
  const byTeam = new Map(
    (teams.data ?? []).map((team) => [
      team.id,
      { all: team.brand_scope === 'all', brandIds: new Set() },
    ]),
  );
  for (const row of teamBrands.data ?? []) byTeam.get(row.team_id)?.brandIds.add(row.brand_id);
  const reach = new Map();
  for (const row of members.data ?? []) {
    const team = byTeam.get(row.team_id);
    if (team) reach.set(row.user_id, team);
  }
  return reach;
}

/**
 * Postgres' code for a column that doesn't exist, and PostgREST's for one
 * missing from its schema cache: here, a server deployed before 00388.
 */
const MISSING_COLUMN_CODES = new Set(['42703', 'PGRST204']);
/** Postgres' code for text its column can't take: an id that isn't a uuid. */
const INVALID_TEXT = '22P02';
let warnedNoBrandScope = false;

/**
 * The caller's profile: organization, role and brand scope. Before 00388 is
 * applied there is no `brand_scope`, and everyone has All brands, as 00388
 * starts them: the profile is read without it, and that is said once.
 */
async function readProfile(userId) {
  return readWithBrandScope((scope) =>
    supabaseAdmin
      .from('profiles')
      .select(`organization_id, role${scope}`)
      .eq('id', userId)
      .maybeSingle(),
  );
}

/**
 * Profiles read with `brand_scope`, or without it before 00388, as All
 * brands (said once). `read(scope)` asks for the columns with `scope`
 * appended (", brand_scope" or nothing).
 */
async function readWithBrandScope(read) {
  const { data, error } = await read(', brand_scope');
  if (!error) return data;
  if (!MISSING_COLUMN_CODES.has(error.code)) throw new Error(error.message);
  if (!warnedNoBrandScope) {
    warnedNoBrandScope = true;
    logger.warn(
      { code: error.code, migration: '00388' },
      '[access] profiles.brand_scope is missing: everyone counts as All brands until 00388 is applied',
    );
  }
  const fallback = await read('');
  if (fallback.error) throw new Error(fallback.error.message);
  const all = (row) => ({ ...row, brand_scope: 'all' });
  if (Array.isArray(fallback.data)) return fallback.data.map(all);
  return fallback.data ? all(fallback.data) : null;
}

/**
 * Every person of the organization with the brands of `brandIds` they may
 * reach (an empty set for none), by brandAccessOf's rule for one person: an
 * Admin, All brands, the demo brand, or a grant. Read from the tables as the
 * service role, so the server picks e-mail and job recipients itself
 * (can_access_brand answers for another person only with a service-role
 * JWT, spec §10). Another organization's brands count for no one; without
 * an organization, no one is read.
 * @param {string|null} orgId
 * @param {string[]} brandIds
 * @returns {Promise<Map<string, Set<string>>>} person id → the brands they may reach
 */
async function memberReach(orgId, brandIds) {
  const reach = new Map();
  if (!orgId || brandIds.length === 0) return reach;
  const [brandsRead, members, teams] = await Promise.all([
    supabaseAdmin
      .from('brands')
      .select('id, organization_id, is_demo')
      .eq('organization_id', orgId)
      .in('id', [...new Set(brandIds)]),
    // Page by page: past PostgREST's 1000 rows the rest would be dropped,
    // and a narrowed person among them would not be named an outsider.
    readWithBrandScope(async (scope) =>
      readAllRpcRows('profiles', (from, to) =>
        supabaseAdmin
          .from('profiles')
          .select(`id, role${scope}`)
          .eq('organization_id', orgId)
          .order('id')
          .range(from, to),
      ),
    ),
    teamReach(orgId),
  ]);
  if (brandsRead.error) throw new Error(brandsRead.error.message);
  const brands = brandsRead.data ?? [];
  const none = brands.length === 0;

  // Grants matter only to the people with Selected brands, who alone have
  // them: read page by page, an organization's grants can pass 1000.
  const granted = new Map();
  const narrowed = (members ?? []).some((m) => m.role !== 'admin' && m.brand_scope === 'selected');
  if (!none && narrowed) {
    const { data: grants, error } = await readAllRpcRows('member_brands', (from, to) =>
      supabaseAdmin
        .from('member_brands')
        .select('user_id, brand_id')
        .eq('organization_id', orgId)
        .in(
          'brand_id',
          brands.map((b) => b.id),
        )
        .order('user_id')
        .order('brand_id')
        .range(from, to),
    );
    if (error) throw new Error(error.message);
    for (const grant of grants ?? []) {
      granted.set(grant.user_id, (granted.get(grant.user_id) ?? new Set()).add(grant.brand_id));
    }
  }

  for (const member of members ?? []) {
    const team = teams.get(member.id);
    const access = {
      orgId,
      all: member.role === 'admin' || member.brand_scope !== 'selected' || team?.all === true,
      brandIds: new Set([...(granted.get(member.id) ?? []), ...(team?.brandIds ?? [])]),
    };
    reach.set(member.id, new Set(brands.filter((b) => !refusalFor(access, b)).map((b) => b.id)));
  }
  return reach;
}

/**
 * The organization's people who may reach the brands of `brandIds`, each
 * with those they may (memberReach); people with none left out.
 * @param {string|null} orgId
 * @param {string[]} brandIds
 * @returns {Promise<Map<string, Set<string>>>} person id → the brands they may reach
 */
export async function brandReaders(orgId, brandIds) {
  const reach = await memberReach(orgId, brandIds);
  return new Map([...reach].filter(([, brands]) => brands.size > 0));
}

/**
 * The organization's people who may not reach the brand (memberReach): with
 * everyone on All brands, none.
 * @param {string|null} orgId
 * @param {string} brandId
 * @returns {Promise<string[]>} their ids
 */
export async function brandOutsiders(orgId, brandId) {
  const reach = await memberReach(orgId, [brandId]);
  return [...reach].filter(([, brands]) => !brands.has(brandId)).map(([id]) => id);
}

/**
 * Whether the access reaches a brand row (`id`, `organization_id`,
 * `is_demo`): 'organization' when it's another organization's, 'brand' when
 * it's the organization's but not granted, null when it does.
 */
function refusalFor(access, brand) {
  if (!access.orgId || access.orgId !== brand.organization_id) return 'organization';
  if (access.all || brand.is_demo || access.brandIds.has(brand.id)) return null;
  return 'brand';
}

const refusalError = (refusal) => (refusal === 'organization' ? notInWorkspace() : noBrandAccess());

/**
 * Of `brandIds`, the ones the caller may read (their organization's, and
 * with Selected brands the granted ones, or the demo brand), as a Set:
 * for reads of many rows at once that leave out, rather than refuse, a row
 * of a brand they can't see.
 */
export async function readableBrandIds(userId, brandIds) {
  const ids = [...new Set(brandIds.filter(Boolean))];
  if (!ids.length) return new Set();
  const access = await brandAccessOf(userId);
  const { data, error } = await supabaseAdmin
    .from('brands')
    .select('id, organization_id, is_demo')
    .in('id', ids);
  if (error) throw new Error(error.message);
  return new Set((data ?? []).filter((brand) => !refusalFor(access, brand)).map((b) => b.id));
}

/** Several brands' refusal: another organization's first, then one not granted. */
const firstRefusal = (refusals) =>
  refusals.find((r) => r === 'organization') ?? refusals.find((r) => r === 'brand') ?? null;

/**
 * The roles that may add prompts and topics, change settings and delete for
 * good — the admin-or-manager rule the database keeps on those tables.
 */
export const MANAGER_ROLES = Object.freeze(['admin', 'manager']);

/**
 * Assert that the caller's role is one of `roles`. The writes here bypass Row
 * Level Security, so a route the database keeps to some roles checks them
 * itself; run it after the resource's own access check, so another
 * organization's resource still reads as not found or not in the workspace.
 *
 * With `permission`, a caller who holds a custom role (00670, #3649) also
 * needs that permission in it, as the database's has_permission() says: a
 * custom role only narrows its base, so the role rule above still comes
 * first. Without a custom role nothing more is asked.
 * @param {string} userId
 * @param {readonly string[]} roles
 * @param {string} message what the caller reads when refused (403 `forbidden`)
 * @param {string} [permission] the custom role's permission this needs
 * @returns {Promise<string>} the caller's role
 */
export async function assertRole(userId, roles, message, permission) {
  const { data: profile, error } = await supabaseAdmin
    .from('profiles')
    .select('role, custom_role_id')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!roles.includes(profile?.role)) throw accessError(message, 403, 'forbidden');
  if (permission && profile.custom_role_id && !(await hasPermission(userId, permission))) {
    throw accessError(message, 403, 'forbidden');
  }
  return profile.role;
}

/**
 * Whether the person may do what `permission` names, by the database's rule
 * (has_permission, 00670): an Admin always, a custom role's own permissions,
 * else the built-in role's. Asked with the service role, which may ask about
 * anyone; the id is the signed-in caller's, never one from the request.
 * @param {string} userId
 * @param {string} permission
 * @returns {Promise<boolean>}
 */
export async function hasPermission(userId, permission) {
  const { data, error } = await supabaseAdmin.rpc('has_permission', {
    p_permission: permission,
    p_user_id: userId,
  });
  if (error) throw new Error(error.message);
  return data === true;
}

/**
 * assertRole for a route whose own catch answers every error 500: the
 * refusal is answered here, 403 `forbidden` with its words as both `error`
 * and `message` (the routes' bodies read one or the other). Run it after the
 * resource's own access check. Answers whether the caller may go on.
 * @param {import('express').Response} res
 * @param {string} userId
 * @param {readonly string[]} roles
 * @param {string} message
 * @param {string} [permission] as assertRole's
 * @returns {Promise<boolean>}
 */
export async function allowRole(res, userId, roles, message, permission) {
  try {
    await assertRole(userId, roles, message, permission);
    return true;
  } catch (err) {
    if (err.status !== 403) throw err;
    res.status(403).json({ success: false, error: message, message, code: 'forbidden' });
    return false;
  }
}

/**
 * Assert that the caller may reach `brandId`: their organization's, and with
 * Selected brands granted to them. 404 for a brand that is gone, 403
 * `not_in_workspace` for another organization's, 403 `no_brand_access` for
 * one of theirs they weren't given.
 * @param {string} brandId
 * @param {string} userId
 * @param {{ columns?: string }} [options] more of the brand's columns to return
 * @returns {Promise<{ brand: object, orgId: string, role: string|null }>}
 */
export async function assertBrandAccess(brandId, userId, { columns } = {}) {
  const { data: brand, error } = await supabaseAdmin
    .from('brands')
    .select(columns ? `id, organization_id, is_demo, ${columns}` : 'id, organization_id, is_demo')
    .eq('id', brandId)
    .maybeSingle();
  // A failed read is a failure (500), not a brand that is gone; an id that
  // can't be one (Postgres' invalid text) names no brand.
  if (error && error.code !== INVALID_TEXT) throw new Error(error.message);

  if (!brand) {
    throw accessError('Brand not found', 404);
  }

  const access = await brandAccessOf(userId);
  const refusal = refusalFor(access, brand);
  if (refusal) throw refusalError(refusal);

  return { brand, orgId: access.orgId, role: access.role };
}

/**
 * Assert that the caller has All brands: for what lists the whole
 * organization's at once (a connected account's properties) and so would
 * show a Selected-brands person the brands they weren't given.
 * @returns {Promise<{ orgId: string|null, role: string|null }>}
 */
export async function assertAllBrands(userId) {
  const access = await brandAccessOf(userId);
  if (!access.all) throw noBrandAccess();
  return { orgId: access.orgId, role: access.role };
}

/**
 * Assert that the caller may reach every brand of `brandIds`: for what
 * several brands share (a Google sign-in they all use, whose properties are
 * every one of theirs), which would show a Selected-brands person the brands
 * they weren't given. A brand that is gone counts for no one.
 * @param {string[]} brandIds
 * @param {string} userId
 * @returns {Promise<{ orgId: string|null, role: string|null }>}
 */
export async function assertEveryBrand(brandIds, userId) {
  const access = await brandAccessOf(userId);
  const { data: brands, error } = await selectInChunks(brandIds, (ids) =>
    supabaseAdmin.from('brands').select('id, organization_id, is_demo').in('id', ids),
  );
  if (error) throw new Error(error.message);
  const refusal = firstRefusal((brands ?? []).map((brand) => refusalFor(access, brand)));
  if (refusal) throw refusalError(refusal);
  return { orgId: access.orgId, role: access.role };
}

/**
 * Assert that every content opportunity in `ids` belongs to the caller's org.
 * Ignores ids that don't exist (they simply aren't acted on); throws 403 if any
 * matched opportunity belongs to another org.
 * @returns {Promise<object[]>} the matched opportunity rows (`id`, `brand_id`, `status`)
 */
export async function assertOpportunitiesAccess(ids, userId) {
  const access = await brandAccessOf(userId);

  const { data: opps } = await supabaseAdmin
    .from('content_opportunities')
    .select('id, brand_id, status')
    .in('id', ids);

  if (!opps || opps.length === 0) {
    throw accessError('No opportunities found', 404);
  }

  const brandIds = [...new Set(opps.map((o) => o.brand_id))];
  const { data: brands } = await supabaseAdmin
    .from('brands')
    .select('id, organization_id, is_demo')
    .in('id', brandIds);

  const brandById = new Map((brands || []).map((b) => [b.id, b]));
  const refusals = opps.map((o) => {
    const brand = brandById.get(o.brand_id);
    return brand ? refusalFor(access, brand) : 'organization';
  });
  const refusal = firstRefusal(refusals);
  if (refusal) throw refusalError(refusal);

  return opps;
}

/**
 * Assert that a single content opportunity belongs to the caller's org.
 * @returns {Promise<object>} the opportunity row (`select *`)
 */
export async function assertOpportunityAccess(id, userId) {
  const { data: opp } = await supabaseAdmin
    .from('content_opportunities')
    .select('*')
    .eq('id', id)
    .single();

  if (!opp) {
    throw accessError('Opportunity not found', 404);
  }

  await assertBrandAccess(opp.brand_id, userId);
  return opp;
}

/**
 * Assert that every prompt in `promptIds` belongs to a brand the caller may
 * reach, resolved through prompts -> prompt_sets -> brands.
 * @returns {Promise<object[]>} the matched prompt rows, each with
 *   prompt_sets.brand_id and prompt_sets.brands.organization_id
 */
export async function assertPromptAccess(promptIds, userId) {
  const ids = Array.isArray(promptIds) ? promptIds : [promptIds];
  const access = await brandAccessOf(userId);

  const { data: rows } = await supabaseAdmin
    .from('prompts')
    .select('id, prompt_sets!inner(brand_id, brands!inner(organization_id, is_demo))')
    .in('id', ids);

  if (!rows || rows.length < new Set(ids).size) {
    throw accessError('Prompt not found', 404);
  }

  const refusals = rows.map((r) =>
    refusalFor(access, {
      id: r.prompt_sets?.brand_id,
      organization_id: r.prompt_sets?.brands?.organization_id,
      is_demo: r.prompt_sets?.brands?.is_demo,
    }),
  );
  const refusal = firstRefusal(refusals);
  if (refusal) throw refusalError(refusal);

  return rows;
}
