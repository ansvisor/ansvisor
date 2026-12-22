import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The answer exports' worker (00633): a fake database and bucket in memory,
 * read the way the worker reads them, and the file it writes opened again.
 */

const state = vi.hoisted(() => ({ db: null }));

vi.mock('../config/supabase.js', () => ({
  default: new Proxy(
    {},
    {
      get: (_target, key) => state.db[key],
    },
  ),
}));
vi.mock('./answer-export-email.js', () => ({
  sendAnswerExportReadyEmail: vi.fn(async () => 'sent'),
}));

import { sendAnswerExportReadyEmail } from './answer-export-email.js';
import { EXPORT_PAGE_ROWS, HEADER_PART, csvHeaderLine, partsInOrder } from './answer-export.js';
import { expireAnswerExports, processExport, runAnswerExports } from './answer-export-worker.js';

const ORG = '00000000-0000-4000-8000-0000000000aa';
const BRAND = '00000000-0000-4000-8000-0000000000bb';

/** A query over one table's rows, with the filters the worker uses. */
function query(tables, table, calls) {
  const filters = [];
  let order = [];
  let limit = Infinity;
  let from = 0;
  let to = Infinity;
  let patch = null;
  const rows = () => tables[table] ?? [];
  const matches = (row) => filters.every((f) => f(row));
  const run = () => {
    let out = rows().filter(matches);
    for (const [col] of [...order].reverse()) {
      out = [...out].sort((a, b) => (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0));
    }
    out = out.slice(from, Math.min(to + 1, out.length)).slice(0, limit);
    return { data: out.map((r) => ({ ...r })), error: null };
  };
  const q = {
    select: () => q,
    eq: (col, v) => (filters.push((r) => r[col] === v), q),
    neq: (col, v) => (filters.push((r) => r[col] !== v), q),
    gt: (col, v) => (filters.push((r) => r[col] > v), q),
    gte: (col, v) => (filters.push((r) => r[col] >= v), q),
    lt: (col, v) => (filters.push((r) => r[col] < v), q),
    in: (col, list) => (filters.push((r) => list.includes(r[col])), q),
    or: (expr) => {
      // created_at.gt."T",and(created_at.eq."T",id.gt.ID)
      const m = /^created_at\.gt\."([^"]+)",and\(created_at\.eq\."([^"]+)",id\.gt\.([^)]+)\)$/.exec(
        expr,
      );
      if (!m) throw new Error(`unexpected or(): ${expr}`);
      filters.push((r) => r.created_at > m[1] || (r.created_at === m[2] && r.id > m[3]));
      return q;
    },
    order: (col) => (order.push([col]), q),
    limit: (n) => ((limit = n), q),
    range: (a, b) => ((from = a), (to = b), q),
    update: (fields) => ((patch = fields), q),
    maybeSingle: async () => {
      const { data } = run();
      return { data: data[0] ?? null, error: null };
    },
    then: (resolve, reject) => {
      if (patch) {
        for (const r of rows().filter(matches)) Object.assign(r, patch);
        calls.updates.push({ table, patch });
        return Promise.resolve({ data: null, error: null }).then(resolve, reject);
      }
      return Promise.resolve(run()).then(resolve, reject);
    },
  };
  return q;
}

function fakeDb({ tables, rpc = {} }) {
  const files = new Map();
  const calls = { updates: [], uploads: [], removed: [] };
  const bucket = {
    upload: async (path, body) => {
      files.set(path, Buffer.from(body));
      calls.uploads.push(path);
      return { error: null };
    },
    list: async (prefix, { limit = 100, offset = 0 } = {}) => {
      const names = [...files.keys()]
        .filter((p) => p.startsWith(`${prefix}/`))
        .map((p) => p.slice(prefix.length + 1))
        .sort();
      return {
        data: names.slice(offset, offset + limit).map((name) => ({ name, id: name })),
        error: null,
      };
    },
    remove: async (paths) => {
      for (const p of paths) files.delete(p);
      calls.removed.push(...paths);
      return { error: null };
    },
  };
  return {
    files,
    calls,
    tables,
    from: (table) => query(tables, table, calls),
    rpc: async (name, args) =>
      rpc[name] ? rpc[name](args) : { data: null, error: { message: name } },
    storage: { from: () => bucket },
  };
}

