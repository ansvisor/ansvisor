import { generateKeyPairSync } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearGcsToken } from './bucket-gcs.js';
import {
  ANSWERS_SCHEMA,
  LOAD_PART_BYTES,
  SUMMARY_SCHEMA,
  WORKSPACE_LABEL,
  bigQueryAnswerRow,
  datasetIsWorkspaces,
  ensureTable,
  jobProjectOf,
  withMissingFields,
  prepareDataset,
  waitForJob,
  writeBrandDayBigQuery,
} from './warehouse-bigquery.js';
import {
  ANSWER_CSV_HEADERS,
  PAGE_ROWS,
  SUMMARY_CSV_HEADERS,
  answerRecord,
  checkConnection,
  errorCodeOf,
  isConnectionError,
} from './warehouse-export.js';

const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const ENV = {
  WAREHOUSE_EXPORT_GCS_KEY: JSON.stringify({
    type: 'service_account',
    project_id: 'ansvisor-exports',
    client_email: 'ansvisor-exports@ansvisor-exports.iam.gserviceaccount.com',
    private_key: privateKey,
  }),
};
const ORG = '3f2b8c1e-0000-4000-8000-0000000000aa';
const CONN = { provider: 'bigquery', project: 'acme-data', dataset: 'ansvisor' };

const json = (status, body, headers = {}) => ({
  ok: status < 300,
  status,
  json: async () => body,
  headers: { get: (name) => headers[name.toLowerCase()] ?? null },
});

/**
 * A pretend BigQuery: a dataset with labels, its tables, and jobs that are
 * done at once (or fail, `jobFails`). Records every call.
 */
function fakeBigQuery({
  labels = { [WORKSPACE_LABEL]: ORG },
  tables = {},
  jobFails,
  datasetStatus,
} = {}) {
  const calls = [];
  const jobs = new Map();
  let sessions = 0;
  const fetchImpl = vi.fn(async (url, init = {}) => {
    const method = init.method ?? 'GET';
    calls.push({ method, url, body: init.body });
    if (url === 'https://oauth2.googleapis.com/token') {
      return json(200, { access_token: 'tok', expires_in: 3600 });
    }
    const path = url.replace(/^https:\/\/bigquery\.googleapis\.com/, '');
    if (method === 'GET' && /\/datasets\/[^/]+$/.test(path.split('?')[0])) {
      if (datasetStatus) return json(datasetStatus, { error: { errors: [{ reason: 'x' }] } });
      return json(200, { location: 'EU', labels });
    }
    const table = path.match(/\/tables\/([^/?]+)$/)?.[1];
    if (table && method === 'GET') {
      return tables[table] ? json(200, tables[table]) : json(404, {});
    }
    if (table && method === 'PATCH') return json(200, {});
    if (method === 'POST' && path.endsWith('/tables')) return json(200, {});
    if (method === 'POST' && path.includes('/upload/') && path.includes('uploadType=resumable')) {
      const job = JSON.parse(init.body);
      jobs.set(job.jobReference.jobId, job);
      sessions += 1;
      return json(200, {}, { location: `https://upload.example/session/${sessions}` });
    }
    if (method === 'PUT' && url.startsWith('https://upload.example/')) return json(200, {});
    if (method === 'POST' && path.endsWith('/jobs')) {
      const job = JSON.parse(init.body);
      jobs.set(job.jobReference.jobId, job);
      return json(200, {});
    }
    const jobId = path.match(/\/jobs\/([^/?]+)/)?.[1];
    if (jobId && method === 'GET') {
      const job = jobs.get(jobId);
      const failed = jobFails?.(job);
      return json(200, {
        status: failed ? { state: 'DONE', errorResult: failed } : { state: 'DONE' },
      });
    }
    return json(500, {});
  });
  return { fetchImpl, calls, jobs };
}

const deps = (fake, extra = {}) => ({ fetchImpl: fake.fetchImpl, env: ENV, ...extra });

beforeEach(() => clearGcsToken());

describe('checkConnection for BigQuery', () => {
  it('takes a project and a dataset as Google allows them', () => {
    expect(
      checkConnection({ provider: 'bigquery', project: ' acme-data ', dataset: 'ansvisor' }),
    ).toEqual({
      ok: true,
      value: CONN,
    });
    expect(checkConnection({ provider: 'bigquery', project: 'Acme', dataset: 'x' }).error).toBe(
      'project',
    );
    expect(
      checkConnection({ provider: 'bigquery', project: 'acme-data', dataset: 'a.b`;drop' }).error,
    ).toBe('dataset');
  });
});

