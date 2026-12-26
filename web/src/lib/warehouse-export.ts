/**
 * Settings › Integrations › Data warehouse export (00645, scale plan PR 18,
 * Enterprise; BigQuery 00690): what the panel and its server actions share.
 * The API writes the files and loads the tables
 * (server/src/lib/warehouse-export-worker.js); its rules are
 * mirrored here only as far as the panel shows them. Plain module: a
 * 'use server' file exports async functions only.
 */

export type WarehouseProvider = 's3' | 'gcs' | 'bigquery';
export type WarehouseFormat = 'ndjson' | 'csv';
export type WarehouseStatus = 'active' | 'paused' | 'failed';
export type WarehouseFileStatus = 'queued' | 'writing' | 'written' | 'empty' | 'failed';

export const WAREHOUSE_PROVIDERS = ['s3', 'gcs', 'bigquery'] as const;
export const WAREHOUSE_FORMATS = ['ndjson', 'csv'] as const;

/** The days written once on connect, when the box is ticked. */
export const WAREHOUSE_BACKFILL_DAYS = 30;
/** How far back a failed day is written again. */
export const WAREHOUSE_CATCH_UP_DAYS = 7;
/** The panel's list of files. */
export const WAREHOUSE_LIST_DAYS = 30;
/** Days shown before "Show older days". */
export const WAREHOUSE_FIRST_DAYS = 4;

/** The S3 regions offered first in the dialog; any other can be typed. */
export const WAREHOUSE_S3_REGIONS = [
  'eu-west-1',
  'eu-central-1',
  'us-east-1',
  'us-east-2',
  'us-west-2',
  'eu-west-2',
  'eu-north-1',
  'ap-southeast-1',
  'ap-northeast-1',
] as const;

/** The failures the panel explains (server warehouse-export.js ERROR_CODES, and the checks). */
export const WAREHOUSE_ERROR_CODES = [
  'not_configured',
  'server_credentials',
  'role_denied',
  'write_denied',
  'bucket_not_found',
  'wrong_region',
  'already_exists',
  'unreachable',
  'write_failed',
  'read_failed',
  'bucket_not_verified',
  'dataset_not_found',
  'dataset_not_verified',
  'load_failed',
  'provider',
  'bucket',
  'prefix',
  'region',
  'role_arn',
  'project',
  'dataset',
] as const;
export type WarehouseErrorCode = (typeof WAREHOUSE_ERROR_CODES)[number];

/** The codes BigQuery words its own way: tables are loaded, not files written. */
const WAREHOUSE_BQ_WORDED = ['write_denied', 'unreachable', 'write_failed'] as const;
type BigQueryWorded = (typeof WAREHOUSE_BQ_WORDED)[number];

/** A failure's message key under settings.warehouseExport, for the connection's provider. */
export function warehouseErrorKey(
  code: WarehouseErrorCode,
  provider: WarehouseProvider,
): `errors.${WarehouseErrorCode}` | `errorsBigQuery.${BigQueryWorded}` {
  return provider === 'bigquery' && (WAREHOUSE_BQ_WORDED as readonly string[]).includes(code)
    ? `errorsBigQuery.${code as BigQueryWorded}`
    : `errors.${code}`;
}

/** A code as the panel knows it; anything else reads as a write that failed. */
export const warehouseErrorOf = (code: string | null | undefined): WarehouseErrorCode =>
  (WAREHOUSE_ERROR_CODES as readonly string[]).includes(code ?? '')
    ? (code as WarehouseErrorCode)
    : 'write_failed';

/** The External ID a workspace's S3 role requires (server externalIdOf): ours, one per workspace. */
export const warehouseExternalId = (organizationId: string) => `ansvisor-${organizationId}`;

/** The bucket's name in an address or policy before one is typed. */
export const WAREHOUSE_BUCKET_PLACEHOLDER = 'your-bucket';

/** The folder as stored: no slashes at the ends, none doubled. */
export const cleanWarehousePrefix = (prefix: string) =>
  prefix.trim().split('/').filter(Boolean).join('/');

/**
 * Where the files go under the bucket (server writeConnection): on S3 the
 * folder as typed; on GCS the workspace's own folder under it, the one the
 * customer's IAM condition names, so only this workspace can write there.
 */
export function warehouseWritePrefix(
  c: { provider: WarehouseProvider; prefix: string },
  organizationId: string,
): string {
  const prefix = cleanWarehousePrefix(c.prefix);
  if (c.provider !== 'gcs') return prefix;
  return [prefix, warehouseExternalId(organizationId)].filter(Boolean).join('/');
}

/** The IAM condition that keeps our GCS service account to the workspace's folder. */
export function warehouseGcsCondition(
  bucket: string,
  prefix: string,
  organizationId: string,
): string {
  const folder = warehouseWritePrefix({ provider: 'gcs', prefix }, organizationId);
  return `resource.name.startsWith("projects/_/buckets/${bucket || WAREHOUSE_BUCKET_PLACEHOLDER}/objects/${folder}/")`;
}