/** The file the parts make, opened. */
function fileText(db, job) {
  const folder = `${job.organization_id}/${job.id}`;
  const names = partsInOrder(
    [...db.files.keys()]
      .filter((p) => p.startsWith(`${folder}/`))
      .map((p) => p.slice(folder.length + 1)),
  );
  return gunzipSync(Buffer.concat(names.map((n) => db.files.get(`${folder}/${n}`)))).toString(
    'utf8',
  );
}

const at = (day, seconds) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + seconds * 1000).toISOString();

function result(i, day, seconds, extra = {}) {
  return {
    id: `r${String(i).padStart(6, '0')}`,
    brand_id: BRAND,
    prompt_id: 'p1',
    platform: 'chatgpt',
    model_used: 'gpt-5',
    region: 'TR',
    mention_count: 1,
    citation_count: 0,
    visibility_score: 50,
    sentiment: 'neutral',
    response: `answer ${i}`,
    citations: [],
    competitor_mentions: [],
    created_at: at(day, seconds),
    ...extra,
  };
}

function baseTables(results, job) {
  return {
    organizations: [
      { id: ORG, plan: 'growth', plan_overrides: null, subscription_status: 'active' },
    ],
    brands: [{ id: BRAND, organization_id: ORG }],
    prompt_sets: [{ id: 's1', brand_id: BRAND }],
    prompts: [
      { id: 'p1', prompt_set_id: 's1', text: 'Best phones', category: null, topic_id: 't1' },
      { id: 'p2', prompt_set_id: 's1', text: 'Phone vs phone', category: 'Misc', topic_id: null },
    ],
    topics: [{ id: 't1', name: 'Phones' }],
    prompt_results: results,
    answer_exports: [job],
  };
}

