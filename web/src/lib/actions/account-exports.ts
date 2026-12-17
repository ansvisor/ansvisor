'use server';

import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { BROWSER_API_BASE_URL, getPublicApiBaseUrl } from '@/config/api';
import { recordActivity } from '@/lib/activity-log/record';
import {
  ACCOUNT_EXPORT_FORMATS,
  ACCOUNT_EXPORT_LIST_DAYS,
  ACCOUNT_EXPORT_MAX_BYTES,
  ACCOUNT_EXPORT_MAX_OPEN,
  ACCOUNT_EXPORT_MAX_PER_WINDOW,
  ACCOUNT_EXPORT_SCOPES,
  ACCOUNT_EXPORT_WINDOW_DAYS,
  estimateBytes,
  type AccountExport,
  type AccountExportFormat,
  type AccountExportScope,
  type AccountExportStatus,
} from '@/lib/account-export';

/**
 * Settings › Organization › Export your data (00642, scale plan PR 20): an
 * Admin starts a package of the whole workspace's data or some brands',
 * lists the workspace's packages, cancels or starts one again, and takes a
 * ready one's download link. The API's worker writes the package
 * (server/src/lib/account-export-worker.js); the link is signed here, for
 * ten minutes and for this person, with the secret the API checks
 * (CRON_SECRET).
 *
 * Admins only: the person's own profile is read with their own client, and
 * the exports with it too (00642's policy lets only Admins read them). The
 * brands asked for are kept to the workspace's own before anything is
 * written. Starting, cancelling and trying again stay open while the
 * workspace is read-only (owner, 2026-12-17): a workspace whose plan ended
 * may still take its data; subscription-guard-coverage.test.ts names them.
 * Each start and each download is written to the activity log.
 */

export type AccountExportFailure = {
  ok: false;
  failure: 'failed' | 'not_found' | 'forbidden' | 'busy' | 'weekly' | 'too_large' | 'no_brands';
};

const startSchema = z.object({
  scope: z.enum(ACCOUNT_EXPORT_SCOPES),
  brandIds: z.array(z.guid()).max(500).default([]),
  format: z.enum(ACCOUNT_EXPORT_FORMATS).default('csv'),
});

export type StartAccountExportInput = z.input<typeof startSchema>;

interface Row {
  id: string;
  organization_id: string;
  requested_by: string | null;
  scope: AccountExportScope;
  brand_ids: string[];
  format: AccountExportFormat;
  status: AccountExportStatus;
  sections_done: number;
  sections_total: number | null;
  row_count: number;
  byte_size: number;
  error: string | null;
  created_at: string;
  ready_at: string | null;
  expires_at: string | null;
}

const COLUMNS =
  'id, organization_id, requested_by, scope, brand_ids, format, status, sections_done, sections_total, row_count, byte_size, error, created_at, ready_at, expires_at';

type Client = Awaited<ReturnType<typeof createClient>>;

/** The signed-in person, when they are their workspace's Admin. */
async function adminOf(): Promise<{
  supabase: Client;
  userId: string;
  email: string | null;
  organizationId: string;
} | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile, error } = await supabase
    .from('profiles')
    .select('organization_id, role')
    .eq('id', user.id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (profile?.role !== 'admin' || !profile.organization_id) return null;
  return {
    supabase,
    userId: user.id,
    email: user.email ?? null,
    organizationId: profile.organization_id as string,
  };
}

/** The workspace's brands among `ids` (all of them for none), by name. */
async function brandsOf(
  organizationId: string,
  ids: string[] | null,
): Promise<{ id: string; name: string }[]> {
  let query = supabaseAdmin
    .from('brands')
    .select('id, name')
    .eq('organization_id', organizationId)
    .order('name', { ascending: true });
  if (ids) query = query.in('id', ids);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []) as { id: string; name: string }[];
}

/** About how many answers the brands hold: the planner's count (cheap, no scan). */
async function answersOf(brandIds: string[]): Promise<number> {
  if (brandIds.length === 0) return 0;
  const { count, error } = await supabaseAdmin
    .from('prompt_results')
    .select('id', { count: 'planned', head: true })
    .in('brand_id', brandIds);
  if (error) throw new Error(error.message);
  return Math.max(0, count ?? 0);
}

/** The workspace's room for one more: none while one waits, or the week's are used. */
async function roomFor(organizationId: string): Promise<AccountExportFailure | null> {
  const since = new Date(Date.now() - ACCOUNT_EXPORT_WINDOW_DAYS * 86_400_000).toISOString();
  const [open, recent] = await Promise.all([
    supabaseAdmin
      .from('account_exports')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', organizationId)
      .in('status', ['queued', 'running']),
    supabaseAdmin
      .from('account_exports')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', organizationId)
      .neq('status', 'cancelled')
      .gte('created_at', since),
  ]);
  if (open.error) throw new Error(open.error.message);
  if (recent.error) throw new Error(recent.error.message);
  if ((open.count ?? 0) >= ACCOUNT_EXPORT_MAX_OPEN) return { ok: false, failure: 'busy' };
  if ((recent.count ?? 0) >= ACCOUNT_EXPORT_MAX_PER_WINDOW) return { ok: false, failure: 'weekly' };
  return null;
}

