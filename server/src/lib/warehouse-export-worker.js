import { createGzip } from 'node:zlib';
import supabaseAdmin from '../config/supabase.js';
import { getPlan, hasFeature, isSubscriptionActive } from '../config/plans.js';
import { readPromptMap } from './answer-export-worker.js';
import { checkGcsOwnership, putGcsObject } from './bucket-gcs.js';
import { putS3Object } from './bucket-s3.js';
import {
  bigQueryConnectionOf,
  prepareDataset,
  writeBrandDayBigQuery,
} from './warehouse-bigquery.js';
import { orgMaxRuns } from './extra-runs.js';
import { logger } from './logger.js';
import { applyPlanOverrides } from './plan-guard.js';
import { trackingZoneOf } from './tracking-schedule.js';
import {
  FILES_PER_PASS,
  PAGE_ROWS,
  RESULT_COLUMNS,
  RETRY_FAILING_MS,
  answerRecord,
  dayAction,
  dayBounds,
  dayIsReady,
  dayOf,
  dayRunCounter,
  errorCodeOf,
  formatLines,
  headerText,
  isConnectionError,
  objectKey,
  ownershipProbeKey,
  summaryCounter,
  sweepDays,
  writeConnection,
} from './warehouse-export.js';

/**
 * The warehouse exports' sweep (00645, scale plan PR 18). The server's cron
 * calls runWarehouseExports every five minutes, and the app asks for a pass
 * at once after a connect, a "Try again now" or a "Write a past day…"
 * (routes/internal-warehouse-exports.js). For each connection that writes:
 *
 *   - Only while the workspace's plan has `warehouse_export` and its
 *     subscription is on; otherwise it waits, nothing is changed.
 *   - Its brands (all of the workspace's but the demo, or the ones picked),
 *     and for each, the days that are due (warehouse-export.js dayAction and
 *     dayIsReady), newest first, at most FILES_PER_PASS a pass.
 *   - A day is taken first (its row inserted or moved to 'writing'), so two
 *     servers never write it twice, then read 500 answers at a time over the
 *     brand's (brand_id, created_at) index, gzipped as it goes, and put as
 *     two files: the summary, then the answers. A day without answers is
 *     marked empty and gets no file.
 *   - A failure of the connection itself (access, the bucket, our setup)
 *     stops its pass and marks it failed; it is tried again an hour later,
 *     or at once from the panel. A day's own failure stays on that day.
 *   - On GCS, before a pass's first file, the bucket must refuse a file in
 *     another workspace's folder (verifyOwnership): its owner limited our
 *     service account to this workspace's. Otherwise nothing is written.
 *   - On BigQuery (00690), before a pass's first day, the dataset must
 *     carry the workspace's label and have its two tables
 *     (warehouse-bigquery.js prepareDataset); each brand's day is deleted
 *     and loaded again instead of put as files.
 *   - The workspace and its brands are the connection row's own; no id
 *     from a caller reaches a read here but the connection's workspace.
 *
 * Logs carry ids and codes, never names or bucket addresses.
 */

let busy = false;
let again = null;

/** Put one file in the connection's bucket. */
export function putObject(conn, key, body, contentType, deps) {
  return conn.provider === 'gcs'
    ? putGcsObject(conn, key, body, contentType, deps)
    : putS3Object(conn, key, body, contentType, deps);
}

/**
 * Check the bucket is the workspace's before writing to it. S3 needs no
 * check here: our account only gets in with the workspace's External ID.
 * On GCS the bucket must refuse a file outside the workspace's folder
 * (bucket-gcs.js checkGcsOwnership).
 */
export async function verifyOwnership(conn, deps) {
  if (conn.provider !== 'gcs') return;
  await checkGcsOwnership(conn, ownershipProbeKey(conn.basePrefix), deps);
}

/** A put that checks the bucket's ownership once, before its first file. */
export function ownedPut(put = putObject, verify = verifyOwnership) {
  let checked = null;
  return async (conn, key, body, contentType, deps) => {
    checked ??= verify(conn, deps);
    await checked;
    return put(conn, key, body, contentType, deps);
  };
}

/**
 * What the writers need from a connection row: the External ID the
 * workspace's own, and on GCS its own folder (warehouse-export.js
 * writeConnection).
 */
export const connectionOf = (exp) =>
  writeConnection(
    {
      provider: exp.provider,
      bucket: exp.bucket,
      prefix: exp.prefix ?? '',
      region: exp.region,
      roleArn: exp.role_arn,
    },
    exp.organization_id,
  );

/** A gzip stream that keeps what it makes. */
function gzipCollector() {
  const gz = createGzip();
  const chunks = [];
  gz.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve, reject) => {
    gz.on('end', resolve);
    gz.on('error', reject);
  });
  return {
    write(text) {
      if (text) gz.write(text);
    },
    async finish() {
      gz.end();
      await done;
      return Buffer.concat(chunks);
    },
  };
}