const newJob = (over = {}) => ({
  id: '00000000-0000-4000-8000-0000000000cc',
  organization_id: ORG,
  brand_id: BRAND,
  requested_by: 'u1',
  day_from: '2026-12-01',
  day_to: '2026-12-02',
  filters: {},
  format: 'csv',
  status: 'running',
  days_done: 0,
  row_count: 0,
  byte_size: 0,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => {
  delete process.env.IS_CLOUD;
});

describe('processExport', () => {
  it('writes every answer of the range once, in order, past a page, ties included', async () => {
    const results = [];
    // Day 1: more than two pages, many answers at the same moment.
    for (let i = 0; i < EXPORT_PAGE_ROWS * 2 + 7; i += 1) {
      results.push(result(i, '2026-12-01', Math.floor(i / 50)));
    }
    results.push(result(9000, '2026-12-02', 5));
    // Out of range, a Shopping answer, and another brand's answer.
    results.push(result(9001, '2026-12-03', 1));
    results.push(result(9002, '2026-12-02', 1, { platform: 'chatgpt-shopping' }));
    results.push(result(9003, '2026-12-02', 1, { brand_id: 'other' }));
    const job = newJob();
    state.db = fakeDb({ tables: baseTables(results, job) });

    const ready = await processExport(job);

    const lines = fileText(state.db, job).trimEnd().split('\n');
    expect(lines[0]).toBe(csvHeaderLine().trimEnd());
    const ids = lines.slice(1).map((l) => /answer (\d+)/.exec(l)[1]);
    expect(ids).toHaveLength(EXPORT_PAGE_ROWS * 2 + 8);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.at(-1)).toBe('9000');
    expect(lines[1]).toContain('Best phones,Phones,chatgpt,gpt-5,TR');
    expect(ready).toMatchObject({ status: 'ready', row_count: EXPORT_PAGE_ROWS * 2 + 8 });
    const row = state.db.tables.answer_exports[0];
    expect(row).toMatchObject({ status: 'ready', days_done: 2, row_count: ready.row_count });
    expect(Date.parse(row.expires_at) - Date.parse(row.ready_at)).toBe(7 * 86_400_000);
  });

  it('goes on from the day it stopped in, writing that day again', async () => {
    const results = [
      result(1, '2026-12-01', 1),
      result(2, '2026-12-02', 1),
      result(3, '2026-12-02', 2),
    ];
    const job = newJob({ days_done: 1, row_count: 1, byte_size: 10 });
    state.db = fakeDb({ tables: baseTables(results, job) });
    const folder = `${ORG}/${job.id}`;
    const { gzipSync } = await import('node:zlib');
    state.db.files.set(`${folder}/${HEADER_PART}`, gzipSync(Buffer.from(csvHeaderLine())));
    state.db.files.set(`${folder}/d2026-12-01-000.gz`, gzipSync(Buffer.from('kept day one\n')));
    state.db.files.set(`${folder}/d2026-12-02-000.gz`, gzipSync(Buffer.from('half written\n')));

    await processExport(job);

    const text = fileText(state.db, job);
    expect(text).toContain('kept day one');
    expect(text).not.toContain('half written');
    expect(text).toContain('answer 2');
    expect(text).toContain('answer 3');
    expect(text).not.toContain('answer 1');
    expect(state.db.tables.answer_exports[0]).toMatchObject({ days_done: 2, row_count: 3 });
  });

  it('keeps only the topic’s prompts, and the model filter', async () => {
    const results = [
      result(1, '2026-12-01', 1),
      result(2, '2026-12-01', 2, { prompt_id: 'p2' }),
      result(3, '2026-12-01', 3, { model_used: 'gemini' }),
    ];
    const job = newJob({ format: 'ndjson', filters: { topicId: 't1', model: 'gpt-5' } });
    state.db = fakeDb({ tables: baseTables(results, job) });

    await processExport(job);

    const records = fileText(state.db, job)
      .trimEnd()
      .split('\n')
      .map((l) => JSON.parse(l));
    expect(records.map((r) => r.response)).toEqual(['answer 1']);
    expect(records[0]).toMatchObject({ prompt: 'Best phones', topic: 'Phones' });
  });

  it('numbers each day’s runs of a prompt on an engine, model and location', async () => {
    const results = [
      result(1, '2026-12-01', 1),
      result(2, '2026-12-01', 2, { prompt_id: 'p2' }),
      result(3, '2026-12-01', 3),
      result(4, '2026-12-01', 4, { region: 'US' }),
      result(5, '2026-12-01', 5),
      // A new UTC day starts again from 1.
      result(6, '2026-12-02', 1),
    ];
    const job = newJob({ format: 'ndjson' });
    state.db = fakeDb({ tables: baseTables(results, job) });

    await processExport(job);

    const records = fileText(state.db, job)
      .trimEnd()
      .split('\n')
      .map((l) => JSON.parse(l));
    expect(records.map((r) => [r.response, r.run])).toEqual([
      ['answer 1', 1],
      ['answer 2', 1],
      ['answer 3', 2],
      ['answer 4', 1],
      ['answer 5', 3],
      ['answer 6', 1],
    ]);
  });

  it('keeps a funnel stage’s prompts, read from insights_prompt_filter', async () => {
    const results = [result(1, '2026-12-01', 1), result(2, '2026-12-01', 2, { prompt_id: 'p2' })];
    const job = newJob({ filters: { stage: 'compare' } });
    const rpc = {
      insights_prompt_filter: vi.fn(async () => ({ data: ['p2'], error: null })),
    };
    state.db = fakeDb({ tables: baseTables(results, job), rpc });

    await processExport(job);

    expect(rpc.insights_prompt_filter).toHaveBeenCalledWith({
      p_brand_id: BRAND,
      p_topic_id: null,
      p_intents: ['comparison', 'vs-review'],
    });
    const text = fileText(state.db, job);
    expect(text).toContain('answer 2');
    expect(text).not.toContain('answer 1');
  });

  it('writes an empty range as the header alone', async () => {
    const job = newJob();
    state.db = fakeDb({ tables: baseTables([], job) });
    await processExport(job);
    expect(fileText(state.db, job)).toBe(csvHeaderLine());
  });
});