describe('jobProjectOf', () => {
  it('is the env’s project, or the key’s own', () => {
    expect(jobProjectOf(ENV)).toBe('ansvisor-exports');
    expect(jobProjectOf({ ...ENV, WAREHOUSE_EXPORT_BQ_JOB_PROJECT: 'ansvisor-jobs' })).toBe(
      'ansvisor-jobs',
    );
    expect(jobProjectOf({})).toBeNull();
  });
});

describe('datasetIsWorkspaces', () => {
  it('needs this workspace’s id in the label', () => {
    expect(datasetIsWorkspaces({ [WORKSPACE_LABEL]: ORG }, ORG)).toBe(true);
    expect(datasetIsWorkspaces({ [WORKSPACE_LABEL]: ORG }, ORG.toUpperCase())).toBe(true);
    expect(datasetIsWorkspaces({ [WORKSPACE_LABEL]: 'another' }, ORG)).toBe(false);
    expect(datasetIsWorkspaces({}, ORG)).toBe(false);
    expect(datasetIsWorkspaces(undefined, ORG)).toBe(false);
  });
});

describe('prepareDataset', () => {
  it('checks the label, then makes both tables partitioned by day, clustered by brand', async () => {
    const fake = fakeBigQuery();
    expect(await prepareDataset(CONN, ORG, deps(fake))).toEqual({ location: 'EU' });
    const created = fake.calls
      .filter((c) => c.method === 'POST' && c.url.endsWith('/tables'))
      .map((c) => JSON.parse(c.body));
    expect(created.map((t) => t.tableReference.tableId)).toEqual(['answers', 'summary']);
    expect(created[0].timePartitioning).toEqual({ type: 'DAY', field: 'day' });
    expect(created[0].clustering.fields[0]).toBe('brand_id');
    expect(created[0].schema.fields).toEqual(ANSWERS_SCHEMA);
  });

  it('refuses a dataset of another workspace, and writes nothing to it', async () => {
    const fake = fakeBigQuery({ labels: { [WORKSPACE_LABEL]: 'someone-else' } });
    const err = await prepareDataset(CONN, ORG, deps(fake)).catch((e) => e);
    expect(err.code).toBe('dataset_not_verified');
    expect(isConnectionError(errorCodeOf(err))).toBe(true);
    expect(fake.calls.some((c) => c.method !== 'GET' && !c.url.includes('oauth2'))).toBe(false);
  });

  it('says when the dataset is missing or not shared with us', async () => {
    for (const [status, code] of [
      [404, 'dataset_not_found'],
      [403, 'write_denied'],
    ]) {
      clearGcsToken();
      const err = await prepareDataset(
        CONN,
        ORG,
        deps(fakeBigQuery({ datasetStatus: status })),
      ).catch((e) => e);
      expect(err.code).toBe(code);
    }
  });

  it('is not set up without our key', async () => {
    const err = await prepareDataset(CONN, ORG, { env: {} }).catch((e) => e);
    expect(err.code).toBe('not_configured');
  });
});