/** The workspace's people's names, by id (only its own). */
async function namesOf(organizationId: string, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id, full_name')
    .eq('organization_id', organizationId)
    .in('id', ids);
  if (error) throw new Error(error.message);
  return new Map(
    ((data ?? []) as { id: string; full_name: string | null }[])
      .filter((p) => p.full_name?.trim())
      .map((p) => [p.id, p.full_name!.trim()]),
  );
}

function toExport(
  row: Row,
  people: Map<string, string>,
  brandNames: Map<string, string>,
): AccountExport {
  return {
    id: row.id,
    status: row.status,
    scope: row.scope === 'brands' ? 'brands' : 'workspace',
    format: row.format === 'ndjson' ? 'ndjson' : 'csv',
    brands: (row.brand_ids ?? []).map((id) => brandNames.get(id)).filter((n): n is string => !!n),
    sectionsDone: Number(row.sections_done) || 0,
    sectionsTotal: row.sections_total === null ? null : Number(row.sections_total),
    rowCount: Number(row.row_count) || 0,
    byteSize: Number(row.byte_size) || 0,
    error: row.error,
    createdAt: row.created_at,
    readyAt: row.ready_at,
    expiresAt: row.expires_at,
    requestedBy: (row.requested_by && people.get(row.requested_by)) || null,
  };
}

/** An export of the person's workspace, read with their own client (Admins only, 00642). */
async function readExport(
  id: string,
): Promise<{ admin: NonNullable<Awaited<ReturnType<typeof adminOf>>>; row: Row } | null> {
  if (!z.guid().safeParse(id).success) return null;
  const admin = await adminOf();
  if (!admin) return null;
  const { data, error } = await admin.supabase
    .from('account_exports')
    .select(COLUMNS)
    .eq('id', id)
    .eq('organization_id', admin.organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? { admin, row: data as Row } : null;
}

/**
 * About how many answers, and how big, a package would be: the brands'
 * answers make nearly all of it.
 */
export async function estimateAccountExport(input: {
  scope: AccountExportScope;
  brandIds?: string[];
}): Promise<
  | { ok: true; brands: number; answers: number; bytes: number; email: string | null }
  | AccountExportFailure
> {
  const admin = await adminOf();
  if (!admin) return { ok: false, failure: 'forbidden' };
  const parsed = startSchema.safeParse({ ...input, format: 'csv' });
  if (!parsed.success) return { ok: false, failure: 'failed' };
  const brands = await brandsOf(
    admin.organizationId,
    parsed.data.scope === 'workspace' ? null : parsed.data.brandIds,
  );
  const answers = await answersOf(brands.map((b) => b.id));
  return {
    ok: true,
    brands: brands.length,
    answers,
    bytes: estimateBytes(answers),
    // Where the "ready" e-mail goes: the person's own address, shown to them only.
    email: admin.email,
  };
}

/** Start a package: the whole workspace, or the brands picked. */
export async function startAccountExport(
  input: StartAccountExportInput,
): Promise<{ ok: true; export: AccountExport } | AccountExportFailure> {
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) return { ok: false, failure: 'failed' };
  const { scope, format } = parsed.data;
  const admin = await adminOf();
  if (!admin) return { ok: false, failure: 'forbidden' };
  if (scope === 'brands' && parsed.data.brandIds.length === 0) {
    return { ok: false, failure: 'no_brands' };
  }

  // Only the workspace's own brands: an id from elsewhere is dropped.
  const brands = await brandsOf(
    admin.organizationId,
    scope === 'workspace' ? null : parsed.data.brandIds,
  );
  if (scope === 'brands' && brands.length === 0) return { ok: false, failure: 'not_found' };
  const room = await roomFor(admin.organizationId);
  if (room) return room;
  if (estimateBytes(await answersOf(brands.map((b) => b.id))) > ACCOUNT_EXPORT_MAX_BYTES) {
    return { ok: false, failure: 'too_large' };
  }

  const { data, error } = await supabaseAdmin
    .from('account_exports')
    .insert({
      organization_id: admin.organizationId,
      requested_by: admin.userId,
      scope,
      brand_ids: scope === 'brands' ? brands.map((b) => b.id) : [],
      format,
    })
    .select(COLUMNS)
    .single();
  if (error) throw new Error(error.message);
  const row = data as Row;

  await recordActivity({
    organizationId: admin.organizationId,
    actorId: admin.userId,
    action: 'data.export_started',
    target: { type: 'export', id: row.id },
    details: { scope, brands: scope === 'workspace' ? 'all' : brands.length, format },
  });

  const people = await namesOf(admin.organizationId, [admin.userId]);
  return { ok: true, export: toExport(row, people, new Map(brands.map((b) => [b.id, b.name]))) };
}