describe('runAnswerExports', () => {
  it('fails an export whose plan has no answer export, with why', async () => {
    process.env.IS_CLOUD = 'true';
    const job = newJob();
    const tables = baseTables([result(1, '2026-12-01', 1)], job);
    tables.organizations[0].plan = 'starter';
    let claimed = false;
    state.db = fakeDb({
      tables,
      rpc: {
        claim_answer_export: async () => {
          if (claimed) return { data: [], error: null };
          claimed = true;
          return { data: [job], error: null };
        },
      },
    });

    expect(await runAnswerExports()).toEqual({ ran: 1, busy: false });
    expect(tables.answer_exports[0]).toMatchObject({ status: 'failed', error: 'plan' });
    expect(sendAnswerExportReadyEmail).not.toHaveBeenCalled();
    expect(state.db.calls.uploads).toEqual([]);
  });

  it('e-mails the person once their export is ready', async () => {
    const job = newJob();
    const tables = baseTables([result(1, '2026-12-01', 1)], job);
    let claimed = false;
    state.db = fakeDb({
      tables,
      rpc: {
        claim_answer_export: async () => {
          if (claimed) return { data: [], error: null };
          claimed = true;
          return { data: [job], error: null };
        },
      },
    });

    await runAnswerExports();

    expect(sendAnswerExportReadyEmail).toHaveBeenCalledTimes(1);
    expect(sendAnswerExportReadyEmail.mock.calls[0][0]).toMatchObject({
      id: job.id,
      status: 'ready',
    });
  });

  it('stops a cancelled export and removes its parts', async () => {
    const job = newJob();
    const tables = baseTables([result(1, '2026-12-01', 1)], job);
    tables.answer_exports[0].status = 'cancelled';
    let claimed = false;
    state.db = fakeDb({
      tables,
      rpc: {
        claim_answer_export: async () => {
          if (claimed) return { data: [], error: null };
          claimed = true;
          return { data: [{ ...job }], error: null };
        },
      },
    });

    await runAnswerExports();

    expect(tables.answer_exports[0].status).toBe('cancelled');
    expect([...state.db.files.keys()]).toEqual([]);
  });
});

describe('expireAnswerExports', () => {
  it('removes a ready file past its days and marks it expired', async () => {
    const job = newJob({ status: 'ready', expires_at: '2026-12-10T00:00:00.000Z', byte_size: 100 });
    const keep = newJob({
      id: '00000000-0000-4000-8000-0000000000dd',
      status: 'ready',
      expires_at: '2026-12-20T00:00:00.000Z',
      byte_size: 100,
    });
    const tables = baseTables([], job);
    tables.answer_exports.push(keep);
    state.db = fakeDb({ tables });
    state.db.files.set(`${ORG}/${job.id}/${HEADER_PART}`, Buffer.from('x'));
    state.db.files.set(`${ORG}/${keep.id}/${HEADER_PART}`, Buffer.from('x'));

    expect(await expireAnswerExports({ now: new Date('2026-12-15T00:00:00Z') })).toEqual({
      expired: 1,
    });
    expect(tables.answer_exports[0]).toMatchObject({ status: 'expired', byte_size: 0 });
    expect(tables.answer_exports[1].status).toBe('ready');
    expect([...state.db.files.keys()]).toEqual([`${ORG}/${keep.id}/${HEADER_PART}`]);
  });
});
