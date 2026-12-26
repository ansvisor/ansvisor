'use server';

import { z } from 'zod';
import { API_BASE_URL } from '@/config/api';
import { getMinimumPlanForFeature, hasFeature, type PlanId } from '@/config/plans';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { createClient } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { assertWritable } from '@/lib/subscription-guard';
import { detailText, recordActivity } from '@/lib/activity-log/record';
import {
  WAREHOUSE_BACKFILL_DAYS,
  WAREHOUSE_FORMATS,
  WAREHOUSE_LIST_DAYS,
  WAREHOUSE_PROVIDERS,
  checkWarehouseConnection,
  warehouseDayBefore,
  warehouseErrorOf,
  warehouseExternalId,
  type WarehouseConnection,
  type WarehouseConnectionInput,
  type WarehouseErrorCode,
  type WarehouseExportView,
  type WarehouseFile,
  type WarehouseFileStatus,
  type WarehouseFormat,
  type WarehouseProvider,
  type WarehouseStatus,
} from '@/lib/warehouse-export';

/**
 * Settings › Integrations › Data warehouse export (00645, scale plan PR 18):
 * an Admin of a workspace whose plan has `warehouse_export` (Enterprise)
 * connects the workspace's own S3 or GCS bucket, or a BigQuery dataset
 * (00690), tries it with a test file (or a check of the dataset),
 * pauses, disconnects, tries again after a failure, and asks for a past day
 * again. The API writes the files (server/src/lib/warehouse-export-worker.js)
 * and the test file, with CRON_SECRET (routes/internal-warehouse-exports.js).
 *
 * The workspace is always the person's own, from their profile; a brand or
 * day sent is kept to that workspace's before anything is written. The
 * tables are the service role's alone (00645), read here after those checks.
 * Each change checks the plan first (assertWritable).
 */

export type WarehouseFailure = { ok: false; failure: 'failed' | 'forbidden' };
export type WarehouseLocked = { ok: false; failure: 'locked'; requiredPlan: PlanId };

const API_TIMEOUT_MS = 30_000;

/** The person, when they are an Admin of a workspace whose plan has the export. */
async function adminOf(): Promise<
  { ok: true; organizationId: string; userId: string } | WarehouseFailure | WarehouseLocked
> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, failure: 'failed' };
  const { data: profile } = await supabase
    .from('profiles')
    .select('organization_id, role')
    .eq('id', user.id)
    .maybeSingle();
  if (!profile?.organization_id) return { ok: false, failure: 'failed' };
  if (!hasFeature(await getOrgPlan(profile.organization_id), 'warehouse_export')) {
    return {
      ok: false,
      failure: 'locked',
      requiredPlan: getMinimumPlanForFeature('warehouse_export'),
    };
  }
  if (profile.role !== 'admin') return { ok: false, failure: 'forbidden' };
  return { ok: true, organizationId: profile.organization_id as string, userId: user.id };
}

