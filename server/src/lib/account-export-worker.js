import { gunzipSync, gzipSync } from 'node:zlib';
import supabaseAdmin from '../config/supabase.js';
import {
  EXPORT_BUCKET,
  EXPORT_KEEP_DAYS,
  EXPORT_MAX_BYTES,
  EXPORT_MAX_SECTIONS,
  EXPORT_PAGE_ROWS,
  EXPORT_PART_ROWS,
  MANIFEST_PART,
  exportFolder,
  formatAnswers,
  formatRows,
  isSectionPart,
  monthBounds,
  partName,
  planSections,
} from './account-export.js';
import { RESULT_COLUMNS, dayRunCounter, exportRecord } from './answer-export.js';
import { readPromptMap } from './answer-export-worker.js';
import { sendAccountExportReadyEmail } from './account-export-email.js';
import { logger } from './logger.js';
import { teamReach } from './access.js';

/**
 * The account exports' worker (00642, scale plan PR 20). The server's cron
 * calls runAccountExports every minute: it takes the oldest queued export
 * (claim_account_export, SKIP LOCKED) and writes it, one at a time in this
 * process.
 *
 *   - The package is a list of sections (account-export.js planSections),
 *     planned from the export and its brands; the brands are fixed when the
 *     worker first starts it (brand_ids), so a restart plans the same list.
 *   - Each section is read EXPORT_PAGE_ROWS rows at a time, by id (or a
 *     table's own order), and written as gzip parts of at most
 *     EXPORT_PART_ROWS rows under {organization_id}/account/{export_id}/.
 *     After each section the row is moved on (sections_done); a section
 *     written halfway is cleared and written again.
 *   - Every read is the export's own workspace's: the brands are read with
 *     organization_id, and every brand table with the brand's id.
 *   - The person who asked must still be the workspace's Admin, else
 *     "failed" (forbidden). Any plan, and a read-only workspace, may export
 *     (owner, 2026-12-17: taking your data is a right).
 *   - A package past EXPORT_MAX_BYTES stops as "too_large". A cancelled one
 *     stops and its parts go.
 *   - Ready: kept EXPORT_KEEP_DAYS days, and the person who asked gets an
 *     e-mail. expireAccountExports removes the parts after that.
 */

/** A worker beats at least this often; claim_account_export takes a job quiet for 10 minutes. */
const HEARTBEAT_MS = 60_000;
/** Exports taken in one tick at most. A package is long: one, then the next tick. */
const PER_TICK = 1;
const LIST_PAGE = 100;
const REMOVE_BATCH = 500;
/** Ids sent in one `in` filter. */
const IN_CHUNK = 200;

let busy = false;

/** The error kept on a failed row: a short reason, never a stack. */
export class ExportStop extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

const bucket = () => supabaseAdmin.storage.from(EXPORT_BUCKET);

