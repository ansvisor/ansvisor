/**
 * Warehouse exports straight into the customer's BigQuery dataset (00690,
 * Enterprise). The customer creates a dataset, gives our service account
 * (the one bucket-gcs.js signs in with, WAREHOUSE_EXPORT_GCS_KEY) BigQuery
 * Data Editor on it, and labels it `ansvisor_workspace` = the workspace's
 * id. We create two tables in it, `answers` and `summary`, partitioned by
 * day and clustered by brand, and every morning load each brand's day: the
 * same records as the bucket files (warehouse-export.js answerRecord and
 * summaryCounter).
 *
 *   - Ownership: every workspace grants the same service account, so a
 *     dataset is written to only when it carries this workspace's label.
 *     Data Editor may not change a dataset's labels (only its owner may),
 *     so the label proves the dataset is the workspace's. A dataset with
 *     another label, or none, is refused: 'dataset_not_verified'.
 *   - Idempotent per brand and day: the brand's rows of that day are
 *     deleted, then loaded again (load jobs, WRITE_APPEND). A day written
 *     twice holds its rows once.
 *   - Jobs (the delete and the loads) run in our own project
 *     (WAREHOUSE_EXPORT_BQ_JOB_PROJECT, or the key's own project), where
 *     our service account has BigQuery Job User; the customer's grant is on
 *     the dataset only.
 *   - New columns are only ever added at the end of a table, or of a
 *     record's fields (tables.patch), never changed or removed.
 *
 * Plain HTTPS with the hand-made Google sign-in of bucket-gcs.js, no SDK.
 */

import { randomUUID } from 'node:crypto';
import { clearGcsToken, gcsToken, ownGcsKey } from './bucket-gcs.js';
import { BucketError } from './bucket-s3.js';
import {
  BQ_PROJECT as PROJECT,
  PAGE_ROWS,
  answerRecord,
  dayRunCounter,
  summaryCounter,
} from './warehouse-export.js';

export const BQ_SCOPE = 'https://www.googleapis.com/auth/bigquery';
const API = 'https://bigquery.googleapis.com/bigquery/v2';
const UPLOAD = 'https://bigquery.googleapis.com/upload/bigquery/v2';
const TIMEOUT_MS = 120_000;

/** The label a dataset carries to be the workspace's: its value is the workspace's id. */
export const WORKSPACE_LABEL = 'ansvisor_workspace';
/** A load job takes at most this many bytes of NDJSON; a bigger day loads in parts. */
export const LOAD_PART_BYTES = 32 * 1024 * 1024;
/** How long a job is waited for before the day counts as failed (it is written again later). */
export const JOB_WAIT_MS = 10 * 60_000;
const JOB_POLL_MS = 2_000;

export const ANSWERS_TABLE = 'answers';
export const SUMMARY_TABLE = 'summary';

/**
 * The answers table's columns, in the bucket files' order; new ones only
 * ever go at the end.
 */
export const ANSWERS_SCHEMA = [
  { name: 'id', type: 'STRING', mode: 'REQUIRED' },
  { name: 'day', type: 'DATE', mode: 'REQUIRED' },
  { name: 'created_at', type: 'TIMESTAMP' },
  { name: 'brand_id', type: 'STRING', mode: 'REQUIRED' },
  { name: 'brand', type: 'STRING' },
  { name: 'prompt_id', type: 'STRING' },
  { name: 'prompt', type: 'STRING' },
  { name: 'topic', type: 'STRING' },
  { name: 'platform', type: 'STRING' },
  { name: 'model', type: 'STRING' },
  { name: 'region', type: 'STRING' },
  { name: 'run', type: 'INT64' },
  { name: 'mentioned', type: 'BOOL' },
  { name: 'mention_count', type: 'INT64' },
  { name: 'position', type: 'INT64' },
  { name: 'brands_named', type: 'INT64' },
  { name: 'citation_count', type: 'INT64' },
  { name: 'citation_position', type: 'INT64' },
  { name: 'visibility_score', type: 'FLOAT64' },
  { name: 'sentiment', type: 'STRING' },
  {
    name: 'competitors',
    type: 'RECORD',
    mode: 'REPEATED',
    fields: [
      { name: 'competitor_id', type: 'STRING' },
      { name: 'name', type: 'STRING' },
      { name: 'mention_count', type: 'INT64' },
      { name: 'citation_count', type: 'INT64' },
      { name: 'position', type: 'INT64' },
      // 00688: how the answer treats it; null when the analysis didn't read it.
      { name: 'sentiment', type: 'STRING' },
      { name: 'sentiment_reason', type: 'STRING' },
    ],
  },
  {
    name: 'citations',
    type: 'RECORD',
    mode: 'REPEATED',
    fields: [
      { name: 'position', type: 'INT64' },
      { name: 'url', type: 'STRING' },
      { name: 'title', type: 'STRING' },
    ],
  },
  { name: 'response', type: 'STRING' },
  {
    name: 'fan_outs',
    type: 'RECORD',
    mode: 'REPEATED',
    fields: [
      { name: 'query', type: 'STRING' },
      { name: 'engine', type: 'STRING' },
      { name: 'source_platform', type: 'STRING' },
    ],
  },
  { name: 'follow_up_questions', type: 'STRING', mode: 'REPEATED' },
];

