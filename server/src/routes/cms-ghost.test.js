import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * /api/cms/brands/:brandId/ghost (Send to CMS, #2157, 00698): a brand's
 * Ghost connection. Members read it; admins and managers connect a site with
 * an Admin API key, checked with the site first, and disconnect; the key is
 * never kept in the clear, logged or sent back.
 */

const BRAND = '33333333-3333-3333-3333-333333333333';
const KEY = `6489a1b2c3d4e5f6a7b8c9d0:${'ab'.repeat(32)}`;

let role;
let rows;
let configured;
const assertBrandAccess = vi.fn();
const credentials = { save: vi.fn(), read: vi.fn() };
const ghost = { checkSite: vi.fn() };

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
        created_at: '2026-10-27T10:00:00Z',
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
    eq: (col, value) => {
      filters.push([col, value]);
      return chain;
    },
    upsert: (row) => {
      write = { kind: 'upsert', row };
      return chain;
    },
    update: (fields) => {
      write = { kind: 'update', fields };
      return chain;
    },
    delete: () => {
      write = { kind: 'delete' };
      return chain;
    },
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
vi.mock('../lib/cms/ghost.js', async (importOriginal) => ({
  ...(await importOriginal()),
  checkSite: (...args) => ghost.checkSite(...args),
}));
const logCmsConnection = vi.fn();
vi.mock('../lib/activity-log.js', () => ({
  logCmsConnection: (...args) => logCmsConnection(...args),
}));
vi.mock('../middleware/rate-limiter.js', () => ({ cmsLimiter: (_req, _res, next) => next() }));

const { default: router } = await import('./cms-ghost.js');
const { GhostError } = await import('../lib/cms/ghost.js');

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
  logCmsConnection.mockReset().mockResolvedValue(undefined);
  ghost.checkSite
    .mockReset()
    .mockResolvedValue({ siteName: 'Acme Journal', siteUrl: 'https://journal.acme.example/' });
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
  base = `http://127.0.0.1:${server.address().port}/api/cms/brands/${BRAND}/ghost`;
});

afterEach(() => new Promise((resolve) => server.close(resolve)));

const call = (method, body) =>
  fetch(base, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const input = { siteUrl: 'acme.ghost.io/ghost/', adminKey: ` ${KEY} ` };
const connectedRow = (extra = {}) => ({
  id: 'cn1',
  brand_id: BRAND,
  provider: 'ghost',
  status: 'connected',
  site_url: 'https://acme.ghost.io',
  site_name: 'Acme Journal',
  created_at: '2026-12-20T10:00:00Z',
  updated_at: '2026-12-20T10:00:00Z',
  ...extra,
});

describe('GET', () => {
  it('reads the brand’s connection for any member, never a key', async () => {
    role = 'analyst';
    rows = [connectedRow()];
    expect(await (await call('GET')).json()).toEqual({
      configured: true,
      connection: {
        status: 'connected',
        siteUrl: 'https://acme.ghost.io',
        siteName: 'Acme Journal',
        connectedAt: '2026-12-20T10:00:00Z',
        updatedAt: '2026-12-20T10:00:00Z',
      },
    });
    configured = false;
    rows = [];
    expect(await (await call('GET')).json()).toEqual({ configured: false, connection: null });
  });
});

describe('POST', () => {
  it('checks the site, keeps the connection and seals the key, never answering with it', async () => {
    const res = await call('POST', input);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain('abab');
    expect(JSON.parse(text).connection).toMatchObject({
      status: 'connected',
      siteUrl: 'https://acme.ghost.io',
      siteName: 'Acme Journal',
    });
    expect(ghost.checkSite).toHaveBeenCalledWith('https://acme.ghost.io', {
      id: '6489a1b2c3d4e5f6a7b8c9d0',
      secret: 'ab'.repeat(32),
    });
    expect(rows).toEqual([
      expect.objectContaining({
        brand_id: BRAND,
        provider: 'ghost',
        site_url: 'https://acme.ghost.io',
        status: 'connected',
        connected_by: 'u1',
      }),
    ]);
    expect(JSON.stringify(rows)).not.toContain('abab');
    expect(credentials.save).toHaveBeenCalledWith('cn1', { adminKey: KEY }, { setBy: 'u1' });
    expect(logCmsConnection).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'ghost', connected: true, site: 'Acme Journal' }),
    );
  });

  it('replaces a refused key, connected again', async () => {
    rows = [connectedRow({ status: 'auth_failed' })];
    await call('POST', input);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('connected');
  });

  it('asks to connect again when the key can’t be kept', async () => {
    credentials.save.mockRejectedValueOnce(new Error('brand_cms_credentials write: 42501'));
    const res = await call('POST', input);
    expect(res.status).toBe(500);
    expect(rows[0].status).toBe('auth_failed');
  });

  it('keeps nothing when the site refuses, and says why in its words', async () => {
    ghost.checkSite.mockRejectedValueOnce(
      new GhostError('auth_failed', 'Ghost refused the Admin API key.', 401),
    );
    const res = await call('POST', input);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: 'Ghost refused the Admin API key.',
      code: 'auth_failed',
    });
    expect(rows).toEqual([]);
    expect(credentials.save).not.toHaveBeenCalled();
  });

  it('refuses an http address or a Content API key before calling the site', async () => {
    for (const body of [
      { ...input, siteUrl: 'http://acme.ghost.io' },
      { ...input, adminKey: '22444f78447824223cefc48062aaaaaaaaaaaaaaaa' },
    ]) {
      const res = await call('POST', body);
      expect(res.status).toBe(400);
      expect((await res.json()).code).toBe('invalid');
    }
    expect(ghost.checkSite).not.toHaveBeenCalled();
  });

  it('asks for both fields', async () => {
    for (const body of [{}, { ...input, adminKey: 'short' }, { ...input, siteUrl: '' }]) {
      expect((await call('POST', body)).status).toBe(400);
    }
    expect(ghost.checkSite).not.toHaveBeenCalled();
  });

  it('is for admins and managers', async () => {
    role = 'analyst';
    expect((await call('POST', input)).status).toBe(403);
    expect(ghost.checkSite).not.toHaveBeenCalled();
  });

  it('says Ghost isn’t set up on a server that can’t keep a key', async () => {
    configured = false;
    const res = await call('POST', input);
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe('not_configured');
  });

  it('logs a crash by name only', async () => {
    ghost.checkSite.mockRejectedValueOnce(new Error(`bad ${KEY}`));
    const res = await call('POST', input);
    expect(res.status).toBe(500);
    expect(logged.join('')).not.toContain('abab');
  });
});

describe('DELETE', () => {
  it('removes the connection, its key with it', async () => {
    rows = [connectedRow()];
    expect(await (await call('DELETE')).json()).toEqual({ success: true });
    expect(rows).toEqual([]);
    expect(logCmsConnection).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'ghost', connected: false }),
    );
  });

  it('is for admins and managers', async () => {
    role = 'analyst';
    rows = [connectedRow()];
    expect((await call('DELETE')).status).toBe(403);
    expect(rows).toHaveLength(1);
  });
});