/** A call to the API's internal routes; null when it can't be reached. */
async function callApi<T>(path: string, body?: unknown): Promise<T | null> {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error('[warehouse-export] CRON_SECRET must be configured');
    return null;
  }
  try {
    const res = await fetch(`${API_BASE_URL}/api/internal/warehouse-exports${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch (err) {
    console.error('[warehouse-export] API call failed', path, err);
    return null;
  }
}

/** A pass over the workspace's connection now; not waited for past the API's answer. */
async function runNow(organizationId: string): Promise<void> {
  await callApi('/run', { organizationId });
}

/** A change to the daily export in the activity log (00602): where it goes, by its name. */
async function logExport(
  admin: { organizationId: string; userId: string },
  change: 'connected' | 'changed' | 'paused' | 'resumed' | 'disconnected',
  provider: string,
  name?: string | null,
): Promise<void> {
  await recordActivity({
    organizationId: admin.organizationId,
    actorId: admin.userId,
    action: `integration.${change}`,
    target: { type: 'integration' },
    details: { provider, name: detailText(name) },
  });
}

const EXPORT_COLUMNS =
  'id, provider, bucket, prefix, region, role_arn, bq_project, bq_dataset, format, brand_ids, status, last_error, failing_since, last_written_at, start_day';

interface ExportRow {
  id: string;
  provider: WarehouseProvider;
  /** Null on BigQuery. */
  bucket: string | null;
  prefix: string;
  region: string | null;
  role_arn: string | null;
  bq_project: string | null;
  bq_dataset: string | null;
  format: WarehouseFormat;
  brand_ids: string[] | null;
  status: WarehouseStatus;
  last_error: string | null;
  failing_since: string | null;
  last_written_at: string | null;
  start_day: string;
}

async function exportOf(organizationId: string): Promise<ExportRow | null> {
  const { data, error } = await supabaseAdmin
    .from('warehouse_exports')
    .select(EXPORT_COLUMNS)
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as ExportRow | null) ?? null;
}

async function brandsOf(organizationId: string) {
  const { data, error } = await supabaseAdmin
    .from('brands')
    .select('id, name, slug')
    .eq('organization_id', organizationId)
    .eq('is_demo', false)
    .order('name', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as { id: string; name: string; slug: string }[];
}

/** The panel's read: who to give access to, the connection, the workspace's brands and files. */
export async function getWarehouseExport(): Promise<
  { ok: true; view: WarehouseExportView } | WarehouseFailure | WarehouseLocked
> {
  try {
    const admin = await adminOf();
    if (!admin.ok) return admin;
    const [row, brands, identity] = await Promise.all([
      exportOf(admin.organizationId),
      brandsOf(admin.organizationId),
      callApi<{
        awsAccountId: string | null;
        gcsServiceAccount: string | null;
        bigqueryServiceAccount?: string | null;
      }>('/identity'),
    ]);
    let files: WarehouseFile[] = [];
    let connection: WarehouseConnection | null = null;
    if (row) {
      connection = {
        provider: row.provider,
        bucket: row.bucket ?? '',
        prefix: row.prefix,
        region: row.region,
        roleArn: row.role_arn,
        project: row.bq_project,
        dataset: row.bq_dataset,
        format: row.format,
        brandIds: row.brand_ids,
        status: row.status,
        lastError: row.last_error ? warehouseErrorOf(row.last_error) : null,
        failingSince: row.failing_since,
        lastWrittenAt: row.last_written_at,
        startDay: row.start_day,
      };
      const { data, error } = await supabaseAdmin
        .from('warehouse_export_files')
        .select('brand_id, day, status, row_count, byte_size, error, written_at')
        .eq('export_id', row.id)
        .gte('day', warehouseDayBefore(WAREHOUSE_LIST_DAYS))
        .order('day', { ascending: false })
        .limit(5000);
      if (error) throw new Error(error.message);
      files = (data ?? []).map((f) => ({
        brandId: f.brand_id as string,
        day: f.day as string,
        status: f.status as WarehouseFileStatus,
        rowCount: Number(f.row_count) || 0,
        byteSize: Number(f.byte_size) || 0,
        error: f.error ? warehouseErrorOf(f.error as string) : null,
        writtenAt: (f.written_at as string | null) ?? null,
      }));
    }
    return {
      ok: true,
      view: {
        organizationId: admin.organizationId,
        externalId: warehouseExternalId(admin.organizationId),
        awsAccountId: identity?.awsAccountId ?? null,
        gcsServiceAccount: identity?.gcsServiceAccount ?? null,
        bigqueryServiceAccount: identity?.bigqueryServiceAccount ?? null,
        brands,
        connection,
        files,
      },
    };
  } catch (err) {
    console.error('[warehouse-export] read failed', err);
    return { ok: false, failure: 'failed' };
  }
}

const connectionSchema = z.object({
  provider: z.enum(WAREHOUSE_PROVIDERS),
  bucket: z.string().max(63).default(''),
  prefix: z.string().max(200).default(''),
  region: z.string().max(40).optional(),
  roleArn: z.string().max(600).optional(),
  project: z.string().max(30).optional(),
  dataset: z.string().max(1024).optional(),
});

/** The connection as the API's /test takes it: BigQuery's has no bucket. */
const apiConnection = (c: WarehouseConnectionInput) =>
  c.provider === 'bigquery'
    ? { provider: c.provider, project: c.project, dataset: c.dataset }
    : {
        provider: c.provider,
        bucket: c.bucket,
        prefix: c.prefix,
        region: c.region,
        roleArn: c.roleArn,
      };

export type WarehouseTestResult =
  | { ok: true; url: string }
  | { ok: false; error: WarehouseErrorCode }
  | WarehouseFailure
  | WarehouseLocked;

/**
 * Write a small test file to the bucket as typed (the dialog's, or the saved
 * one's); on BigQuery, check the dataset and its label, and make its tables.
 */
export async function testWarehouseExport(
  input?: z.input<typeof connectionSchema>,
): Promise<WarehouseTestResult> {
  await assertWritable();
  const admin = await adminOf();
  if (!admin.ok) return admin;
  let raw = input ? connectionSchema.safeParse(input) : null;
  if (raw && !raw.success) {
    return { ok: false, error: input?.provider === 'bigquery' ? 'dataset' : 'bucket' };
  }
  if (!raw) {
    const row = await exportOf(admin.organizationId);
    if (!row) return { ok: false, failure: 'failed' };
    raw = connectionSchema.safeParse({
      provider: row.provider,
      bucket: row.bucket ?? '',
      prefix: row.prefix,
      region: row.region ?? undefined,
      roleArn: row.role_arn ?? undefined,
      project: row.bq_project ?? undefined,
      dataset: row.bq_dataset ?? undefined,
    });
    if (!raw.success) return { ok: false, failure: 'failed' };
  }
  const checked = checkWarehouseConnection(raw.data);
  if (!checked.ok) return { ok: false, error: checked.error };
  const res = await callApi<{ ok: boolean; url?: string; error?: string }>('/test', {
    organizationId: admin.organizationId,
    connection: apiConnection(checked.value),
  });
  if (!res) return { ok: false, error: 'unreachable' };
  return res.ok && res.url
    ? { ok: true, url: res.url }
    : { ok: false, error: warehouseErrorOf(res.error) };
}

const saveSchema = connectionSchema.extend({
  format: z.enum(WAREHOUSE_FORMATS).default('ndjson'),
  /** Null: every brand, new ones too. */
  brandIds: z.array(z.guid()).min(1).max(500).nullable(),
  backfill: z.boolean().default(true),
});

export type SaveWarehouseExportInput = z.input<typeof saveSchema>;

/**
 * Connect (or change) the workspace's bucket or dataset. On connect, the first day
 * sent is today, or 30 days back when the history box is ticked. A change
 * of bucket keeps the files list: those files are in the old bucket still.
 */
export async function saveWarehouseExport(
  input: SaveWarehouseExportInput,
): Promise<
  { ok: true } | { ok: false; error: WarehouseErrorCode } | WarehouseFailure | WarehouseLocked
> {
  await assertWritable();
  const admin = await adminOf();
  if (!admin.ok) return admin;
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, failure: 'failed' };
  const checked = checkWarehouseConnection(parsed.data);
  if (!checked.ok) return { ok: false, error: checked.error };
  const c = checked.value;

  let brandIds: string[] | null = null;
  if (parsed.data.brandIds) {
    const own = new Set((await brandsOf(admin.organizationId)).map((b) => b.id));
    brandIds = [...new Set(parsed.data.brandIds)].filter((id) => own.has(id));
    if (brandIds.length === 0) return { ok: false, failure: 'failed' };
  }

  const now = new Date().toISOString();
  const bq = c.provider === 'bigquery';
  const fields = {
    provider: c.provider,
    bucket: bq ? null : c.bucket,
    prefix: bq ? '' : c.prefix,
    region: c.provider === 's3' ? c.region! : null,
    role_arn: c.provider === 's3' ? c.roleArn! : null,
    bq_project: bq ? c.project! : null,
    bq_dataset: bq ? c.dataset! : null,
    // Tables, not files: the format is the files'.
    format: bq ? 'ndjson' : parsed.data.format,
    brand_ids: brandIds,
    updated_at: now,
  };
  const existing = await exportOf(admin.organizationId);
  if (existing) {
    // A changed bucket starts clean: the failure was the old one's.
    const { error } = await supabaseAdmin
      .from('warehouse_exports')
      .update({
        ...fields,
        status: existing.status === 'paused' ? 'paused' : 'active',
        last_error: null,
        failing_since: null,
        retry_at: null,
      })
      .eq('id', existing.id)
      .eq('organization_id', admin.organizationId);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await supabaseAdmin.from('warehouse_exports').insert({
      ...fields,
      organization_id: admin.organizationId,
      status: 'active',
      start_day: warehouseDayBefore(parsed.data.backfill ? WAREHOUSE_BACKFILL_DAYS : 0),
      created_by: admin.userId,
    });
    if (error) throw new Error(error.message);
  }
  await logExport(
    admin,
    existing ? 'changed' : 'connected',
    c.provider,
    bq ? `${c.project}.${c.dataset}` : c.bucket,
  );
  await runNow(admin.organizationId);
  return { ok: true };
}

/** Pause the daily files, or start them again. */
export async function setWarehouseExportPaused(
  paused: boolean,
): Promise<{ ok: true } | WarehouseFailure | WarehouseLocked> {
  await assertWritable();
  const admin = await adminOf();
  if (!admin.ok) return admin;
  const { data, error } = await supabaseAdmin
    .from('warehouse_exports')
    .update({
      status: paused ? 'paused' : 'active',
      last_error: null,
      failing_since: null,
      retry_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq('organization_id', admin.organizationId)
    .select('provider');
  if (error) throw new Error(error.message);
  if (data?.length) await logExport(admin, paused ? 'paused' : 'resumed', data[0].provider);
  if (!paused) await runNow(admin.organizationId);
  return { ok: true };
}

/** Disconnect: no more files. The files in the bucket stay; the list here goes. */
export async function disconnectWarehouseExport(): Promise<
  { ok: true } | WarehouseFailure | WarehouseLocked
> {
  await assertWritable();
  const admin = await adminOf();
  if (!admin.ok) return admin;
  const { data, error } = await supabaseAdmin
    .from('warehouse_exports')
    .delete()
    .eq('organization_id', admin.organizationId)
    .select('provider');
  if (error) throw new Error(error.message);
  if (data?.length) await logExport(admin, 'disconnected', data[0].provider);
  return { ok: true };
}

/** "Try again now": a failing connection is tried at once, its failed days with it. */
export async function retryWarehouseExport(): Promise<
  { ok: true } | WarehouseFailure | WarehouseLocked
> {
  await assertWritable();
  const admin = await adminOf();
  if (!admin.ok) return admin;
  const { error } = await supabaseAdmin
    .from('warehouse_exports')
    .update({ retry_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('organization_id', admin.organizationId);
  if (error) throw new Error(error.message);
  await runNow(admin.organizationId);
  return { ok: true };
}

const writeDaySchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** Null: every brand the export sends. */
  brandId: z.guid().nullable(),
});

/**
 * "Write a past day…", or a failed file's retry: the day's files are asked
 * for again, within the last 30 days. On GCS a written file can't be
 * replaced (Storage Object Creator adds only), so a written day is refused
 * there. On BigQuery a day is replaced in place.
 */
export async function writeWarehouseExportDay(
  input: z.input<typeof writeDaySchema>,
): Promise<
  | { ok: true; queued: number }
  | { ok: false; error: 'range' | 'gcs_replace' | 'no_brands' }
  | WarehouseFailure
  | WarehouseLocked
> {
  const parsed = writeDaySchema.safeParse(input);
  await assertWritable();
  const admin = await adminOf();
  if (!admin.ok) return admin;
  if (!parsed.success) return { ok: false, failure: 'failed' };
  const { day, brandId } = parsed.data;
  if (day < warehouseDayBefore(WAREHOUSE_LIST_DAYS) || day > warehouseDayBefore(0)) {
    return { ok: false, error: 'range' };
  }
  const row = await exportOf(admin.organizationId);
  if (!row) return { ok: false, failure: 'failed' };

  const own = (await brandsOf(admin.organizationId)).map((b) => b.id);
  const sent = row.brand_ids ? own.filter((id) => row.brand_ids!.includes(id)) : own;
  const brands = brandId ? sent.filter((id) => id === brandId) : sent;
  if (brands.length === 0) return { ok: false, error: 'no_brands' };

  const { data: existing, error: readError } = await supabaseAdmin
    .from('warehouse_export_files')
    .select('brand_id, status')
    .eq('export_id', row.id)
    .eq('day', day)
    .in('brand_id', brands);
  if (readError) throw new Error(readError.message);
  const byBrand = new Map((existing ?? []).map((f) => [f.brand_id as string, f.status as string]));
  if (row.provider === 'gcs' && brands.some((id) => byBrand.get(id) === 'written')) {
    return { ok: false, error: 'gcs_replace' };
  }
  // A day a server is writing now is left to it.
  const queue = brands.filter((id) => byBrand.get(id) !== 'writing');
  if (queue.length > 0) {
    const now = new Date().toISOString();
    const queued = (id: string) => ({
      export_id: row.id,
      brand_id: id,
      day,
      status: 'queued',
      error: null,
      claimed_at: null,
      updated_at: now,
    });
    // A written day (S3) is written whole again; a failed one keeps the files it
    // already put, which its retry skips. On BigQuery the tables it loaded stay
    // named: a day now empty deletes the rows loaded before.
    const again =
      row.provider === 'bigquery' ? [] : queue.filter((id) => byBrand.get(id) === 'written');
    const rest = queue.filter((id) => !again.includes(id));
    for (const rows of [
      again.map((id) => ({ ...queued(id), written_keys: [], byte_size: 0 })),
      rest.map(queued),
    ]) {
      if (rows.length === 0) continue;
      const { error } = await supabaseAdmin
        .from('warehouse_export_files')
        .upsert(rows, { onConflict: 'export_id,brand_id,day' });
      if (error) throw new Error(error.message);
    }
    await supabaseAdmin
      .from('warehouse_exports')
      .update({ retry_at: now })
      .eq('id', row.id)
      .eq('organization_id', admin.organizationId);
    await runNow(admin.organizationId);
  }
  return { ok: true, queued: queue.length };
}