/** The summary table's columns (warehouse-export.js SUMMARY_CSV_HEADERS). */
export const SUMMARY_SCHEMA = [
  { name: 'day', type: 'DATE', mode: 'REQUIRED' },
  { name: 'brand_id', type: 'STRING', mode: 'REQUIRED' },
  { name: 'brand', type: 'STRING' },
  { name: 'platform', type: 'STRING' },
  { name: 'answers', type: 'INT64' },
  { name: 'prompts', type: 'INT64' },
  { name: 'mention_rate', type: 'FLOAT64' },
  { name: 'citation_rate', type: 'FLOAT64' },
  { name: 'share_of_voice', type: 'FLOAT64' },
  { name: 'avg_position', type: 'FLOAT64' },
  { name: 'avg_visibility_score', type: 'FLOAT64' },
  { name: 'positive', type: 'INT64' },
  { name: 'neutral', type: 'INT64' },
  { name: 'negative', type: 'INT64' },
  { name: 'avg_citation_position', type: 'FLOAT64' },
];

const TABLES = [
  {
    id: ANSWERS_TABLE,
    schema: ANSWERS_SCHEMA,
    description: 'Ansvisor: every tracked AI answer, one row each, per brand and day.',
  },
  {
    id: SUMMARY_TABLE,
    schema: SUMMARY_SCHEMA,
    description: "Ansvisor: each brand's day per AI platform, and for all of them ('all').",
  },
];

/**
 * The project our jobs run in: WAREHOUSE_EXPORT_BQ_JOB_PROJECT, or our
 * service account's own. Null when this server has neither.
 */
export function jobProjectOf(env = process.env) {
  const own = env.WAREHOUSE_EXPORT_BQ_JOB_PROJECT?.trim();
  if (own) return PROJECT.test(own) ? own : null;
  const projectId = ownGcsKey(env)?.projectId;
  return projectId && PROJECT.test(projectId) ? projectId : null;
}

/** Whether this server can write to BigQuery: our key and a project for jobs. */
export const bigQueryReady = (env = process.env) => !!ownGcsKey(env) && !!jobProjectOf(env);

/** The dataset in the Google Cloud console, as the panel links to it. */
export const datasetUrl = ({ project, dataset }) =>
  `https://console.cloud.google.com/bigquery?project=${encodeURIComponent(project)}` +
  `&ws=!1m4!1m3!3m2!1s${encodeURIComponent(project)}!2s${encodeURIComponent(dataset)}`;

/** The dataset as a table reference's first two parts. */
const tablePath = (conn, tableId) =>
  `/projects/${encodeURIComponent(conn.project)}/datasets/${encodeURIComponent(conn.dataset)}` +
  `/tables/${encodeURIComponent(tableId)}`;

/** An error BigQuery gave, as one short line, for logs only. */
const detailOf = (status, body) => {
  const reason = body?.error?.errors?.[0]?.reason ?? '';
  return `${status}${reason ? ` ${reason}` : ''}`;
};

/**
 * One call to BigQuery's API with our service account. Returns the JSON
 * body and the response. Throws BucketError: 'unreachable' when the call
 * doesn't get through, 'server_credentials' on our own sign-in. Other
 * failures are the caller's to map (`onError`).
 */