async function listParts(folder) {
  const names = [];
  for (let offset = 0; ; offset += LIST_PAGE) {
    const { data, error } = await bucket().list(folder, {
      limit: LIST_PAGE,
      offset,
      sortBy: { column: 'name', order: 'asc' },
    });
    if (error) throw new Error(`list ${folder}: ${error.message}`);
    names.push(...(data ?? []).filter((e) => e?.id != null).map((e) => e.name));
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
  const { error } = await supabaseAdmin.from('account_exports').update(fields).eq('id', id);
  if (error) throw new Error(`account_exports update: ${error.message}`);
}

async function statusOf(id) {
  const { data, error } = await supabaseAdmin
    .from('account_exports')
    .select('status')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.status ?? null;
}

/** The person who asked is still the workspace's Admin. */
async function assertAllowed(job) {
  if (!job.requested_by) throw new ExportStop('forbidden');
  const { data: person, error } = await supabaseAdmin
    .from('profiles')
    .select('id, role')
    .eq('id', job.requested_by)
    .eq('organization_id', job.organization_id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (person?.role !== 'admin') throw new ExportStop('forbidden');
}

/**
 * The package's brands, the workspace's own only, by name. The first start
 * of a 'workspace' export keeps every brand's id on the row (brand_ids), so
 * a brand added later stays out of this package.
 */
export async function readBrands(job) {
  const { data, error } = await supabaseAdmin
    .from('brands')
    .select('id, name, slug, created_at')
    .eq('organization_id', job.organization_id)
    .order('name', { ascending: true })
    .order('id', { ascending: true });
  if (error) throw new Error(error.message);
  const all = data ?? [];
  const asked = Array.isArray(job.brand_ids) ? job.brand_ids : [];
  if (job.scope === 'workspace' && asked.length === 0) return all;
  const wanted = new Set(asked);
  const brands = all.filter((b) => wanted.has(b.id));
  if (brands.length === 0 && job.scope === 'brands') throw new ExportStop('not_found');
  return brands;
}

/** Rows of a query, page by page: by id after the last, or by offset with `order`. */
async function* pages(build, { order } = {}) {
  if (order) {
    for (let from = 0; ; from += EXPORT_PAGE_ROWS) {
      let q = build();
      for (const col of order) q = q.order(col, { ascending: true });
      const { data, error } = await q.range(from, from + EXPORT_PAGE_ROWS - 1);
      if (error) throw new Error(error.message);
      yield data ?? [];
      if (!data || data.length < EXPORT_PAGE_ROWS) return;
    }
  }
  let after = null;
  for (;;) {
    let q = build();
    if (after) q = q.gt('id', after);
    const { data, error } = await q.order('id', { ascending: true }).limit(EXPORT_PAGE_ROWS);
    if (error) throw new Error(error.message);
    yield data ?? [];
    if (!data || data.length < EXPORT_PAGE_ROWS) return;
    after = data[data.length - 1].id;
  }
}

/** The brand's Action Center task ids, for their steps. */
async function actionIdsOf(brandId) {
  const ids = [];
  for await (const page of pages(() =>
    supabaseAdmin.from('actions').select('id').eq('brand_id', brandId),
  )) {
    ids.push(...page.map((r) => r.id));
  }
  return ids;
}

/** Rows of `table` whose `column` is one of `ids`, a chunk of ids at a time, by id. */
async function* rowsByIds(table, columns, column, ids) {
  for (let i = 0; i < ids.length; i += IN_CHUNK) {
    const chunk = ids.slice(i, i + IN_CHUNK);
    yield* pages(() => supabaseAdmin.from(table).select(columns).in(column, chunk));
  }
}

/**
 * The team, with each person's e-mail and the brands they reach: their own
 * and their team's (00672).
 */
async function* memberRows(job, brands) {
  const names = new Map(brands.map((b) => [b.id, b.name]));
  const [{ data: grants, error: grantError }, teams] = await Promise.all([
    supabaseAdmin
      .from('member_brands')
      .select('user_id, brand_id')
      .eq('organization_id', job.organization_id),
    teamReach(job.organization_id),
  ]);
  if (grantError) throw new Error(grantError.message);
  const granted = new Map();
  const grant = (userId, brandId) => {
    if (!granted.has(userId)) granted.set(userId, new Set());
    if (names.has(brandId)) granted.get(userId).add(names.get(brandId));
  };
  for (const g of grants ?? []) grant(g.user_id, g.brand_id);
  for (const [userId, team] of teams) for (const brandId of team.brandIds) grant(userId, brandId);
  for await (const page of pages(() =>
    supabaseAdmin
      .from('profiles')
      .select('id, full_name, role, brand_scope, created_at')
      .eq('organization_id', job.organization_id),
  )) {
    const rows = [];
    for (const p of page) {
      const { data } = await supabaseAdmin.auth.admin.getUserById(p.id);
      rows.push({
        ...p,
        email: data?.user?.email ?? '',
        brands:
          p.role === 'admin' || p.brand_scope !== 'selected' || teams.get(p.id)?.all
            ? 'All brands'
            : [...(granted.get(p.id) ?? [])].sort().join(', '),
      });
    }
    yield rows;
  }
}

/** A month of a brand's answers, oldest first, keyed on (created_at, id). */
async function* answerPages(brandId, month) {
  const { start, end } = monthBounds(month);
  let after = null;
  for (;;) {
    let q = supabaseAdmin
      .from('prompt_results')
      .select(RESULT_COLUMNS)
      .eq('brand_id', brandId)
      .gte('created_at', start)
      .lt('created_at', end);
    if (after) {
      q = q.or(
        `created_at.gt."${after.created_at}",and(created_at.eq."${after.created_at}",id.gt.${after.id})`,
      );
    }
    const { data, error } = await q
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(EXPORT_PAGE_ROWS);
    if (error) throw new Error(`prompt_results ${month}: ${error.message}`);
    yield data ?? [];
    if (!data || data.length < EXPORT_PAGE_ROWS) return;
    after = data[data.length - 1];
  }
}

/**
 * A section's rows, page by page, as the text lines' source. Only the
 * section's own columns are asked for.
 */
async function* sectionPages(job, section, { brands, cache }) {
  const cols = (list) => list.join(', ');
  switch (section.kind) {
    case 'organization':
      yield* pages(() =>
        supabaseAdmin
          .from('organizations')
          .select(cols(section.columns))
          .eq('id', job.organization_id),
      );
      return;
    case 'members':
      yield* memberRows(job, brands);
      return;
    case 'brand':
      yield* pages(() =>
        supabaseAdmin
          .from('brands')
          .select(cols(section.columns))
          .eq('id', section.brandId)
          .eq('organization_id', job.organization_id),
      );
      return;
    case 'prompts': {
      const prompts = await cache.prompts(section.brandId);
      const ids = [...prompts.keys()];
      for await (const page of rowsByIds(
        'prompts',
        cols(section.columns.filter((c) => c !== 'topic')),
        'id',
        ids,
      )) {
        yield page.map((p) => ({ ...p, topic: prompts.get(p.id)?.topic ?? '' }));
      }
      return;
    }
    case 'promptChild':
      yield* rowsByIds(section.table, cols(section.columns), 'prompt_id', [
        ...(await cache.prompts(section.brandId)).keys(),
      ]);
      return;
    case 'actionTasks':
      yield* rowsByIds(
        'action_tasks',
        cols(section.columns),
        'action_id',
        await actionIdsOf(section.brandId),
      );
      return;
    case 'answers': {
      const prompts = await cache.prompts(section.brandId);
      // A day's runs are counted as the answer export counts them (dayRunCounter).
      let day = null;
      let runOf = dayRunCounter();
      for await (const page of answerPages(section.brandId, section.month)) {
        yield page.map((row) => {
          const d = String(row.created_at).slice(0, 10);
          if (d !== day) {
            day = d;
            runOf = dayRunCounter();
          }
          return exportRecord(row, prompts.get(row.prompt_id), runOf(row));
        });
      }
      return;
    }
    case 'table': {
      // The scope column is the export's own (the workspace) or the section's brand.
      const scope =
        section.scopeColumn === 'organization_id' ? job.organization_id : section.brandId;
      yield* pages(
        () =>
          supabaseAdmin
            .from(section.table)
            .select(cols(section.columns))
            .eq(section.scopeColumn, scope),
        { order: section.order },
      );
      return;
    }
    default:
      throw new Error(`unknown section kind ${section.kind}`);
  }
}

/**
 * Write one section: its parts, and how many rows and bytes they hold.
 * `beat` is called between pages, to keep the job's heartbeat.
 */
export async function writeSection(job, index, section, { brands, cache, beat = async () => {} }) {
  const folder = exportFolder(job);
  let rows = 0;
  let bytes = 0;
  let part = 0;
  let pending = [];
  const text = (list) =>
    section.kind === 'answers' ? formatAnswers(list, section.format) : formatRows(list, section);
  const flush = async () => {
    if (pending.length === 0) return;
    bytes += await uploadPart(folder, partName(index, part), text(pending));
    rows += pending.length;
    part += 1;
    pending = [];
  };
  for await (const page of sectionPages(job, section, { brands, cache })) {
    for (const row of page) {
      pending.push(row);
      if (pending.length >= EXPORT_PART_ROWS) await flush();
    }
    await beat();
  }
  await flush();
  return { rows, bytes };
}

/** The brand prompts read once a run, for the sections that need them. */
function promptCache() {
  const maps = new Map();
  return {
    prompts: async (brandId) => {
      if (!maps.has(brandId)) maps.set(brandId, await readPromptMap(brandId));
      return maps.get(brandId);
    },
  };
}

/** The manifest: the package's brands and sections, as planned when it started. */
export async function readManifest(job) {
  const { data, error } = await bucket().download(`${exportFolder(job)}/${MANIFEST_PART}`);
  if (error || !data) return null;
  try {
    const manifest = JSON.parse(gunzipSync(Buffer.from(await data.arrayBuffer())).toString('utf8'));
    return Array.isArray(manifest?.sections) && Array.isArray(manifest?.brands) ? manifest : null;
  } catch {
    return null;
  }
}

/** Write one export from where it stopped to ready. */
export async function processExport(job, { now = () => new Date() } = {}) {
  const folder = exportFolder(job);
  await assertAllowed(job);

  let rowCount = Number(job.row_count) || 0;
  let byteSize = Number(job.byte_size) || 0;
  let lastBeat = Date.now();
  const beat = async () => {
    if (Date.now() - lastBeat < HEARTBEAT_MS) return;
    lastBeat = Date.now();
    await update(job.id, { heartbeat_at: now().toISOString() });
  };

  // A restart goes on with the sections planned at the start (a brand
  // deleted since keeps its place, and its files come out empty).
  let done = Number(job.sections_done) || 0;
  let manifest = done > 0 ? await readManifest(job) : null;
  if (!manifest) done = 0;
  const existing = await listParts(folder);
  if (done === 0) {
    // A fresh start (or one that stopped before its first section): nothing kept.
    if (existing.length > 0) await removeParts(folder, existing);
    rowCount = 0;
    byteSize = 0;
    const brands = await readBrands(job);
    if (job.scope === 'workspace' && (job.brand_ids ?? []).length === 0) {
      job = { ...job, brand_ids: brands.map((b) => b.id) };
      await update(job.id, { brand_ids: job.brand_ids });
    }
    manifest = { brands, sections: planSections(job, brands) };
    if (manifest.sections.length > EXPORT_MAX_SECTIONS) throw new ExportStop('too_large');
    await uploadPart(folder, MANIFEST_PART, JSON.stringify(manifest));
  } else {
    const halfDone = existing.filter((n) => isSectionPart(n, done));
    if (halfDone.length > 0) await removeParts(folder, halfDone);
  }
  const { brands, sections } = manifest;
  done = Math.min(done, sections.length);
  await update(job.id, { sections_total: sections.length, sections_done: done });

  const cache = promptCache();
  for (let i = done; i < sections.length; i += 1) {
    if ((await statusOf(job.id)) !== 'running') throw new ExportStop('cancelled');
    const { rows, bytes } = await writeSection(job, i, sections[i], { brands, cache, beat });
    rowCount += rows;
    byteSize += bytes;
    if (byteSize > EXPORT_MAX_BYTES) throw new ExportStop('too_large');
    lastBeat = Date.now();
    await update(job.id, {
      sections_done: i + 1,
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
    sections_total: sections.length,
    row_count: rowCount,
    byte_size: byteSize,
    ready_at: readyAt.toISOString(),
    expires_at: expiresAt.toISOString(),
  };
}

async function failExport(job, err) {
  const reason = err instanceof ExportStop ? err.reason : 'error';
  const folder = exportFolder(job);
  if (reason === 'cancelled' || reason === 'too_large' || reason === 'forbidden') {
    // Nothing of it is downloaded: its parts go now.
    try {
      await removeParts(folder, await listParts(folder));
    } catch (removeErr) {
      logger.warn({ err: removeErr, exportId: job.id }, '[account-export] could not remove parts');
    }
    if (reason === 'cancelled') return;
  }
  if (reason === 'error') logger.error({ err, exportId: job.id }, '[account-export] export failed');
  else logger.info({ exportId: job.id, reason }, '[account-export] export stopped');
  try {
    await update(job.id, {
      status: 'failed',
      error: reason,
      heartbeat_at: null,
      ...(reason === 'error' ? {} : { byte_size: 0 }),
    });
  } catch (updateErr) {
    logger.error(
      { err: updateErr, exportId: job.id },
      '[account-export] could not mark the export failed',
    );
  }
}

/**
 * The cron's tick: take the next export while none of this process's is
 * running. Never throws.
 */
export async function runAccountExports({ perTick = PER_TICK } = {}) {
  if (busy) return { ran: 0, busy: true };
  busy = true;
  let ran = 0;
  try {
    for (; ran < perTick; ) {
      const { data, error } = await supabaseAdmin.rpc('claim_account_export');
      if (error) {
        logger.error({ err: error }, '[account-export] claim failed');
        break;
      }
      const job = Array.isArray(data) ? data[0] : data;
      if (!job?.id) break;
      ran += 1;
      try {
        const ready = await processExport(job);
        await sendAccountExportReadyEmail(ready).catch((err) =>
          logger.warn({ err, exportId: job.id }, '[account-export] ready e-mail failed'),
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
 * Hourly: ready packages past their days lose their parts and read
 * "expired"; failed ones older than that lose theirs too. Never throws.
 */
export async function expireAccountExports({ now = new Date() } = {}) {
  let expired = 0;
  try {
    const { data, error } = await supabaseAdmin
      .from('account_exports')
      .select('id, organization_id, status')
      .eq('status', 'ready')
      .lt('expires_at', now.toISOString())
      .limit(100);
    if (error) throw new Error(error.message);
    const cutoff = new Date(now.getTime() - EXPORT_KEEP_DAYS * 86_400_000).toISOString();
    const { data: ended, error: endedError } = await supabaseAdmin
      .from('account_exports')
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
    logger.error({ err }, '[account-export] expiry sweep failed');
  }
  return { expired };
}

/** The parts of a ready export, for the download (account-exports route). */
export async function readyParts(job) {
  return listParts(exportFolder(job));
}