async function loadOrg(organizationId) {
  const { data, error } = await supabaseAdmin
    .from('organizations')
    .select('id, plan, plan_overrides, subscription_status, max_daily_runs')
    .eq('id', organizationId)
    .maybeSingle();
  if (error) throw new Error(`organizations: ${error.message}`);
  return data;
}

/** The workspace may export now: its plan has it and its subscription is on. */
export function orgAllowed(org) {
  if (!org || !isSubscriptionActive(org.subscription_status)) return false;
  return hasFeature(applyPlanOverrides(getPlan(org.plan), org), 'warehouse_export');
}

/** The connection's brands: the workspace's own (never a demo brand), all or the ones picked. */
async function listBrands(exp) {
  let query = supabaseAdmin
    .from('brands')
    .select('id, name, slug, tracking_time_zone, sentiment_enabled')
    .eq('organization_id', exp.organization_id)
    .eq('is_demo', false)
    .order('name', { ascending: true });
  if (Array.isArray(exp.brand_ids)) query = query.in('id', exp.brand_ids);
  const { data, error } = await query;
  if (error) throw new Error(`brands: ${error.message}`);
  return data ?? [];
}

/** The most runs a day any active prompt of the brand has now (1 for most brands). */
export async function brandMaxRuns(brandId, orgMax) {
  if (orgMax <= 1) return 1;
  const { data, error } = await supabaseAdmin
    .from('prompts')
    .select('daily_runs, prompt_sets!prompts_prompt_set_id_fkey!inner(brand_id)')
    .eq('prompt_sets.brand_id', brandId)
    .eq('is_active', true)
    .gt('daily_runs', 1)
    .order('daily_runs', { ascending: false })
    .limit(1);
  if (error) throw new Error(`prompts: ${error.message}`);
  return Math.min(orgMax, Number(data?.[0]?.daily_runs) || 1);
}

/** The brand's full runs started on or after a day, by day. */
export async function runsByDay(brandId, fromDay) {
  const { data, error } = await supabaseAdmin
    .from('tracking_runs')
    .select('started_at, completed_at')
    .eq('brand_id', brandId)
    .gte('started_at', `${fromDay}T00:00:00Z`);
  if (error) throw new Error(`tracking_runs: ${error.message}`);
  const days = new Map();
  for (const run of data ?? []) {
    const day = dayOf(run.started_at);
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(run);
  }
  return days;
}

/** The connection's day rows the pass needs: the window's, and every queued one. */
async function loadRows(exportId, fromDay) {
  const { data, error } = await supabaseAdmin
    .from('warehouse_export_files')
    .select('id, brand_id, day, status, claimed_at, written_keys, byte_size, attempts')
    .eq('export_id', exportId)
    .or(`day.gte.${fromDay},status.eq.queued`);
  if (error) throw new Error(`warehouse_export_files: ${error.message}`);
  const rows = new Map();
  for (const row of data ?? []) rows.set(`${row.brand_id}|${row.day}`, row);
  return rows;
}

/**
 * Take a day: insert its row as 'writing', or move its row there from the
 * status it was read with. Null when another server took it first.
 */
export async function claimDay(exp, brandId, day, row, now) {
  const claimedAt = now.toISOString();
  if (!row) {
    const { data, error } = await supabaseAdmin
      .from('warehouse_export_files')
      .insert({
        export_id: exp.id,
        brand_id: brandId,
        day,
        status: 'writing',
        claimed_at: claimedAt,
        updated_at: claimedAt,
      })
      .select('id, written_keys, byte_size, attempts')
      .maybeSingle();
    if (error) {
      if (error.code === '23505') return null;
      throw new Error(`warehouse_export_files insert: ${error.message}`);
    }
    return data;
  }
  let query = supabaseAdmin
    .from('warehouse_export_files')
    .update({ status: 'writing', claimed_at: claimedAt, updated_at: claimedAt })
    .eq('id', row.id)
    .eq('status', row.status);
  query = row.claimed_at ? query.eq('claimed_at', row.claimed_at) : query.is('claimed_at', null);
  const { data, error } = await query.select('id, written_keys, byte_size, attempts');
  if (error) throw new Error(`warehouse_export_files claim: ${error.message}`);
  return data?.[0] ?? null;
}

async function updateRow(id, fields) {
  const { error } = await supabaseAdmin
    .from('warehouse_export_files')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw new Error(`warehouse_export_files update: ${error.message}`);
}

async function updateExport(id, fields) {
  const { error } = await supabaseAdmin
    .from('warehouse_exports')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw new Error(`warehouse_exports update: ${error.message}`);
}

