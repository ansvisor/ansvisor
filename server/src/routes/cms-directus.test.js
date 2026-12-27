import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * /api/cms/brands/:brandId/directus (Send to CMS, #2163, 00736): a brand's
 * Directus project. Members read it; admins and managers connect one with a
 * static token, checked with Directus first, pick the collection, its fields
 * and its draft status, and disconnect; the token is never
 * kept in the clear, logged or sent back.
 */

const BRAND = '33333333-3333-3333-3333-333333333333';
const TOKEN = 'Ab3dEf6hIj9kLm2nOp5qRs8tUv1wXy4z';

let role;
let rows;
let configured;
const assertBrandAccess = vi.fn();
const credentials = { save: vi.fn(), read: vi.fn() };
const dx = { checkSite: vi.fn(), listCollections: vi.fn() };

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
vi.mock('../lib/cms/directus.js', async (importOriginal) => ({
  ...(await importOriginal()),
  checkSite: (...args) => dx.checkSite(...args),
  listCollections: (...args) => dx.listCollections(...args),
}));
const logCmsConnection = vi.fn();
vi.mock('../lib/activity-log.js', () => ({
  logCmsConnection: (...args) => logCmsConnection(...args),
}));
vi.mock('../middleware/rate-limiter.js', () => ({ cmsLimiter: (_req, _res, next) => next() }));

const { default: router } = await import('./cms-directus.js');
const { DirectusError } = await import('../lib/cms/directus.js');

let server;
let base;
let logged;
const ARTICLES = {
  id: 'articles',
  key: 'id',
  fields: [
    { id: 'title', type: 'string', max: 80 },
    { id: 'body', type: 'html' },
    { id: 'slug', type: 'string' },
    { id: 'summary', type: 'text' },
    { id: 'structured', type: 'json' },
  ],
  statuses: [{ id: 'status', values: ['draft', 'published', 'archived'] }],
};
const STATUS = { field: 'status', draft: 'draft', published: 'published' };

beforeEach(async () => {
  role = 'manager';
  rows = [];
  logged = [];
  configured = true;
  assertBrandAccess.mockReset().mockResolvedValue({ orgId: 'o1' });
  credentials.save.mockReset().mockResolvedValue(undefined);
  logCmsConnection.mockReset().mockResolvedValue(undefined);
  credentials.read.mockReset().mockResolvedValue({ token: TOKEN });
  dx.checkSite.mockReset().mockResolvedValue(undefined);
  dx.listCollections.mockReset().mockResolvedValue([ARTICLES]);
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
  base = `http://127.0.0.1:${server.address().port}/api/cms/brands/${BRAND}/directus`;
});

afterEach(() => new Promise((resolve) => server.close(resolve)));

const call = (method, body, path = '') =>
  fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const SITE = 'https://cms.acme.example';
const LIVE = 'https://acme.example/blog/{slug}';
const input = { siteUrl: 'cms.acme.example/admin', token: ` ${TOKEN} ` };
const connectedRow = (extra = {}) => ({
  id: 'cn1',
  brand_id: BRAND,
  provider: 'directus',
  status: 'connected',
  site_url: SITE,
  site_id: 'cms.acme.example',
  site_name: 'cms.acme.example',
  collection_id: 'articles',
  collection_name: 'articles',
  field_map: {
    key: 'id',
    fields: { title: { id: 'title', type: 'string' }, body: { id: 'body', type: 'html' } },
    status: STATUS,
    liveUrl: LIVE,
  },
  created_at: '2026-12-26T10:00:00Z',
  updated_at: '2026-12-26T10:00:00Z',
  ...extra,
});
const settings = {
  collectionId: 'articles',
  fields: { title: 'title', body: 'body', slug: 'slug', jsonLd: 'structured' },
  status: STATUS,
  liveUrl: LIVE,
};

describe('GET', () => {
  it('reads the brand’s connection for any member, never a token', async () => {
    role = 'analyst';
    rows = [connectedRow()];
    expect(await (await call('GET')).json()).toEqual({
      configured: true,
      connection: {
        status: 'connected',
        siteUrl: SITE,
        siteName: 'cms.acme.example',
        collectionId: 'articles',
        draftStatus: STATUS,
        fields: {
          title: 'title',
          body: 'body',
          slug: '',
          excerpt: '',
          metaTitle: '',
          metaDescription: '',
          jsonLd: '',
        },
        liveUrl: LIVE,
        connectedAt: '2026-12-26T10:00:00Z',
        updatedAt: '2026-12-26T10:00:00Z',
      },
    });
    rows = [];
    expect(await (await call('GET')).json()).toEqual({ configured: true, connection: null });
  });
});

describe('POST', () => {
  it('checks the site, keeps the connection and seals the token, never answering with it', async () => {
    const res = await call('POST', input);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain(TOKEN);
    expect(JSON.parse(text).connection).toMatchObject({ siteUrl: SITE, collectionId: null });
    expect(dx.checkSite).toHaveBeenCalledWith(SITE, TOKEN);
    expect(credentials.save).toHaveBeenCalledWith('cn1', { token: TOKEN }, { setBy: 'u1' });
    expect(JSON.stringify(rows)).not.toContain(TOKEN);
    expect(logCmsConnection).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'directus', connected: true, site: 'cms.acme.example' }),
    );
  });

  it('keeps the collection and fields when the same project gets a new token', async () => {
    rows = [connectedRow()];
    const { connection } = await (await call('POST', input)).json();
    expect(connection).toMatchObject({ collectionId: 'articles', draftStatus: STATUS });
    const other = await (await call('POST', { ...input, siteUrl: 'cms.other.example' })).json();
    expect(other.connection).toMatchObject({
      collectionId: null,
      draftStatus: null,
      liveUrl: LIVE,
    });
  });

  it('refuses a bad token before calling Directus, and says what Directus said', async () => {
    let res = await call('POST', { ...input, token: 'not-a-token' });
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain('not-a-token');
    expect(dx.checkSite).not.toHaveBeenCalled();
    dx.checkSite.mockRejectedValue(new DirectusError('auth_failed', 'Directus refused the token.'));
    res = await call('POST', input);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'auth_failed' });
    expect(rows).toHaveLength(0);
    expect(logged.join()).not.toContain(TOKEN);
  });

  it('is for admins and managers, on a server that can seal tokens', async () => {
    role = 'analyst';
    expect((await call('POST', input)).status).toBe(403);
    role = 'manager';
    configured = false;
    expect(await (await call('POST', input)).json()).toMatchObject({ code: 'not_configured' });
  });

  it('marks the connection when its token can’t be sealed', async () => {
    credentials.save.mockRejectedValue(new Error('no key'));
    expect((await call('POST', input)).status).toBe(500);
    expect(rows[0].status).toBe('auth_failed');
  });
});

