import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * /api/cms/brands/:brandId/github (Send to CMS #3473, 00695): a brand's
 * GitHub repository. Members read it; admins and managers connect one with a
 * fine-grained token, checked with GitHub first, pick where pages go, and
 * disconnect. The token is never kept in the clear, logged or sent back.
 */

const BRAND = '33333333-3333-3333-3333-333333333333';
const TOKEN = `github_pat_${'C'.repeat(40)}`;

let role;
let rows;
let configured;
const assertBrandAccess = vi.fn();
const credentials = { save: vi.fn(), read: vi.fn() };
const github = { checkRepository: vi.fn(), listBranches: vi.fn(), branchHead: vi.fn() };

/** brand_cms_connections in memory: the queries the routes make. */
function table() {
  let filters = [];
  let write = null;
  const matches = (row) => filters.every(([col, value]) => row[col] === value);
  const run = () => {
    if (write?.kind === 'upsert') {
      const at = rows.findIndex(
        (r) => r.brand_id === write.row.brand_id && r.provider === write.row.provider,
      );
      const row = {
        id: 'cn1',
        created_at: '2027-01-01T10:00:00Z',
        ...(at >= 0 ? rows[at] : {}),
        ...write.row,
      };
      if (at >= 0) rows[at] = row;
      else rows.push(row);
      return [row];
    }
    if (write?.kind === 'update') {
      const hit = rows.filter(matches);
      for (const row of hit) Object.assign(row, write.fields);
      return hit;
    }
    if (write?.kind === 'delete') {
      const hit = rows.filter(matches);
      rows = rows.filter((r) => !matches(r));
      return hit;
    }
    return rows.filter(matches);
  };
  const answer = () => run().map((row) => ({ ...row }));
  const chain = {
    select: () => chain,
    limit: () => chain,
    eq: (col, value) => (filters.push([col, value]), chain),
    upsert: (row) => ((write = { kind: 'upsert', row }), chain),
    update: (fields) => ((write = { kind: 'update', fields }), chain),
    delete: () => ((write = { kind: 'delete' }), chain),
    insert: () => chain,
    maybeSingle: async () => ({ data: answer()[0] ?? null, error: null }),
    single: async () => ({ data: answer()[0] ?? null, error: null }),
    then: (resolve) => resolve({ data: answer(), error: null }),
  };
  return chain;
}

vi.mock('../config/supabase.js', () => ({
  default: {
    from: (name) => {
      if (name === 'profiles') {
        const chain = {
          select: () => chain,
          eq: () => chain,
          single: async () => ({ data: { role } }),
        };
        return chain;
      }
      return table();
    },
  },
}));
vi.mock('../lib/access.js', () => ({ assertBrandAccess: (...args) => assertBrandAccess(...args) }));
vi.mock('../lib/activity-log.js', () => ({ logCmsConnection: vi.fn() }));
vi.mock('../lib/composio.js', () => ({
  isWebflowConfigured: () => false,
  connectWebflowToken: vi.fn(),
  deleteConnection: vi.fn(),
  forgetWebflowAccounts: vi.fn(),
}));
vi.mock('../lib/catalog/credentials.js', () => ({ credentialsConfigured: () => configured }));
vi.mock('../lib/cms/credentials.js', () => ({
  saveCmsCredentials: (...args) => credentials.save(...args),
  readCmsCredentials: (...args) => credentials.read(...args),
}));
vi.mock('../lib/cms/github.js', async (importOriginal) => ({
  ...(await importOriginal()),
  checkRepository: (...args) => github.checkRepository(...args),
  listBranches: (...args) => github.listBranches(...args),
  branchHead: (...args) => github.branchHead(...args),
}));
vi.mock('../middleware/rate-limiter.js', () => ({ cmsLimiter: (_req, _res, next) => next() }));

const { default: router } = await import('./cms-github.js');
const { GitHubError } = await import('../lib/cms/github.js');
const { defaultSettings } = await import('../lib/cms/github-markdown.js');

let server;
let base;
let logged;

beforeEach(async () => {
  role = 'manager';
  rows = [];
  logged = [];
  configured = true;
  assertBrandAccess.mockReset().mockResolvedValue({ orgId: 'o1' });
  credentials.save.mockReset().mockResolvedValue(undefined);
  credentials.read.mockReset().mockResolvedValue({ token: TOKEN });
  github.checkRepository.mockReset().mockResolvedValue({
    account: 'acme-content',
    defaultBranch: 'main',
    expiresAt: '2027-03-24T10:00:00.000Z',
    fullName: 'acme/website',
  });
  github.listBranches.mockReset().mockResolvedValue(['main', 'develop']);
  github.branchHead.mockReset().mockResolvedValue('abc');
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: 'u1' };
    const log = (...args) => logged.push(JSON.stringify(args));
    req.log = { error: log, warn: log, info: log };
    next();
  });
  app.use('/api/cms', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}/api/cms/brands/${BRAND}/github`;
});

afterEach(() => new Promise((resolve) => server.close(resolve)));

const call = (method, body, path = '') =>
  fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });

describe('POST /github', () => {
  it('connects after GitHub checks the token, keeps it sealed, and never answers it', async () => {
    const res = await call('POST', { repository: 'https://github.com/acme/website', token: TOKEN });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain(TOKEN);
    const body = JSON.parse(text);
    expect(body.connection).toMatchObject({
      status: 'connected',
      repository: 'acme/website',
      account: 'acme-content',
      tokenExpiresAt: '2027-03-24T10:00:00.000Z',
      settings: defaultSettings({ branch: 'main' }),
    });
    expect(body.branches).toEqual(['main', 'develop']);
    expect(credentials.save).toHaveBeenCalledWith('cn1', { token: TOKEN }, { setBy: 'u1' });
    expect(JSON.stringify(rows)).not.toContain(TOKEN);
    expect(logged.join('')).not.toContain(TOKEN);
  });

  it('keeps where pages went when the same repository is connected again', async () => {
    const settings = { ...defaultSettings({ branch: 'develop', framework: 'hugo' }) };
    rows.push({
      id: 'cn1',
      brand_id: BRAND,
      provider: 'github',
      status: 'auth_failed',
      site_name: 'acme/website',
      site_url: 'https://github.com/acme/website',
      account: 'x',
      field_map: { ...settings, expiresAt: null },
    });
    const body = await (await call('POST', { repository: 'acme/website', token: TOKEN })).json();
    expect(body.kept).toBe(true);
    expect(body.connection.settings).toEqual(settings);
    expect(body.connection.status).toBe('connected');
  });

  it('answers GitHub’s refusal in our words', async () => {
    github.checkRepository.mockRejectedValue(new GitHubError('too_broad', 'Too broad.'));
    const res = await call('POST', { repository: 'acme/website', token: TOKEN });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'Too broad.', code: 'too_broad' });
    expect(rows).toEqual([]);
  });

  it('is for admins and managers', async () => {
    role = 'member';
    expect((await call('POST', { repository: 'acme/website', token: TOKEN })).status).toBe(403);
    expect(github.checkRepository).not.toHaveBeenCalled();
  });

  it('refuses a malformed repository before calling GitHub', async () => {
    const res = await call('POST', { repository: '../x', token: TOKEN });
    expect(res.status).toBe(400);
    expect(github.checkRepository).not.toHaveBeenCalled();
  });
});

describe('PUT /github', () => {
  beforeEach(() => {
    rows.push({
      id: 'cn1',
      brand_id: BRAND,
      provider: 'github',
      status: 'connected',
      site_name: 'acme/website',
      site_url: 'https://github.com/acme/website',
      account: 'acme-content',
      field_map: { ...defaultSettings({ branch: 'main' }), expiresAt: '2027-03-24T10:00:00.000Z' },
    });
  });

  it('saves where pages go, the branch checked with GitHub', async () => {
    const settings = { ...defaultSettings({ branch: 'develop', framework: 'docusaurus' }) };
    const res = await call('PUT', { settings });
    expect(res.status).toBe(200);
    expect((await res.json()).connection.settings).toEqual(settings);
    expect(github.branchHead).toHaveBeenCalledWith(expect.anything(), TOKEN, 'develop');
    expect(rows[0].field_map.expiresAt).toBe('2027-03-24T10:00:00.000Z');
  });

  it('refuses a path outside the folder or into .github', async () => {
    const settings = { ...defaultSettings({ branch: 'main' }), folder: '.github/workflows' };
    const res = await call('PUT', { settings });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('invalid_path');
    expect(github.branchHead).not.toHaveBeenCalled();
  });

  it('says when the branch is gone', async () => {
    github.branchHead.mockRejectedValue(new GitHubError('no_branch', 'Gone.'));
    expect((await call('PUT', { settings: defaultSettings({ branch: 'x' }) })).status).toBe(409);
  });
});

describe('GET and DELETE /github', () => {
  it('reads the connection for any member, without the token', async () => {
    role = 'member';
    rows.push({
      id: 'cn1',
      brand_id: BRAND,
      provider: 'github',
      status: 'connected',
      site_name: 'acme/website',
      site_url: 'https://github.com/acme/website',
      account: 'acme-content',
      field_map: {},
    });
    const body = await (await call('GET')).json();
    expect(body).toMatchObject({
      configured: true,
      connection: { repository: 'acme/website', settings: null },
    });
  });

  it('lists branches for admins and managers', async () => {
    rows.push({
      id: 'cn1',
      brand_id: BRAND,
      provider: 'github',
      site_name: 'acme/website',
      field_map: {},
    });
    expect(await (await call('GET', null, '/branches')).json()).toEqual({
      branches: ['main', 'develop'],
    });
    role = 'member';
    expect((await call('GET', null, '/branches')).status).toBe(403);
  });

  it('disconnects: the row (and its sealed token) goes', async () => {
    rows.push({ id: 'cn1', brand_id: BRAND, provider: 'github', site_name: 'acme/website' });
    expect(await (await call('DELETE')).json()).toEqual({ success: true });
    expect(rows).toEqual([]);
  });
});
