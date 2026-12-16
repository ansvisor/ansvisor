import { gzipSync } from 'node:zlib';
import supabaseAdmin from '../config/supabase.js';
import { getPlan, hasFeature, isSubscriptionActive } from '../config/plans.js';
import {
  EXPORT_BUCKET,
  EXPORT_KEEP_DAYS,
  EXPORT_PAGE_ROWS,
  EXPORT_PART_ROWS,
  HEADER_PART,
  RESULT_COLUMNS,
  csvHeaderLine,
  dayBounds,
  dayPartName,
  exportDays,
  dayRunCounter,
  exportFolder,
  exportRecord,
  formatRecords,
  isDayPart,
} from './answer-export.js';
import { sendAnswerExportReadyEmail } from './answer-export-email.js';
import { logger } from './logger.js';
import { STAGE_INTENTS } from './opportunity-stage.js';
import { applyPlanOverrides } from './plan-guard.js';

/**
 * The answer exports' worker (00633, scale plan PR 9). The server's cron
 * calls runAnswerExports every minute: it takes the oldest queued export
 * (claim_answer_export, SKIP LOCKED) and writes it, one at a time in this
 * process, so a month of a 10,000-prompt brand never runs beside another
 * and the database reads stay small.
 *
 *   - Read day by day (UTC), EXPORT_PAGE_ROWS answers at a time, keyed on
 *     (created_at, id) over the brand's (brand_id, created_at) index. The
 *     Shopping answers stay out, as in Visibility.
 *   - Written as gzip parts of at most EXPORT_PART_ROWS answers, in the
 *     private bucket under {organization_id}/{export_id}/. A CSV's header is
 *     a part of its own. After each day the row is moved on (days_done), so
 *     a restart goes on from the next day; a day written halfway is cleared
 *     and written again.
 *   - The brand and organization are the row's own, never a caller's id.
 *   - A workspace whose plan lost the export, or whose subscription ended,
 *     gets "failed" with why. A cancelled export stops and its parts go.
 *   - Ready: kept EXPORT_KEEP_DAYS days, and the person who asked gets an
 *     e-mail. expireAnswerExports removes the parts after that.
 */

/** A worker beats at least this often; claim_answer_export takes a job quiet for 10 minutes. */
const HEARTBEAT_MS = 60_000;
/** Exports taken in one tick at most; the next tick takes the rest. */
const PER_TICK = 3;
/** Entries a storage listing returns per page. */
const LIST_PAGE = 100;
/** Paths one remove call takes. */
const REMOVE_BATCH = 500;

let busy = false;

/** The error kept on a failed row: a short reason, never a stack. */
export class ExportStop extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

const bucket = () => supabaseAdmin.storage.from(EXPORT_BUCKET);

/** Every file name in a folder, by name. */
async function listParts(folder) {
  const names = [];
  for (let offset = 0; ; offset += LIST_PAGE) {
    const { data, error } = await bucket().list(folder, {
      limit: LIST_PAGE,
      offset,
      sortBy: { column: 'name', order: 'asc' },
    });
    if (error) throw new Error(`list ${folder}: ${error.message}`);
    const page = (data ?? []).filter((e) => e?.id != null).map((e) => e.name);
    names.push(...page);
    if ((data ?? []).length < LIST_PAGE) return names;
  }
}

async function removeParts(folder, names) {
  for (let i = 0; i < names.length; i += REMOVE_BATCH) {
    const paths = names.slice(i, i + REMOVE_BATCH).map((n) => `${folder}/${n}`);
    const { error } = await bucket().remove(paths);
    if (error) throw new Error(`remove ${folder}: ${error.message}`);
  }
}

async function uploadPart(folder, name, text) {
  const body = gzipSync(Buffer.from(text, 'utf8'));
  const { error } = await bucket().upload(`${folder}/${name}`, body, {
    contentType: 'application/gzip',
    upsert: true,
  });
  if (error) throw new Error(`upload ${name}: ${error.message}`);
  return body.length;
}

async function update(id, fields) {
  const { error } = await supabaseAdmin.from('answer_exports').update(fields).eq('id', id);
  if (error) throw new Error(`answer_exports update: ${error.message}`);
}

async function statusOf(id) {
  const { data, error } = await supabaseAdmin
    .from('answer_exports')
    .select('status')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.status ?? null;
}

/** The workspace may still export: its plan has the feature and its subscription is on. */
async function assertAllowed(job) {
  const { data: org, error } = await supabaseAdmin
    .from('organizations')
    .select('plan, plan_overrides, subscription_status')
    .eq('id', job.organization_id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!org) throw new ExportStop('not_found');
  if (!hasFeature(applyPlanOverrides(getPlan(org.plan), org), 'answer_export')) {
    throw new ExportStop('plan');
  }
  if (!isSubscriptionActive(org.subscription_status)) throw new ExportStop('subscription');
  const { data: brand, error: brandError } = await supabaseAdmin
    .from('brands')
    .select('id')
    .eq('id', job.brand_id)
    .eq('organization_id', job.organization_id)
    .maybeSingle();
  if (brandError) throw new Error(brandError.message);
  if (!brand) throw new ExportStop('not_found');
}