describe('collections', () => {
  it('lists them with the stored token, for admins and managers', async () => {
    rows = [connectedRow()];
    const { key: _key, ...shown } = ARTICLES;
    expect(await (await call('GET', undefined, '/collections')).json()).toEqual({
      collections: [shown],
    });
    expect(dx.listCollections).toHaveBeenCalledWith(SITE, TOKEN);
    dx.listCollections.mockRejectedValue(new DirectusError('no_access', 'Not allowed.', 403));
    expect(await (await call('GET', undefined, '/collections')).json()).toMatchObject({
      code: 'no_access',
    });
    role = 'analyst';
    expect((await call('GET', undefined, '/collections')).status).toBe(403);
  });
});

describe('PUT', () => {
  it('saves the collection, its key, its fields with their types and its draft status', async () => {
    rows = [connectedRow({ collection_id: null, field_map: { fields: {} } })];
    const res = await call('PUT', settings);
    expect(res.status).toBe(200);
    expect((await res.json()).connection).toMatchObject({
      collectionId: 'articles',
      fields: { title: 'title', body: 'body', slug: 'slug', jsonLd: 'structured' },
      draftStatus: STATUS,
    });
    expect(rows[0].field_map).toEqual({
      key: 'id',
      fields: {
        title: { id: 'title', type: 'string', max: 80 },
        body: { id: 'body', type: 'html' },
        slug: { id: 'slug', type: 'string' },
        jsonLd: { id: 'structured', type: 'json' },
      },
      status: STATUS,
      liveUrl: LIVE,
    });
  });

  it('refuses a collection without a status field, or that isn’t there, keeping what was saved', async () => {
    rows = [connectedRow()];
    dx.listCollections.mockResolvedValue([{ ...ARTICLES, statuses: [] }]);
    expect(await (await call('PUT', settings)).json()).toMatchObject({ code: 'no_status' });
    dx.listCollections.mockResolvedValue([]);
    expect(await (await call('PUT', settings)).json()).toMatchObject({ code: 'not_found' });
    expect(rows[0]).toEqual(connectedRow());
  });

  it('refuses a status that isn’t the collection’s, or one value for both', async () => {
    rows = [connectedRow()];
    for (const status of [
      { ...STATUS, field: 'title' },
      { ...STATUS, draft: 'in_review' },
      { ...STATUS, published: 'live' },
      { ...STATUS, published: 'draft' },
    ]) {
      const res = await call('PUT', { ...settings, status });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: 'invalid_status' });
    }
    const { status: _none, ...rest } = settings;
    expect(await (await call('PUT', rest)).json()).toMatchObject({ code: 'invalid' });
    expect(rows[0]).toEqual(connectedRow());
  });

  it('refuses a field not in the collection, of another kind, or picked twice', async () => {
    rows = [connectedRow()];
    for (const fields of [
      { ...settings.fields, slug: 'missing' },
      { ...settings.fields, body: 'title' },
      { ...settings.fields, slug: 'title' },
    ]) {
      const res = await call('PUT', { ...settings, fields });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: 'invalid_field' });
    }
  });

  it('wants a live address holding {slug}, and a connection', async () => {
    rows = [connectedRow()];
    expect(
      await (await call('PUT', { ...settings, liveUrl: 'https://acme.example/blog' })).json(),
    ).toMatchObject({ code: 'invalid_live_url' });
    rows = [];
    expect((await call('PUT', settings)).status).toBe(404);
  });
});

describe('DELETE', () => {
  it('removes the connection and logs it', async () => {
    rows = [connectedRow()];
    expect(await (await call('DELETE')).json()).toEqual({ success: true });
    expect(rows).toHaveLength(0);
    expect(logCmsConnection).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'directus', connected: false }),
    );
  });
});