/** One page of the brand's day after `after` ({ created_at, id }), oldest first. */
async function readPage(brandId, day, after) {
  const { start, end } = dayBounds(day);
  let query = supabaseAdmin
    .from('prompt_results')
    .select(RESULT_COLUMNS)
    .eq('brand_id', brandId)
    .neq('platform', 'chatgpt-shopping')
    .gte('created_at', start)
    .lt('created_at', end);
  if (after) {
    query = query.or(
      `created_at.gt."${after.created_at}",and(created_at.eq."${after.created_at}",id.gt.${after.id})`,
    );
  }
  const { data, error } = await query
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(PAGE_ROWS);
  if (error) {
    const err = new Error(`prompt_results ${day}: ${error.message}`);
    err.code = 'read_failed';
    throw err;
  }
  return data ?? [];
}

/**
 * Build a brand's day: its answers and summary, gzipped. Null when the day
 * has no answers.
 */
export async function buildBrandDay(exp, brand, day, { prompts, readPageImpl = readPage }) {
  const answers = gzipCollector();
  const summary = summaryCounter(brand, day);
  answers.write(headerText('answers', exp.format));
  const runOf = dayRunCounter();
  const sentimentOn = brand.sentiment_enabled !== false;
  let rows = 0;
  let after = null;
  for (;;) {
    const page = await readPageImpl(brand.id, day, after);
    const records = page.map((row) =>
      answerRecord(row, brand, prompts.get(row.prompt_id), runOf(row), sentimentOn),
    );
    for (const r of records) summary.add(r);
    answers.write(formatLines('answers', records, exp.format));
    rows += records.length;
    if (page.length < PAGE_ROWS) break;
    after = page[page.length - 1];
  }
  const answersBody = await answers.finish();
  if (rows === 0) return null;
  const summaryFile = gzipCollector();
  summaryFile.write(headerText('summary', exp.format));
  summaryFile.write(formatLines('summary', summary.rows(), exp.format));
  return { rows, answers: answersBody, summary: await summaryFile.finish() };
}

/**
 * Write a claimed day: the summary, then the answers, skipping the files a
 * first try already put. Returns the row's new fields.
 */
export async function writeBrandDay(exp, brand, day, claimed, deps = {}) {
  const { prompts, put = putObject } = deps;
  const conn = connectionOf(exp);
  const done = new Set(claimed.written_keys ?? []);
  const built = await buildBrandDay(exp, brand, day, { prompts, readPageImpl: deps.readPageImpl });
  if (!built) return { status: 'empty', row_count: 0, byte_size: 0, written_keys: [...done] };
  let bytes = Number(claimed.byte_size) || 0;
  const files = [
    [
      objectKey({ prefix: conn.prefix, kind: 'summary', day, brand, format: exp.format }),
      built.summary,
    ],
    [
      objectKey({ prefix: conn.prefix, kind: 'answers', day, brand, format: exp.format }),
      built.answers,
    ],
  ];
  for (const [key, body] of files) {
    if (done.has(key)) continue;
    try {
      await put(conn, key, body, 'application/gzip', deps);
    } catch (err) {
      err.writtenKeys = [...done];
      err.byteSize = bytes;
      throw err;
    }
    done.add(key);
    bytes += body.length;
  }
  return { status: 'written', row_count: built.rows, byte_size: bytes, written_keys: [...done] };
}

/**
 * How a pass writes a claimed day: as two files in the bucket, or into the
 * BigQuery dataset, which is got ready (its label checked, its tables made)
 * once, before the pass's first day.
 */
export function dayWriter(exp, deps = {}) {
  if (exp.provider !== 'bigquery') {
    return (brand, day, claimed, more) => writeBrandDay(exp, brand, day, claimed, more);
  }
  const prepare = deps.prepare ?? prepareDataset;
  const write = deps.writeBigQuery ?? writeBrandDayBigQuery;
  let prepared = null;
  return async (brand, day, claimed, more) => {
    prepared ??= prepare(bigQueryConnectionOf(exp), exp.organization_id, more);
    return write(exp, brand, day, claimed, await prepared, {
      ...more,
      readPageImpl: more.readPageImpl ?? readPage,
    });
  };
}

/**
 * One connection's pass. Returns what it did.
 *
 * @param {object} exp a warehouse_exports row
 */