/** The bucket's address: s3://bucket/folder/ */
export function warehouseBucketUrl(c: {
  provider: WarehouseProvider;
  bucket: string;
  prefix: string;
}): string {
  const scheme = c.provider === 'gcs' ? 'gs' : 's3';
  return `${scheme}://${c.bucket}/${c.prefix ? `${c.prefix}/` : ''}`;
}

/**
 * Where the data goes, as the panel shows it: gs://bucket/folder/ansvisor-{workspace}/
 * on GCS, project.dataset on BigQuery.
 */
export const warehouseWriteUrl = (
  c: {
    provider: WarehouseProvider;
    bucket: string;
    prefix: string;
    project?: string | null;
    dataset?: string | null;
  },
  organizationId: string,
) =>
  c.provider === 'bigquery'
    ? `${c.project ?? ''}.${c.dataset ?? ''}`
    : warehouseBucketUrl({ ...c, prefix: warehouseWritePrefix(c, organizationId) });

/** The label that proves a BigQuery dataset is the workspace's (server WORKSPACE_LABEL). */
export const WAREHOUSE_BQ_LABEL = 'ansvisor_workspace';
/** The tables loaded into the dataset (server warehouse-bigquery.js). */
export const WAREHOUSE_BQ_TABLES = ['answers', 'summary'] as const;

/** The dataset in the Google Cloud console (server datasetUrl). */
export const warehouseBigQueryUrl = (project: string, dataset: string) =>
  `https://console.cloud.google.com/bigquery?project=${encodeURIComponent(project)}` +
  `&ws=!1m4!1m3!3m2!1s${encodeURIComponent(project)}!2s${encodeURIComponent(dataset)}`;

/** The bq command that adds the workspace's label to the dataset. */
export const warehouseBigQueryLabelCommand = (
  organizationId: string,
  project: string,
  dataset: string,
) => `bq update --set_label ${WAREHOUSE_BQ_LABEL}:${organizationId} ${project}:${dataset}`;

/** A query for one brand's day in the answers table, as the loads list copies it. */
export const warehouseBigQueryDayQuery = (c: {
  project: string;
  dataset: string;
  day: string;
  brandId: string;
}) =>
  `SELECT * FROM \`${c.project}.${c.dataset}.answers\` WHERE day = '${c.day}' AND brand_id = '${c.brandId}'`;

const slugOf = (slug: string) =>
  slug
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'brand';

/** A brand's day's answers file, under the bucket's folder (server objectKey). */
export function warehouseFileKey(c: {
  prefix: string;
  day: string;
  brandSlug: string;
  format: WarehouseFormat;
}): string {
  const path = `answers/date=${c.day}/brand=${slugOf(c.brandSlug)}.${c.format === 'csv' ? 'csv' : 'ndjson'}.gz`;
  return c.prefix ? `${c.prefix}/${path}` : path;
}

/** The S3 permission policy the customer adds: add files under the folder only. */
export function warehouseS3Policy(bucket: string, prefix: string): string {
  const resource = `arn:aws:s3:::${bucket || WAREHOUSE_BUCKET_PLACEHOLDER}/${prefix ? `${prefix}/` : ''}*`;
  return JSON.stringify({
    Version: '2012-10-17',
    Statement: [{ Effect: 'Allow', Action: 's3:PutObject', Resource: resource }],
  });
}

const BUCKET = /^[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]$/;
const REGION = /^[a-z]{2}(-[a-z]+)+-[0-9]$/;
const ROLE_ARN = /^arn:aws[a-z-]*:iam::[0-9]{12}:role\/[A-Za-z0-9+=,.@_/-]{1,512}$/;
const PREFIX = /^[A-Za-z0-9._=/-]{0,200}$/;
/** Server BQ_PROJECT / BQ_DATASET. */
const BQ_PROJECT = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const BQ_DATASET = /^[A-Za-z0-9_]{1,1024}$/;

export interface WarehouseConnectionInput {
  provider: WarehouseProvider;
  bucket: string;
  prefix: string;
  region?: string;
  roleArn?: string;
  /** BigQuery: the project and dataset; no bucket. */
  project?: string;
  dataset?: string;
}