describe('ensureTable', () => {
  it('adds the fields a record lacks, as a table made before 00688 has the competitors', async () => {
    const competitors = ANSWERS_SCHEMA.find((f) => f.name === 'competitors');
    const old = ANSWERS_SCHEMA.map((f) =>
      f === competitors
        ? { ...f, fields: f.fields.filter((c) => !c.name.startsWith('sentiment')) }
        : f,
    );
    const fake = fakeBigQuery({ tables: { answers: { schema: { fields: old } } } });
    await ensureTable(CONN, { id: 'answers', schema: ANSWERS_SCHEMA }, deps(fake));
    const patch = fake.calls.find((c) => c.method === 'PATCH');
    const fields = JSON.parse(patch.body).schema.fields;
    expect(fields.map((f) => f.name)).toEqual(ANSWERS_SCHEMA.map((f) => f.name));
    expect(fields.find((f) => f.name === 'competitors').fields.map((c) => c.name)).toEqual([
      'competitor_id',
      'name',
      'mention_count',
      'citation_count',
      'position',
      'sentiment',
      'sentiment_reason',
    ]);
  });

  it('keeps a field the table has as it is, even one we no longer list', () => {
    const have = [{ name: 'extra', type: 'STRING', description: 'theirs' }];
    expect(withMissingFields(have, [])).toBeNull();
    expect(withMissingFields(have, [{ name: 'day', type: 'DATE' }])).toEqual([
      ...have,
      { name: 'day', type: 'DATE' },
    ]);
  });

  it('adds the columns a table lacks at its end, and changes none', async () => {
    const old = SUMMARY_SCHEMA.slice(0, -1);
    const fake = fakeBigQuery({ tables: { summary: { schema: { fields: old } } } });
    await ensureTable(CONN, { id: 'summary', schema: SUMMARY_SCHEMA }, deps(fake));
    const patch = fake.calls.find((c) => c.method === 'PATCH');
    expect(JSON.parse(patch.body).schema.fields).toEqual([...old, SUMMARY_SCHEMA.at(-1)]);
  });

  it('leaves a table with every column alone', async () => {
    const fake = fakeBigQuery({ tables: { summary: { schema: { fields: SUMMARY_SCHEMA } } } });
    await ensureTable(CONN, { id: 'summary', schema: SUMMARY_SCHEMA }, deps(fake));
    expect(fake.calls.some((c) => !c.url.includes('oauth2') && c.method !== 'GET')).toBe(false);
  });
});

describe('schemas', () => {
  it('hold every column of the bucket files', () => {
    const names = (s) => s.map((f) => f.name);
    const csvOnly = [
      'competitor_positions',
      'competitor_sentiments',
      'citation_urls',
      'fan_out_queries',
    ];
    for (const h of ANSWER_CSV_HEADERS.filter((h) => !csvOnly.includes(h))) {
      expect(names(ANSWERS_SCHEMA)).toContain(h);
    }
    for (const h of ['citations', 'fan_outs']) expect(names(ANSWERS_SCHEMA)).toContain(h);
    expect(names(SUMMARY_SCHEMA)).toEqual(SUMMARY_CSV_HEADERS);
  });
});

const BRAND = { id: 'b1', name: 'Acme', slug: 'acme', sentiment_enabled: true };
const EXP = {
  id: 'e1',
  organization_id: ORG,
  provider: 'bigquery',
  bq_project: 'acme-data',
  bq_dataset: 'ansvisor',
};
const prompts = new Map([['p1', { text: 'best tents', topic: 'Camping' }]]);
const row = (i) => ({
  id: `r${String(i).padStart(5, '0')}`,
  created_at: `2026-12-17T03:00:00.${String(i % 1000).padStart(3, '0')}+00:00`,
  prompt_id: 'p1',
  platform: 'chatgpt',
  response: 'x'.repeat(10),
  citations: [],
  mention_count: 1,
  mention_position: 1,
  competitor_mentions: [
    { competitor_id: 'c1', name: 'Rival', mention_count: 1, mention_position: 2 },
  ],
  visibility_score: 50,
  sentiment: 'neutral',
  search_queries: [{ query: 'best tents' }],
  follow_up_questions: ['Which is lightest?'],
});
const pages = (n) => {
  const all = Array.from({ length: n }, (_, i) => row(i));
  return vi.fn(async (_b, _d, after) => {
    const from = after ? all.findIndex((r) => r.id === after.id) + 1 : 0;
    return all.slice(from, from + PAGE_ROWS);
  });
};