export async function processConnection(exp, { now = new Date(), ...deps } = {}) {
  const stats = { written: 0, empty: 0, failed: 0, connectionError: null };
  if (exp.status === 'failed' && exp.retry_at && Date.parse(exp.retry_at) > now.getTime()) {
    return stats;
  }
  const org = await loadOrg(exp.organization_id);
  if (!orgAllowed(org)) return stats;

  const brands = await listBrands(exp);
  const today = dayOf(now);
  const days = sweepDays(exp.start_day, today);
  const fromDay = days[days.length - 1] ?? today;
  const rows = await loadRows(exp.id, fromDay);
  const connectDay = dayOf(exp.created_at);
  const orgMax = orgMaxRuns(org);
  const put = ownedPut(deps.put, deps.verify);
  const writeDay = dayWriter(exp, deps);
  let budget = FILES_PER_PASS;

  outer: for (const brand of brands) {
    const queued = [...rows.values()]
      .filter((r) => r.brand_id === brand.id && r.status === 'queued')
      .map((r) => r.day);
    const brandDays = [...new Set([...days, ...queued])].sort().reverse();
    let context = null;
    for (const day of brandDays) {
      if (budget <= 0) break outer;
      const row = rows.get(`${brand.id}|${day}`) ?? null;
      if (row && (row.status === 'written' || row.status === 'empty')) continue;
      if (!context) {
        const oldest = brandDays[brandDays.length - 1];
        context = {
          zone: trackingZoneOf(brand),
          maxRuns: await brandMaxRuns(brand.id, orgMax),
          runs: await runsByDay(brand.id, oldest),
        };
      }
      const ready = dayIsReady({
        day,
        now,
        zone: context.zone,
        maxRuns: context.maxRuns,
        runs: context.runs.get(day) ?? [],
      });
      if (
        dayAction({ day, today, startDay: exp.start_day, connectDay, row, ready, now }) !== 'write'
      ) {
        continue;
      }
      const claimed = await claimDay(exp, brand.id, day, row, now);
      if (!claimed) continue;
      budget -= 1;
      try {
        if (!context.prompts) context.prompts = await readPromptMap(brand.id);
        const result = await writeDay(brand, day, claimed, {
          ...deps,
          put,
          prompts: context.prompts,
        });
        await updateRow(claimed.id, {
          ...result,
          error: null,
          attempts: (Number(claimed.attempts) || 0) + 1,
          written_at: new Date().toISOString(),
          claimed_at: null,
        });
        if (result.status === 'written') stats.written += 1;
        else stats.empty += 1;
      } catch (err) {
        const code = errorCodeOf(err);
        stats.failed += 1;
        logger.warn(
          { err: { message: err?.message }, exportId: exp.id, brandId: brand.id, day, code },
          '[warehouse-export] day failed',
        );
        await updateRow(claimed.id, {
          status: 'failed',
          error: code,
          attempts: (Number(claimed.attempts) || 0) + 1,
          written_keys: err?.writtenKeys ?? claimed.written_keys ?? [],
          byte_size: err?.byteSize ?? claimed.byte_size ?? 0,
          claimed_at: null,
        });
        if (isConnectionError(code)) {
          stats.connectionError = code;
          break outer;
        }
      }
    }
  }

  if (stats.connectionError) {
    await updateExport(exp.id, {
      status: 'failed',
      last_error: stats.connectionError,
      failing_since: exp.failing_since ?? now.toISOString(),
      retry_at: new Date(now.getTime() + RETRY_FAILING_MS).toISOString(),
    });
  } else if (stats.written > 0 || stats.empty > 0) {
    await updateExport(exp.id, {
      status: 'active',
      last_error: null,
      failing_since: null,
      retry_at: null,
      ...(stats.written > 0 ? { last_written_at: now.toISOString() } : {}),
    });
  }
  return stats;
}

/**
 * One pass over every connection that writes (or one workspace's). A pass
 * asked for while one runs follows it, once.
 *
 * @param {{ now?: Date, organizationId?: string | null }} [opts]
 */
export async function runWarehouseExports({ now, organizationId = null } = {}) {
  if (busy) {
    // One follow-up pass: this workspace's, or every one's when two differ.
    again =
      again && again.organizationId !== organizationId
        ? { organizationId: null }
        : { organizationId };
    return { skipped: true };
  }
  busy = true;
  const totals = { connections: 0, written: 0, empty: 0, failed: 0 };
  try {
    let query = supabaseAdmin
      .from('warehouse_exports')
      .select('*')
      .in('status', ['active', 'failed'])
      .order('created_at', { ascending: true });
    if (organizationId) query = query.eq('organization_id', organizationId);
    const { data, error } = await query;
    if (error) throw new Error(`warehouse_exports: ${error.message}`);
    for (const exp of data ?? []) {
      totals.connections += 1;
      try {
        const s = await processConnection(exp, { now: now ?? new Date() });
        totals.written += s.written;
        totals.empty += s.empty;
        totals.failed += s.failed;
      } catch (err) {
        logger.error({ err, exportId: exp.id }, '[warehouse-export] connection pass crashed');
      }
    }
    if (totals.written + totals.failed > 0) logger.info(totals, '[warehouse-export] pass done');
    return totals;
  } finally {
    busy = false;
    if (again) {
      const next = again;
      again = null;
      void runWarehouseExports(next).catch((err) =>
        logger.error({ err }, '[warehouse-export] follow-up pass crashed'),
      );
    }
  }
}