/** The workspace's packages of the last ACCOUNT_EXPORT_LIST_DAYS days, newest first. */
export async function listAccountExports(): Promise<
  { ok: true; exports: AccountExport[] } | AccountExportFailure
> {
  const admin = await adminOf();
  if (!admin) return { ok: false, failure: 'forbidden' };
  const since = new Date(Date.now() - ACCOUNT_EXPORT_LIST_DAYS * 86_400_000).toISOString();
  const { data, error } = await admin.supabase
    .from('account_exports')
    .select(COLUMNS)
    .eq('organization_id', admin.organizationId)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(20);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as Row[];
  const [people, brands] = await Promise.all([
    namesOf(admin.organizationId, [
      ...new Set(rows.map((r) => r.requested_by).filter((id): id is string => !!id)),
    ]),
    rows.length > 0 ? brandsOf(admin.organizationId, null) : Promise.resolve([]),
  ]);
  const brandNames = new Map(brands.map((b) => [b.id, b.name]));
  return { ok: true, exports: rows.map((row) => toExport(row, people, brandNames)) };
}

/** Cancel a package waiting or being prepared: the worker stops at its next file. */
export async function cancelAccountExport(
  id: string,
): Promise<{ ok: true } | AccountExportFailure> {
  const found = await readExport(id);
  if (!found) return { ok: false, failure: 'not_found' };
  const { row } = found;
  if (row.status !== 'queued' && row.status !== 'running') return { ok: false, failure: 'failed' };
  const { error } = await supabaseAdmin
    .from('account_exports')
    .update({ status: 'cancelled' })
    .eq('id', row.id)
    .eq('organization_id', row.organization_id)
    .eq('status', row.status);
  if (error) throw new Error(error.message);
  return { ok: true };
}

/**
 * Start a failed package again (from the file it stopped in when its files
 * are kept) or an expired one from the start.
 */
export async function retryAccountExport(id: string): Promise<{ ok: true } | AccountExportFailure> {
  const found = await readExport(id);
  if (!found) return { ok: false, failure: 'not_found' };
  const { row } = found;
  if (row.status !== 'failed' && row.status !== 'expired') return { ok: false, failure: 'failed' };
  const room = await roomFor(row.organization_id);
  if (room) return room;
  // Only a failure on an error keeps its files; any other starts over.
  const fresh = row.status === 'expired' || row.error !== 'error';
  const again = fresh
    ? { sections_done: 0, row_count: 0, byte_size: 0, ready_at: null, expires_at: null }
    : {};
  const { error } = await supabaseAdmin
    .from('account_exports')
    .update({ status: 'queued', error: null, heartbeat_at: null, ...again })
    .eq('id', row.id)
    .eq('organization_id', row.organization_id)
    .eq('status', row.status);
  if (error) throw new Error(error.message);
  return { ok: true };
}

/** How long a download link is good for (the API's DOWNLOAD_LINK_SECONDS). */
const LINK_SECONDS = 10 * 60;

/**
 * A ready package's download link: the API's own address (a file of
 * gigabytes goes straight from it), signed for ten minutes and for this
 * Admin, who the API checks is still one. The download is logged.
 */
export async function accountExportDownloadUrl(
  id: string,
): Promise<{ ok: true; url: string } | AccountExportFailure> {
  const found = await readExport(id);
  if (!found) return { ok: false, failure: 'not_found' };
  const { admin, row } = found;
  if (row.status !== 'ready' || !row.expires_at || Date.parse(row.expires_at) < Date.now()) {
    return { ok: false, failure: 'not_found' };
  }
  const secret = process.env.CRON_SECRET;
  if (!secret) return { ok: false, failure: 'failed' };
  const expires = Math.floor(Date.now() / 1000) + LINK_SECONDS;
  const signature = createHmac('sha256', secret)
    .update(`account-export:${row.id}:${admin.userId}:${expires}`)
    .digest('hex');
  const base = getPublicApiBaseUrl() || BROWSER_API_BASE_URL;
  const params = new URLSearchParams({ u: admin.userId, expires: String(expires), signature });

  await recordActivity({
    organizationId: admin.organizationId,
    actorId: admin.userId,
    action: 'data.export_downloaded',
    target: { type: 'export', id: row.id },
    details: { scope: row.scope, brands: row.scope === 'workspace' ? 'all' : row.brand_ids.length },
  });
  return { ok: true, url: `${base}/api/account-exports/${row.id}/download?${params}` };
}
