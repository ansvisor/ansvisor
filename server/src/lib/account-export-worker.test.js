import { Blob } from 'node:buffer';
import { gunzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The account exports' worker (00642): a fake database and bucket in
 * memory, read the way the worker reads them, and the files it writes
 * opened again.
 */

const state = vi.hoisted(() => ({ db: null }));

vi.mock('../config/supabase.js', () => ({
  default: new Proxy({}, { get: (_target, key) => state.db[key] }),
}));
vi.mock('./account-export-email.js', () => ({
  sendAccountExportReadyEmail: vi.fn(async () => 'sent'),
}));

import { sendAccountExportReadyEmail } from './account-export-email.js';
import { EXPORT_PAGE_ROWS, partsBySection } from './account-export.js';
import {
  expireAccountExports,
  processExport,
  readManifest,
  runAccountExports,
} from './account-export-worker.js';

const ORG = '00000000-0000-4000-8000-0000000000aa';
const OTHER_ORG = '00000000-0000-4000-8000-0000000000ab';
const BRAND = '00000000-0000-4000-8000-0000000000bb';
const OTHER_BRAND = '00000000-0000-4000-8000-0000000000bc';
const ADMIN = '00000000-0000-4000-8000-000000000a01';
const EXPORT_ID = '00000000-0000-4000-8000-0000000000cc';

function query(tables, table, calls) {
  const filters = [];
  const order = [];
  let limit = Infinity;
  let from = 0;
  let to = Infinity;
  let patch = null;
  const rows = () => tables[table] ?? [];
  const matches = (row) => filters.every((f) => f(row));
  const run = () => {
    calls.reads.push(table);
    let out = rows().filter(matches);
    for (const col of [...order].reverse()) {
      out = [...out].sort((a, b) => (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0));
    }
    out = out.slice(from, Math.min(to + 1, out.length)).slice(0, limit);
    return { data: out.map((r) => ({ ...r })), error: null };
  };
  const q = {
    select: () => q,
    eq: (col, v) => (filters.push((r) => r[col] === v), q),
    gt: (col, v) => (filters.push((r) => r[col] > v), q),
    gte: (col, v) => (filters.push((r) => r[col] >= v), q),
    lt: (col, v) => (filters.push((r) => r[col] < v), q),
    in: (col, list) => (filters.push((r) => list.includes(r[col])), q),
    or: (expr) => {
      const m = /^created_at\.gt\."([^"]+)",and\(created_at\.eq\."([^"]+)",id\.gt\.([^)]+)\)$/.exec(
        expr,
      );
      if (!m) throw new Error(`unexpected or(): ${expr}`);
      filters.push((r) => r.created_at > m[1] || (r.created_at === m[2] && r.id > m[3]));
      return q;
    },
    order: (col) => (order.push(col), q),
    limit: (n) => ((limit = n), q),
    range: (a, b) => ((from = a), (to = b), q),
    update: (fields) => ((patch = fields), q),
    maybeSingle: async () => ({ data: run().data[0] ?? null, error: null }),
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

function fakeDb({ tables, rpc = {}, emails = {} }) {
  const files = new Map();
  const calls = { updates: [], uploads: [], removed: [], reads: [] };
  const bucket = {
    upload: async (path, body) => {
      files.set(path, Buffer.from(body));
      calls.uploads.push(path);
      return { error: null };
    },
    download: async (path) =>
      files.has(path)
        ? { data: new Blob([files.get(path)]), error: null }
        : { data: null, error: { message: 'not found' } },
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
    auth: {
      admin: {
        getUserById: async (id) => ({ data: { user: { email: emails[id] ?? null } }, error: null }),
      },
    },
  };
}

const folderOf = (job) => `${job.organization_id}/account/${job.id}`;

/** Every file of the package by its path, as the download would join its parts. */
async function packageFiles(db, job) {
  const folder = folderOf(job);
  const names = [...db.files.keys()]
    .filter((p) => p.startsWith(`${folder}/`))
    .map((p) => p.slice(folder.length + 1));
  const { sections } = await readManifest(job);
  const parts = partsBySection(names);
  const out = {};
  sections.forEach((s, i) => {
    out[s.path] = (parts.get(i) ?? [])
      .map((n) => gunzipSync(db.files.get(`${folder}/${n}`)).toString('utf8'))
      .join('');
  });
  return out;
}

function result(i, day, extra = {}) {
  return {
    id: `r${String(i).padStart(6, '0')}`,
    brand_id: BRAND,
    prompt_id: 'p1',
    platform: 'chatgpt',
    model_used: 'gpt-5',
    region: 'TR',
    mention_count: 1,
    citation_count: 1,
    visibility_score: 50,
    sentiment: 'neutral',
    response: `answer ${i}`,
    citations: [{ url: 'https://a.example/x', title: 'A' }],
    competitor_mentions: [{ name: 'Rival', mention_count: 2 }],
    created_at: `${day}T08:00:${String(i % 60).padStart(2, '0')}.000Z`,
    ...extra,
  };
}

function baseTables(job, extra = {}) {
  return {
    organizations: [
      { id: ORG, name: 'Brewline', slug: 'brewline', plan: 'free', created_at: '2026-01-01' },
      { id: OTHER_ORG, name: 'Other', slug: 'other', plan: 'growth', created_at: '2026-01-01' },
    ],
    profiles: [
      {
        id: ADMIN,
        organization_id: ORG,
        full_name: 'Ayşe',
        role: 'admin',
        created_at: '2026-01-02',
      },
      {
        id: 'u2',
        organization_id: ORG,
        full_name: 'Mehmet',
        role: 'analyst',
        brand_scope: 'selected',
        created_at: '2026-01-03',
      },
    ],
    member_brands: [{ organization_id: ORG, user_id: 'u2', brand_id: BRAND }],
    invitations: [
      { id: 'i1', organization_id: ORG, email: 'new@brewline.com', role: 'analyst', token: 'tok' },
    ],
    workspace_activity_log: [
      { id: 'l1', organization_id: ORG, action: 'brand.created', details: { name: 'Coffee' } },
      { id: 'l2', organization_id: OTHER_ORG, action: 'brand.created', details: {} },
    ],
    brands: [
      {
        id: BRAND,
        organization_id: ORG,
        name: 'Brewline Coffee',
        slug: 'coffee',
        created_at: '2026-11-15T00:00:00Z',
        tracking_code: 'secret-code',
      },
      {
        id: OTHER_BRAND,
        organization_id: OTHER_ORG,
        name: 'Other',
        slug: 'other',
        created_at: '2026-11-15T00:00:00Z',
      },
    ],
    prompt_sets: [{ id: 's1', brand_id: BRAND }],
    prompts: [
      {
        id: 'p1',
        prompt_set_id: 's1',
        text: 'Best coffee',
        topic_id: 't1',
        platforms: ['chatgpt'],
        is_active: true,
      },
    ],
    topics: [{ id: 't1', brand_id: BRAND, name: 'Coffee', is_active: true }],
    competitors: [
      { id: 'c1', brand_id: BRAND, name: 'Rival', domain: 'rival.example' },
      { id: 'c2', brand_id: OTHER_BRAND, name: 'Not ours', domain: 'x.example' },
    ],
    actions: [{ id: 'a1', brand_id: BRAND, action_no: 1, status: 'new', payload: { x: 1 } }],
    action_tasks: [{ id: 'at1', action_id: 'a1', position: 1, task_key: 'k', status: 'open' }],
    content_drafts: [{ id: 'd1', brand_id: BRAND, title: 'Draft', body_html: '<p>Hi</p>' }],
    prompt_results: [],
    account_exports: [job],
    ...extra,
  };
}

const newJob = (over = {}) => ({
  id: EXPORT_ID,
  organization_id: ORG,
  requested_by: ADMIN,
  scope: 'workspace',
  brand_ids: [],
  format: 'csv',
  status: 'running',
  sections_done: 0,
  sections_total: null,
  row_count: 0,
  byte_size: 0,
  created_at: '2026-12-17T10:00:00Z',
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('processExport', () => {
  it("lists the brands a person's team gives them (00672) with their own", async () => {
    const job = newJob();
    state.db = fakeDb({
      tables: baseTables(job, {
        member_brands: [],
        teams: [{ id: 't1', organization_id: ORG, name: 'EMEA', brand_scope: 'selected' }],
        team_members: [{ user_id: 'u2', organization_id: ORG, team_id: 't1' }],
        team_brands: [{ team_id: 't1', organization_id: ORG, brand_id: BRAND }],
      }),
      emails: { [ADMIN]: 'ayse@brewline.com', u2: 'mehmet@brewline.com' },
    });
    await processExport(job, { now: () => new Date('2026-12-17T11:00:00Z') });
    const files = await packageFiles(state.db, job);
    expect(files['workspace/members.csv']).toMatch(/Mehmet.*Brewline Coffee/);
  });

  it("writes the workspace's files and its brand's, its own rows only", async () => {
    const job = newJob();
    const results = [result(1, '2026-11-20'), result(2, '2026-12-01')];
    state.db = fakeDb({
      tables: baseTables(job, { prompt_results: results }),
      emails: { [ADMIN]: 'ayse@brewline.com', u2: 'mehmet@brewline.com' },
    });
    const ready = await processExport(job, { now: () => new Date('2026-12-17T11:00:00Z') });

    expect(ready.status).toBe('ready');
    expect(ready.brand_ids).toEqual([BRAND]);
    const files = await packageFiles(state.db, job);
    expect(Object.keys(files)).toContain('brands/coffee/answers/2026-11.csv');
    expect(files['workspace/organization.csv']).toContain('Brewline');
    expect(files['workspace/organization.csv']).not.toContain('Other');
    expect(files['workspace/members.csv']).toContain('ayse@brewline.com');
    expect(files['workspace/members.csv']).toContain('All brands');
    expect(files['workspace/members.csv']).toContain('Mehmet');
    expect(files['workspace/members.csv']).toMatch(/Mehmet.*Brewline Coffee/);
    expect(files['workspace/invitations.csv']).toContain('new@brewline.com');
    expect(files['workspace/invitations.csv']).not.toContain('tok');
    expect(files['workspace/activity_log.csv'].trim().split('\n')).toHaveLength(1);
    expect(files['brands/coffee/brand.csv']).not.toContain('secret-code');
    expect(files['brands/coffee/competitors.csv']).toContain('Rival');
    expect(files['brands/coffee/competitors.csv']).not.toContain('Not ours');
    expect(files['brands/coffee/prompts.csv']).toContain('Best coffee');
    expect(files['brands/coffee/prompts.csv']).toContain('Coffee');
    expect(files['brands/coffee/action_center_steps.csv']).toContain('at1');
    expect(JSON.parse(files['brands/coffee/content_drafts.ndjson']).body_html).toBe('<p>Hi</p>');
    expect(files['brands/coffee/answers/2026-11.csv']).toContain('answer 1');
    expect(files['brands/coffee/answers/2026-12.csv']).toContain('answer 2');
    expect(files['brands/coffee/answers/2026-12.csv']).toContain('https://a.example/x');
    expect(files['brands/coffee/answers/2026-12.csv']).toContain('Rival:2');
    expect(state.db.tables.account_exports[0]).toMatchObject({
      status: 'ready',
      sections_done: ready.sections_total,
      row_count: ready.row_count,
    });
  });

  it('reads every answer of a month once, past a page', async () => {
    const job = newJob({ scope: 'brands', brand_ids: [BRAND], format: 'ndjson' });
    const results = Array.from({ length: EXPORT_PAGE_ROWS * 2 + 3 }, (_, i) =>
      result(i, '2026-12-02', { created_at: '2026-12-02T08:00:00.000Z' }),
    );
    state.db = fakeDb({ tables: baseTables(job, { prompt_results: results }) });
    await processExport(job);
    const files = await packageFiles(state.db, job);
    const lines = files['brands/coffee/answers/2026-12.ndjson'].trim().split('\n');
    expect(lines).toHaveLength(results.length);
    expect(new Set(lines.map((l) => JSON.parse(l).id)).size).toBe(results.length);
    expect(JSON.parse(lines[1]).run).toBe(2);
    expect(Object.keys(files).some((p) => p.startsWith('workspace/'))).toBe(false);
  });

  it('goes on from the section it stopped in, with the plan of its start', async () => {
    const job = newJob();
    state.db = fakeDb({ tables: baseTables(job) });
    await processExport(job);
    const total = state.db.tables.account_exports[0].sections_total;
    // A restart after section 7 (topics): a brand added since stays out, section 7 is written again.
    state.db.tables.brands.push({
      id: '00000000-0000-4000-8000-0000000000bd',
      organization_id: ORG,
      name: 'New',
      slug: 'new',
      created_at: '2026-12-10T00:00:00Z',
    });
    state.db.calls.uploads.length = 0;
    Object.assign(state.db.tables.account_exports[0], { status: 'running', sections_done: 7 });
    const again = await processExport({ ...state.db.tables.account_exports[0] });
    expect(again.sections_total).toBe(total);
    expect(state.db.calls.uploads.every((p) => !/\/s000[0-6]-/.test(p))).toBe(true);
    expect(state.db.calls.uploads.some((p) => /\/s0007-/.test(p))).toBe(true);
  });

  it('refuses when the person who asked is no longer an Admin', async () => {
    const job = newJob({ requested_by: 'u2' });
    state.db = fakeDb({ tables: baseTables(job) });
    await expect(processExport(job)).rejects.toMatchObject({ reason: 'forbidden' });
  });

  it("never exports another workspace's brand", async () => {
    const job = newJob({ scope: 'brands', brand_ids: [OTHER_BRAND] });
    state.db = fakeDb({ tables: baseTables(job) });
    await expect(processExport(job)).rejects.toMatchObject({ reason: 'not_found' });
    expect(state.db.calls.uploads).toEqual([]);
  });

  it('stops when the export was cancelled', async () => {
    const job = newJob();
    state.db = fakeDb({ tables: baseTables(job) });
    state.db.tables.account_exports[0].status = 'cancelled';
    await expect(processExport(job)).rejects.toMatchObject({ reason: 'cancelled' });
  });
});

describe('runAccountExports', () => {
  it('takes the queued export, writes it and e-mails', async () => {
    const job = newJob({ status: 'queued' });
    state.db = fakeDb({
      tables: baseTables(job),
      rpc: {
        claim_account_export: async () => {
          const row = state.db.tables.account_exports.find((r) => r.status === 'queued');
          if (!row) return { data: [], error: null };
          row.status = 'running';
          return { data: [{ ...row }], error: null };
        },
      },
    });
    expect(await runAccountExports()).toEqual({ ran: 1, busy: false });
    expect(state.db.tables.account_exports[0].status).toBe('ready');
    expect(sendAccountExportReadyEmail).toHaveBeenCalledTimes(1);
  });

  it('marks it failed, files removed, when the person is no longer an Admin', async () => {
    const job = newJob({ status: 'queued', requested_by: 'u2' });
    state.db = fakeDb({
      tables: baseTables(job),
      rpc: {
        claim_account_export: async () => {
          const row = state.db.tables.account_exports.find((r) => r.status === 'queued');
          if (!row) return { data: [], error: null };
          row.status = 'running';
          return { data: [{ ...row }], error: null };
        },
      },
    });
    await runAccountExports();
    expect(state.db.tables.account_exports[0]).toMatchObject({
      status: 'failed',
      error: 'forbidden',
    });
    expect(sendAccountExportReadyEmail).not.toHaveBeenCalled();
  });
});

describe('expireAccountExports', () => {
  it('removes a ready package past its days and marks it expired', async () => {
    const job = newJob({ status: 'ready', expires_at: '2026-12-10T00:00:00Z', byte_size: 10 });
    state.db = fakeDb({ tables: baseTables(job) });
    state.db.files.set(`${folderOf(job)}/s0000-0000.gz`, Buffer.from('x'));
    expect(await expireAccountExports({ now: new Date('2026-12-17T00:00:00Z') })).toEqual({
      expired: 1,
    });
    expect(state.db.files.size).toBe(0);
    expect(state.db.tables.account_exports[0]).toMatchObject({ status: 'expired', byte_size: 0 });
  });
});