async function bqCall(url, init, deps, onError) {
  const { fetchImpl = fetch } = deps;
  const token = await gcsToken({ ...deps, scope: BQ_SCOPE });
  let res;
  try {
    res = await fetchImpl(url, {
      ...init,
      headers: { authorization: `Bearer ${token}`, ...init.headers },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new BucketError('unreachable', err?.message);
  }
  const body = await res.json().catch(() => ({}));
  if (res.ok) return { body, res };
  if (res.status === 401) {
    clearGcsToken();
    throw new BucketError('server_credentials', detailOf(res.status, body));
  }
  const handled = onError?.(res.status, body);
  if (handled) throw handled;
  throw new BucketError('write_failed', detailOf(res.status, body));
}

/** A dataset or table the customer's grant doesn't reach. */
const accessError = (status, body) => {
  if (status === 404) return new BucketError('dataset_not_found', detailOf(status, body));
  if (status === 403) return new BucketError('write_denied', detailOf(status, body));
  return null;
};

/** The dataset's location and labels; throws 'dataset_not_found' or 'write_denied'. */
export async function getDataset(conn, deps = {}) {
  const url = `${API}/projects/${encodeURIComponent(conn.project)}/datasets/${encodeURIComponent(conn.dataset)}`;
  const { body } = await bqCall(url, { method: 'GET' }, deps, accessError);
  return {
    location: typeof body.location === 'string' ? body.location : 'US',
    labels: body.labels ?? {},
  };
}

/** Whether a dataset's labels name this workspace (label values are lower case). */
export const datasetIsWorkspaces = (labels, organizationId) =>
  typeof labels?.[WORKSPACE_LABEL] === 'string' &&
  labels[WORKSPACE_LABEL] === String(organizationId).toLowerCase();

/**
 * The table's fields with the ones it lacks added at the end, a record's
 * own fields too (the competitors' sentiment, 00688), every field it has
 * kept as it is. Null when nothing is missing.
 */
export function withMissingFields(have, want) {
  let changed = false;
  const fields = have.map((field) => {
    const wanted = want.find((f) => f.name === field.name);
    if (field.type !== 'RECORD' || !wanted?.fields) return field;
    const inner = withMissingFields(field.fields ?? [], wanted.fields);
    if (!inner) return field;
    changed = true;
    return { ...field, fields: inner };
  });
  const names = new Set(have.map((f) => f.name));
  const missing = want.filter((f) => !names.has(f.name));
  return changed || missing.length ? [...fields, ...missing] : null;
}

/**
 * Create a table when it's missing, or add the columns it lacks at its end.
 * Partitioned by day and clustered by brand, so a brand's day is read (and
 * deleted) without the rest.
 */
export async function ensureTable(conn, table, deps = {}) {
  const url = `${API}${tablePath(conn, table.id)}`;
  let existing = null;
  try {
    ({ body: existing } = await bqCall(url, { method: 'GET' }, deps, (status, body) =>
      status === 404
        ? Object.assign(new Error('missing'), { missing: true })
        : accessError(status, body),
    ));
  } catch (err) {
    if (!err?.missing) throw err;
  }
  if (!existing) {
    const created = {
      tableReference: { projectId: conn.project, datasetId: conn.dataset, tableId: table.id },
      description: table.description,
      schema: { fields: table.schema },
      timePartitioning: { type: 'DAY', field: 'day' },
      clustering: { fields: ['brand_id', 'platform'] },
    };
    try {
      await bqCall(
        `${API}/projects/${encodeURIComponent(conn.project)}/datasets/${encodeURIComponent(conn.dataset)}/tables`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(created),
        },
        deps,
        (status, body) =>
          status === 409
            ? Object.assign(new Error('exists'), { exists: true })
            : accessError(status, body),
      );
    } catch (err) {
      // Made by another server meanwhile: as good.
      if (!err?.exists) throw err;
    }
    return;
  }
  const fields = withMissingFields(existing.schema?.fields ?? [], table.schema);
  if (!fields) return;
  await bqCall(
    url,
    {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ schema: { fields } }),
    },
    deps,
    accessError,
  );
}

/**
 * Get the dataset ready for a pass, before its first write: it must be
 * there, carry the workspace's label, and have both tables. Returns its
 * location, where the jobs run.
 */