/** The brand's prompts (paused ones too: their answers in the range are still answers): id → text, topic. */
export async function readPromptMap(brandId) {
  const { data: sets, error } = await supabaseAdmin
    .from('prompt_sets')
    .select('id')
    .eq('brand_id', brandId);
  if (error) throw new Error(error.message);
  const setIds = (sets ?? []).map((s) => s.id);
  const prompts = new Map();
  if (setIds.length === 0) return prompts;

  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error: e } = await supabaseAdmin
      .from('prompts')
      .select('id, text, category, topic_id')
      .in('prompt_set_id', setIds)
      .order('id', { ascending: true })
      .range(from, from + 999);
    if (e) throw new Error(e.message);
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }

  const topicIds = [...new Set(rows.map((p) => p.topic_id).filter(Boolean))];
  const topics = new Map();
  for (let i = 0; i < topicIds.length; i += 200) {
    const { data, error: e } = await supabaseAdmin
      .from('topics')
      .select('id, name')
      .in('id', topicIds.slice(i, i + 200));
    if (e) throw new Error(e.message);
    for (const t of data ?? []) topics.set(t.id, t.name);
  }
  for (const p of rows) {
    prompts.set(p.id, {
      text: p.text ?? '',
      topicId: p.topic_id ?? null,
      topic: (p.topic_id && topics.get(p.topic_id)) || p.category || '',
    });
  }
  return prompts;
}

/**
 * Which prompts' answers the export keeps: null for all, else a set (a
 * topic, a funnel stage, or both, as Visibility's filters).
 */
export async function promptFilter(job, prompts) {
  const { topicId, stage } = job.filters ?? {};
  let keep = null;
  if (topicId) {
    keep = new Set([...prompts].filter(([, p]) => p.topicId === topicId).map(([id]) => id));
  }
  if (stage && STAGE_INTENTS[stage]) {
    const { data, error } = await supabaseAdmin.rpc('insights_prompt_filter', {
      p_brand_id: job.brand_id,
      p_topic_id: topicId ?? null,
      p_intents: STAGE_INTENTS[stage],
    });
    if (error) throw new Error(error.message);
    const staged = new Set(data ?? []);
    keep = keep ? new Set([...keep].filter((id) => staged.has(id))) : staged;
  }
  return keep;
}

/** One page of a day's answers after `after` ({ created_at, id }), oldest first. */
async function readPage(job, day, after) {
  const { start, end } = dayBounds(day);
  let query = supabaseAdmin
    .from('prompt_results')
    .select(RESULT_COLUMNS)
    .eq('brand_id', job.brand_id)
    .neq('platform', 'chatgpt-shopping')
    .gte('created_at', start)
    .lt('created_at', end);
  const { model, region } = job.filters ?? {};
  if (model) {
    const list = model
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    query = list.length > 1 ? query.in('model_used', list) : query.eq('model_used', list[0]);
  }
  if (region) query = query.eq('region', region);
  if (after) {
    query = query.or(
      `created_at.gt."${after.created_at}",and(created_at.eq."${after.created_at}",id.gt.${after.id})`,
    );
  }
  const { data, error } = await query
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(EXPORT_PAGE_ROWS);
  if (error) throw new Error(`prompt_results ${day}: ${error.message}`);
  return data ?? [];
}

/**
 * Write one day: its parts, and how many answers and bytes they hold.
 * `beat` is called between pages, to keep the job's heartbeat.
 */
export async function writeDay(job, day, { prompts, keep, beat = async () => {} }) {
  const folder = exportFolder(job);
  let rows = 0;
  let bytes = 0;
  let part = 0;
  let pending = [];
  const flush = async () => {
    if (pending.length === 0) return;
    bytes += await uploadPart(folder, dayPartName(day, part), formatRecords(pending, job.format));
    rows += pending.length;
    part += 1;
    pending = [];
  };

  // Every answer of the day is counted, kept or not: its run is the day's.
  const runOf = dayRunCounter();
  let after = null;
  for (;;) {
    const page = await readPage(job, day, after);
    for (const row of page) {
      const run = runOf(row);
      if (keep && !keep.has(row.prompt_id)) continue;
      pending.push(exportRecord(row, prompts.get(row.prompt_id), run));
      if (pending.length >= EXPORT_PART_ROWS) await flush();
    }
    if (page.length < EXPORT_PAGE_ROWS) break;
    after = page[page.length - 1];
    await beat();
  }
  await flush();
  return { rows, bytes };
}