/** The jobs a write ran, in order: 'delete answers', 'load answers', … */
const jobLog = (fake) =>
  fake.calls
    .filter(
      (c) =>
        c.method === 'POST' && (c.url.endsWith('/jobs') || c.url.includes('uploadType=resumable')),
    )
    .map((c) => {
      const cfg = JSON.parse(c.body).configuration;
      if (cfg.query) return `delete ${cfg.query.query.match(/\.(\w+)` WHERE/)[1]}`;
      return `load ${cfg.load.destinationTable.tableId}`;
    });

describe('writeBrandDayBigQuery', () => {
  const prepared = { location: 'EU' };

  it('deletes the brand’s day, then loads its answers and summary', async () => {
    const fake = fakeBigQuery();
    const result = await writeBrandDayBigQuery(
      EXP,
      BRAND,
      '2026-12-17',
      { written_keys: [] },
      prepared,
      {
        ...deps(fake, { wait: async () => {} }),
        prompts,
        readPageImpl: pages(PAGE_ROWS + 3),
      },
    );
    expect(result).toMatchObject({
      status: 'written',
      row_count: PAGE_ROWS + 3,
      written_keys: ['answers', 'summary'],
    });
    expect(jobLog(fake)).toEqual([
      'delete answers',
      'load answers',
      'delete summary',
      'load summary',
    ]);
    const del = [...fake.jobs.values()].find((j) => j.configuration.query);
    expect(del.jobReference).toMatchObject({ projectId: 'ansvisor-exports', location: 'EU' });
    expect(del.configuration.query.queryParameters.map((p) => p.parameterValue.value)).toEqual([
      '2026-12-17',
      'b1',
    ]);
    const put = fake.calls.find((c) => c.method === 'PUT');
    const first = JSON.parse(put.body.toString('utf8').split('\n')[0]);
    expect(first).toMatchObject({
      day: '2026-12-17',
      brand_id: 'b1',
      created_at: '2026-12-17 03:00:00.000+00:00',
      fan_outs: [{ query: 'best tents', engine: null, source_platform: null }],
      follow_up_questions: ['Which is lightest?'],
    });
  });

  it('loads a big day in parts, deleting once', async () => {
    const fake = fakeBigQuery();
    const big = (i) => ({ ...row(i), response: 'y'.repeat(Math.ceil(LOAD_PART_BYTES / 300)) });
    const all = Array.from({ length: 450 }, (_, i) => big(i));
    await writeBrandDayBigQuery(EXP, BRAND, '2026-12-17', { written_keys: [] }, prepared, {
      ...deps(fake, { wait: async () => {} }),
      prompts,
      readPageImpl: async () => all,
    });
    const log = jobLog(fake);
    expect(log.filter((j) => j === 'delete answers')).toHaveLength(1);
    expect(log.filter((j) => j === 'load answers').length).toBeGreaterThan(1);
  });

  it('runs no job for a day without answers', async () => {
    const fake = fakeBigQuery();
    const result = await writeBrandDayBigQuery(
      EXP,
      BRAND,
      '2026-12-17',
      { written_keys: [] },
      prepared,
      {
        ...deps(fake),
        prompts,
        readPageImpl: pages(0),
      },
    );
    expect(result.status).toBe('empty');
    expect(jobLog(fake)).toEqual([]);
  });

  it('deletes what a past write left when the day has no answers now', async () => {
    const fake = fakeBigQuery();
    await writeBrandDayBigQuery(EXP, BRAND, '2026-12-17', { written_keys: ['answers'] }, prepared, {
      ...deps(fake, { wait: async () => {} }),
      prompts,
      readPageImpl: pages(0),
    });
    expect(jobLog(fake)).toEqual(['delete answers', 'delete summary']);
  });

  it('fails the day on a refused load, keeping that rows may be left', async () => {
    const fake = fakeBigQuery({
      jobFails: (job) =>
        job.configuration.load ? { reason: 'invalid', message: 'bad row' } : null,
    });
    const err = await writeBrandDayBigQuery(
      EXP,
      BRAND,
      '2026-12-17',
      { written_keys: [] },
      prepared,
      {
        ...deps(fake, { wait: async () => {} }),
        prompts,
        readPageImpl: pages(2),
      },
    ).catch((e) => e);
    expect(err.code).toBe('load_failed');
    expect(isConnectionError(err.code)).toBe(false);
    expect(err.writtenKeys).toEqual(['answers']);
  });
});

describe('waitForJob', () => {
  it('names our own missing Job User role as our setup', async () => {
    const fake = fakeBigQuery({
      jobFails: () => ({
        reason: 'accessDenied',
        message: 'User does not have bigquery.jobs.create',
      }),
    });
    fake.jobs.set('j1', {});
    const err = await waitForJob(
      { projectId: 'ansvisor-exports', jobId: 'j1', location: 'EU' },
      deps(fake),
    ).catch((e) => e);
    expect(err.code).toBe('server_credentials');
  });
});

describe('bigQueryAnswerRow', () => {
  it('keeps whole numbers whole and the time in BigQuery’s form', () => {
    const r = bigQueryAnswerRow(
      answerRecord({ ...row(1), mention_position: 2.0 }, BRAND, prompts.get('p1'), 1),
    );
    expect(r.position).toBe(2);
    expect(r.competitors[0].position).toBe(2);
    expect(r.created_at).toBe('2026-12-17 03:00:00.001+00:00');
  });
});