export async function prepareDataset(conn, organizationId, deps = {}) {
  if (!jobProjectOf(deps.env)) throw new BucketError('not_configured');
  const { location, labels } = await getDataset(conn, deps);
  if (!datasetIsWorkspaces(labels, organizationId)) throw new BucketError('dataset_not_verified');
  for (const table of TABLES) await ensureTable(conn, table, deps);
  return { location };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A job's failure as a code: no access to the dataset, our own setup, or the data. */
function jobError(status, body) {
  const reason = status?.errorResult?.reason ?? body?.error?.errors?.[0]?.reason ?? '';
  const message = status?.errorResult?.message ?? body?.error?.message ?? '';
  if (/bigquery\.jobs\.create/.test(message)) return new BucketError('server_credentials', reason);
  if (reason === 'accessDenied') return new BucketError('write_denied', reason);
  if (reason === 'notFound') return new BucketError('dataset_not_found', reason);
  return new BucketError('load_failed', reason || 'job failed');
}

/** Wait until a job is done; throws its failure. */
export async function waitForJob(jobRef, deps = {}) {
  const { wait = sleep, now = () => Date.now() } = deps;
  const until = now() + JOB_WAIT_MS;
  const url =
    `${API}/projects/${encodeURIComponent(jobRef.projectId)}/jobs/${encodeURIComponent(jobRef.jobId)}` +
    `?location=${encodeURIComponent(jobRef.location)}`;
  for (;;) {
    const { body } = await bqCall(url, { method: 'GET' }, deps, (s, b) => jobError(null, b));
    if (body.status?.state === 'DONE') {
      if (body.status.errorResult) throw jobError(body.status, body);
      return body;
    }
    if (now() >= until) throw new BucketError('load_failed', 'job timed out');
    await wait(JOB_POLL_MS);
  }
}

/** A new job's reference in our project. */
const newJobRef = (kind, location, env) => ({
  projectId: jobProjectOf(env),
  jobId: `ansvisor_${kind}_${randomUUID().replace(/-/g, '_')}`,
  location,
});

/** Start a job (jobs.insert) and wait for it. */
async function runJob(jobRef, configuration, deps) {
  const url = `${API}/projects/${encodeURIComponent(jobRef.projectId)}/jobs`;
  await bqCall(
    url,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jobReference: jobRef, configuration }),
    },
    deps,
    (s, b) => jobError(null, b),
  );
  return waitForJob(jobRef, deps);
}

/** Delete a brand's rows of a day from a table: a DML job over one partition. */
export async function deleteBrandDay(conn, location, tableId, brandId, day, deps = {}) {
  const jobRef = newJobRef('delete', location, deps.env);
  // The project and dataset were checked (warehouse-export.js checkConnection
  // and 00690's check), the table is one of TABLES;
  // the brand and the day go in as parameters.
  const query = `DELETE FROM \`${conn.project}.${conn.dataset}.${tableId}\` WHERE day = @day AND brand_id = @brand_id`;
  await runJob(
    jobRef,
    {
      query: {
        query,
        useLegacySql: false,
        parameterMode: 'NAMED',
        queryParameters: [
          { name: 'day', parameterType: { type: 'DATE' }, parameterValue: { value: day } },
          {
            name: 'brand_id',
            parameterType: { type: 'STRING' },
            parameterValue: { value: brandId },
          },
        ],
      },
    },
    deps,
  );
}

/**
 * Load NDJSON rows into a table (WRITE_APPEND): a resumable upload that
 * starts a load job, then the rows, then the wait for the job.
 */
export async function loadRows(conn, location, tableId, ndjson, deps = {}) {
  const jobRef = newJobRef('load', location, deps.env);
  const start = await bqCall(
    `${UPLOAD}/projects/${encodeURIComponent(jobRef.projectId)}/jobs?uploadType=resumable`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json; charset=UTF-8',
        'x-upload-content-type': 'application/octet-stream',
        'x-upload-content-length': String(ndjson.length),
      },
      body: JSON.stringify({
        jobReference: jobRef,
        configuration: {
          load: {
            destinationTable: { projectId: conn.project, datasetId: conn.dataset, tableId },
            sourceFormat: 'NEWLINE_DELIMITED_JSON',
            writeDisposition: 'WRITE_APPEND',
            createDisposition: 'CREATE_NEVER',
            ignoreUnknownValues: false,
            maxBadRecords: 0,
          },
        },
      }),
    },
    deps,
    (s, b) => jobError(null, b),
  );
  const session = start.res.headers.get('location');
  if (!session) throw new BucketError('write_failed', 'no upload session');
  await bqCall(
    session,
    {
      method: 'PUT',
      headers: {
        'content-type': 'application/octet-stream',
        'content-length': String(ndjson.length),
      },
      body: ndjson,
    },
    deps,
    (s, b) => jobError(null, b),
  );
  await waitForJob(jobRef, deps);
}