/** Write one export from where it stopped to ready. */
export async function processExport(job, { now = () => new Date() } = {}) {
  const folder = exportFolder(job);
  await assertAllowed(job);
  const prompts = await readPromptMap(job.brand_id);
  const keep = await promptFilter(job, prompts);

  let rowCount = Number(job.row_count) || 0;
  let byteSize = Number(job.byte_size) || 0;
  let lastBeat = Date.now();
  const beat = async () => {
    if (Date.now() - lastBeat < HEARTBEAT_MS) return;
    lastBeat = Date.now();
    await update(job.id, { heartbeat_at: now().toISOString() });
  };

  const days = exportDays(job.day_from, job.day_to);
  const done = Math.min(Number(job.days_done) || 0, days.length);
  const existing = await listParts(folder);

  if (done === 0) {
    // A fresh start (or one that stopped before its first day): nothing kept.
    if (existing.length > 0) await removeParts(folder, existing);
    rowCount = 0;
    byteSize = 0;
    if (job.format === 'csv') byteSize += await uploadPart(folder, HEADER_PART, csvHeaderLine());
  } else {
    // The day it stopped in may have parts already: written again below.
    const halfDone = existing.filter((n) => isDayPart(n, days[done]));
    if (halfDone.length > 0) await removeParts(folder, halfDone);
  }

  for (let i = done; i < days.length; i += 1) {
    if ((await statusOf(job.id)) !== 'running') throw new ExportStop('cancelled');
    const { rows, bytes } = await writeDay(job, days[i], { prompts, keep, beat });
    rowCount += rows;
    byteSize += bytes;
    lastBeat = Date.now();
    await update(job.id, {
      days_done: i + 1,
      row_count: rowCount,
      byte_size: byteSize,
      heartbeat_at: now().toISOString(),
    });
  }

  const readyAt = now();
  const expiresAt = new Date(readyAt.getTime() + EXPORT_KEEP_DAYS * 86_400_000);
  await update(job.id, {
    status: 'ready',
    ready_at: readyAt.toISOString(),
    expires_at: expiresAt.toISOString(),
    heartbeat_at: readyAt.toISOString(),
    error: null,
  });
  return {
    ...job,
    status: 'ready',
    row_count: rowCount,
    byte_size: byteSize,
    expires_at: expiresAt.toISOString(),
  };
}

async function failExport(job, err) {
  const reason = err instanceof ExportStop ? err.reason : 'error';
  if (reason === 'cancelled') {
    // The person cancelled it: its parts go; the row stays cancelled.
    try {
      await removeParts(exportFolder(job), await listParts(exportFolder(job)));
    } catch (removeErr) {
      logger.warn(
        { err: removeErr, exportId: job.id },
        '[answer-export] could not remove a cancelled export',
      );
    }
    return;
  }
  if (reason === 'error') logger.error({ err, exportId: job.id }, '[answer-export] export failed');
  else logger.info({ exportId: job.id, reason }, '[answer-export] export stopped');
  try {
    await update(job.id, { status: 'failed', error: reason, heartbeat_at: null });
  } catch (updateErr) {
    logger.error(
      { err: updateErr, exportId: job.id },
      '[answer-export] could not mark the export failed',
    );
  }
}

/**
 * The cron's tick: take the next exports, one at a time, while none of this
 * process's is running. Never throws.
 */
export async function runAnswerExports({ perTick = PER_TICK } = {}) {
  if (busy) return { ran: 0, busy: true };
  busy = true;
  let ran = 0;
  try {
    for (; ran < perTick; ) {
      const { data, error } = await supabaseAdmin.rpc('claim_answer_export');
      if (error) {
        logger.error({ err: error }, '[answer-export] claim failed');
        break;
      }
      const job = Array.isArray(data) ? data[0] : data;
      if (!job?.id) break;
      ran += 1;
      try {
        const ready = await processExport(job);
        await sendAnswerExportReadyEmail(ready).catch((err) =>
          logger.warn({ err, exportId: job.id }, '[answer-export] ready e-mail failed'),
        );
      } catch (err) {
        await failExport(job, err);
      }
    }
  } finally {
    busy = false;
  }
  return { ran, busy: false };
}

/**
 * Hourly: ready files past their days lose their parts and read "expired";
 * failed and cancelled ones older than that lose theirs too. Never throws.
 */
export async function expireAnswerExports({ now = new Date() } = {}) {
  let expired = 0;
  try {
    const { data, error } = await supabaseAdmin
      .from('answer_exports')
      .select('id, organization_id, status')
      .eq('status', 'ready')
      .lt('expires_at', now.toISOString())
      .limit(100);
    if (error) throw new Error(error.message);
    const cutoff = new Date(now.getTime() - EXPORT_KEEP_DAYS * 86_400_000).toISOString();
    const { data: ended, error: endedError } = await supabaseAdmin
      .from('answer_exports')
      .select('id, organization_id, status')
      .in('status', ['failed', 'cancelled'])
      .gt('byte_size', 0)
      .lt('created_at', cutoff)
      .limit(100);
    if (endedError) throw new Error(endedError.message);

    for (const job of [...(data ?? []), ...(ended ?? [])]) {
      const folder = exportFolder(job);
      await removeParts(folder, await listParts(folder));
      await update(
        job.id,
        job.status === 'ready' ? { status: 'expired', byte_size: 0 } : { byte_size: 0 },
      );
      expired += 1;
    }
  } catch (err) {
    logger.error({ err }, '[answer-export] expiry sweep failed');
  }
  return { expired };
}

/** The parts of a ready export, for the download (answer-exports route). */
export async function readyParts(job) {
  return listParts(exportFolder(job));
}