/** The dialog's fields, checked as the server checks them (server checkConnection). */
export function checkWarehouseConnection(
  raw: WarehouseConnectionInput,
): { ok: true; value: WarehouseConnectionInput } | { ok: false; error: WarehouseErrorCode } {
  if (raw.provider === 'bigquery') {
    const project = (raw.project ?? '').trim();
    if (!BQ_PROJECT.test(project)) return { ok: false, error: 'project' };
    const dataset = (raw.dataset ?? '').trim();
    if (!BQ_DATASET.test(dataset)) return { ok: false, error: 'dataset' };
    return { ok: true, value: { provider: 'bigquery', bucket: '', prefix: '', project, dataset } };
  }
  const bucket = raw.bucket.trim();
  if (!BUCKET.test(bucket) || bucket.includes('..')) return { ok: false, error: 'bucket' };
  const prefix = cleanWarehousePrefix(raw.prefix);
  if (!PREFIX.test(prefix) || prefix.split('/').some((s) => s === '.' || s === '..')) {
    return { ok: false, error: 'prefix' };
  }
  if (raw.provider === 'gcs') return { ok: true, value: { provider: 'gcs', bucket, prefix } };
  const region = (raw.region ?? '').trim();
  if (!REGION.test(region)) return { ok: false, error: 'region' };
  const roleArn = (raw.roleArn ?? '').trim();
  if (!ROLE_ARN.test(roleArn)) return { ok: false, error: 'role_arn' };
  return { ok: true, value: { provider: 's3', bucket, prefix, region, roleArn } };
}

export interface WarehouseFile {
  brandId: string;
  day: string;
  status: WarehouseFileStatus;
  rowCount: number;
  byteSize: number;
  error: WarehouseErrorCode | null;
  writtenAt: string | null;
}

export interface WarehouseConnection {
  provider: WarehouseProvider;
  bucket: string;
  prefix: string;
  region: string | null;
  roleArn: string | null;
  /** BigQuery only. */
  project: string | null;
  dataset: string | null;
  format: WarehouseFormat;
  /** Null: every brand, new ones too. */
  brandIds: string[] | null;
  status: WarehouseStatus;
  lastError: WarehouseErrorCode | null;
  failingSince: string | null;
  lastWrittenAt: string | null;
  startDay: string;
}

export interface WarehouseBrand {
  id: string;
  name: string;
  slug: string;
}

export interface WarehouseExportView {
  organizationId: string;
  externalId: string;
  /** Who customers give access to; null until the API server is set up for one. */
  awsAccountId: string | null;
  gcsServiceAccount: string | null;
  /** The same Google account, once the server has a project for BigQuery's jobs. */
  bigqueryServiceAccount: string | null;
  brands: WarehouseBrand[];
  connection: WarehouseConnection | null;
  files: WarehouseFile[];
}

export interface WarehouseDayGroup {
  day: string;
  /** The latest time a file of the day was written. */
  writtenAt: string | null;
  /** Every brand's file failed or is waiting: the day as a whole wasn't written. */
  failed: boolean;
  files: WarehouseFile[];
}

/** The files by day, newest first; in each day, the brands in the order given. */
export function groupFilesByDay(files: WarehouseFile[], brandOrder: string[]): WarehouseDayGroup[] {
  const order = new Map(brandOrder.map((id, i) => [id, i]));
  const days = new Map<string, WarehouseFile[]>();
  for (const f of files) {
    if (!days.has(f.day)) days.set(f.day, []);
    days.get(f.day)!.push(f);
  }
  return [...days]
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([day, list]) => {
      const sorted = [...list].sort(
        (a, b) => (order.get(a.brandId) ?? 1e9) - (order.get(b.brandId) ?? 1e9),
      );
      const times = sorted.map((f) => f.writtenAt).filter((t): t is string => Boolean(t));
      return {
        day,
        writtenAt: times.length > 0 ? times.sort().at(-1)! : null,
        failed: sorted.every((f) => f.status === 'failed'),
        files: sorted,
      };
    });
}

/** The last day written: its time, brands, answers and bytes; null before the first. */
export function lastWrittenDay(
  files: WarehouseFile[],
): { day: string; writtenAt: string; brands: number; answers: number; bytes: number } | null {
  const written = files.filter((f) => f.status === 'written' && f.writtenAt);
  if (written.length === 0) return null;
  const day = written
    .map((f) => f.day)
    .sort()
    .at(-1)!;
  const ofDay = written.filter((f) => f.day === day);
  return {
    day,
    writtenAt: ofDay
      .map((f) => f.writtenAt!)
      .sort()
      .at(-1)!,
    brands: ofDay.length,
    answers: ofDay.reduce((s, f) => s + f.rowCount, 0),
    bytes: ofDay.reduce((s, f) => s + f.byteSize, 0),
  };
}

/** The failed days of the last week, oldest first (they are written once it works). */
export function failedDays(files: WarehouseFile[], today: string): string[] {
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - WAREHOUSE_CATCH_UP_DAYS * 86_400_000)
    .toISOString()
    .slice(0, 10);
  return [
    ...new Set(files.filter((f) => f.status === 'failed' && f.day >= from).map((f) => f.day)),
  ].sort();
}

/** YYYY-MM-DD, `n` days before today (UTC). */
export const warehouseDayBefore = (n: number, now = new Date()) =>
  new Date(now.getTime() - n * 86_400_000).toISOString().slice(0, 10);