const int = (value) => (value === null || value === undefined ? null : Math.round(Number(value)));

/**
 * An answer as BigQuery takes it: the bucket file's record, its whole
 * numbers whole and its time in BigQuery's own form.
 */
export function bigQueryAnswerRow(record) {
  return {
    ...record,
    created_at: record.created_at ? String(record.created_at).replace('T', ' ') : null,
    run: int(record.run),
    mention_count: int(record.mention_count),
    position: int(record.position),
    brands_named: int(record.brands_named),
    citation_count: int(record.citation_count),
    citation_position: int(record.citation_position),
    competitors: record.competitors.map((c) => ({
      ...c,
      mention_count: int(c.mention_count),
      citation_count: int(c.citation_count),
      position: int(c.position),
    })),
  };
}

/** The connection's dataset, from a warehouse_exports row. */
export const bigQueryConnectionOf = (exp) => ({
  provider: 'bigquery',
  project: exp.bq_project,
  dataset: exp.bq_dataset,
});

/**
 * Write a claimed brand's day into the dataset: delete its rows, then load
 * its answers (in parts of LOAD_PART_BYTES) and its summary. A day without
 * answers loads nothing; rows a past write left are deleted.
 *
 * @param {{ location: string }} prepared prepareDataset's
 * @returns the warehouse_export_files row's new fields
 */
export async function writeBrandDayBigQuery(exp, brand, day, claimed, prepared, deps) {
  const state = { deleted: false };
  try {
    return await loadBrandDay(exp, brand, day, claimed, prepared, deps, state);
  } catch (err) {
    // Rows a failed write may have left are deleted by the next one.
    err.writtenKeys = state.deleted ? [ANSWERS_TABLE] : (claimed.written_keys ?? []);
    err.byteSize = 0;
    throw err;
  }
}

async function loadBrandDay(exp, brand, day, claimed, prepared, deps, state) {
  const { prompts, readPageImpl } = deps;
  const conn = bigQueryConnectionOf(exp);
  const { location } = prepared;
  const summary = summaryCounter(brand, day);
  const runOf = dayRunCounter();
  const sentimentOn = brand.sentiment_enabled !== false;
  const hadRows = (claimed.written_keys ?? []).length > 0;

  let rows = 0;
  let bytes = 0;
  let part = [];
  let partBytes = 0;
  const clearAnswers = async () => {
    if (state.deleted) return;
    await deleteBrandDay(conn, location, ANSWERS_TABLE, brand.id, day, deps);
    state.deleted = true;
  };
  const flush = async () => {
    if (part.length === 0) return;
    await clearAnswers();
    const body = Buffer.from(part.join(''), 'utf8');
    await loadRows(conn, location, ANSWERS_TABLE, body, deps);
    bytes += body.length;
    part = [];
    partBytes = 0;
  };

  let after = null;
  for (;;) {
    const page = await readPageImpl(brand.id, day, after);
    for (const row of page) {
      const record = answerRecord(row, brand, prompts.get(row.prompt_id), runOf(row), sentimentOn);
      summary.add(record);
      const line = `${JSON.stringify(bigQueryAnswerRow(record))}\n`;
      const size = Buffer.byteLength(line);
      if (partBytes + size > LOAD_PART_BYTES) await flush();
      part.push(line);
      partBytes += size;
      rows += 1;
    }
    if (page.length < PAGE_ROWS) break;
    after = page[page.length - 1];
  }

  if (rows === 0) {
    if (hadRows) {
      await clearAnswers();
      await deleteBrandDay(conn, location, SUMMARY_TABLE, brand.id, day, deps);
    }
    return { status: 'empty', row_count: 0, byte_size: 0, written_keys: [] };
  }
  await flush();
  await deleteBrandDay(conn, location, SUMMARY_TABLE, brand.id, day, deps);
  const summaryBody = Buffer.from(
    summary
      .rows()
      .map((r) => `${JSON.stringify(r)}\n`)
      .join(''),
    'utf8',
  );
  await loadRows(conn, location, SUMMARY_TABLE, summaryBody, deps);
  bytes += summaryBody.length;
  return {
    status: 'written',
    row_count: rows,
    byte_size: bytes,
    written_keys: [ANSWERS_TABLE, SUMMARY_TABLE],
  };
}
