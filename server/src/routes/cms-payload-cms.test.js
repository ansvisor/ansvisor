import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * /api/cms/brands/:brandId/payload-cms (Send to CMS, #2162, 00737): a brand's
 * Payload site. Members read it; admins and managers connect a site with a
 * user's API key, checked with Payload first, pick the collection and fields
 * pages go to, and disconnect; the key is never kept in the clear, logged or
 * sent back.
 */

const BRAND = '33333333-3333-3333-3333-333333333333';
const KEY = 'a1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c8d';
const SIGN = { users: 'users', key: KEY };

let role;
let rows;
let configured;
const assertBrandAccess = vi.fn();
const credentials = { save: vi.fn(), read: vi.fn() };
const cms = { checkSite: vi.fn(), listCollections: vi.fn(), readCollection: vi.fn() };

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
vi.mock('../lib/cms/payload-cms.js', async (importOriginal) => ({
  ...(await importOriginal()),
  checkSite: (...args) => cms.checkSite(...args),
  listCollections: (...args) => cms.listCollections(...args),
  readCollection: (...args) => cms.readCollection(...args),
}));
const logCmsConnection = vi.fn();
vi.mock('../lib/activity-log.js', () => ({
  logCmsConnection: (...args) => logCmsConnection(...args),
}));
vi.mock('../middleware/rate-limiter.js', () => ({ cmsLimiter: (_req, _res, next) => next() }));

const { default: router } = await import('./cms-payload-cms.js');
const { PayloadCmsError } = await import('../lib/cms/payload-cms.js');

let server;
let base;
let logged;
const COLLECTION = {
  id: 'posts',
  fields: [
    { id: 'title', type: 'text' },
    { id: 'content', type: 'richtext' },
    { id: 'slug', type: 'text' },
    { id: 'meta.title', type: 'text' },
    { id: 'structuredData', type: 'json' },
  ],
};
const LISTED = { id: 'posts' };

beforeEach(async () => {
  role = 'manager';
  rows = [];
  logged = [];
  configured = true;
  assertBrandAccess.mockReset().mockResolvedValue({ orgId: 'o1' });
  credentials.save.mockReset().mockResolvedValue(undefined);
  logCmsConnection.mockReset().mockResolvedValue(undefined);
  credentials.read.mockReset().mockResolvedValue({ key: KEY });
  cms.checkSite.mockReset().mockResolvedValue(undefined);
  cms.listCollections.mockReset().mockResolvedValue([LISTED]);
  cms.readCollection.mockReset().mockResolvedValue(COLLECTION);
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
  base = `http://127.0.0.1:${server.address().port}/api/cms/brands/${BRAND}/payload-cms`;
});

afterEach(() => new Promise((resolve) => server.close(resolve)));

const call = (method, body, path = '') =>
  fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const SITE = 'https://acme.example';
const LIVE = 'https://acme.example/blog/{slug}';
const input = { siteUrl: 'acme.example/admin', usersSlug: '', key: ` ${KEY} ` };
const connectedRow = (extra = {}) => ({
  id: 'cn1',
  brand_id: BRAND,
  provider: 'payload_cms',
  status: 'connected',
  site_url: SITE,
  site_id: 'acme.example',
  site_name: 'acme.example',
  account: 'users',
  collection_id: 'posts',
  collection_name: 'posts',
  field_map: {
    fields: { title: { id: 'title', type: 'text' }, body: { id: 'content', type: 'richtext' } },
    liveUrl: LIVE,
  },
  created_at: '2026-12-27T10:00:00Z',
  updated_at: '2026-12-27T10:00:00Z',
  ...extra,
});
const settings = {
  collectionId: 'posts',
  fields: { title: 'title', body: 'content', metaTitle: 'meta.title', jsonLd: 'structuredData' },
  liveUrl: LIVE,
};

describe('GET', () => {
  it('reads the brand’s connection for any member, never a key', async () => {
    role = 'analyst';
    rows = [connectedRow()];
    expect(await (await call('GET')).json()).toEqual({
      configured: true,
      connection: {
        status: 'connected',
        siteUrl: SITE,
        siteName: 'acme.example',
        usersSlug: 'users',
        collectionId: 'posts',
        fields: {
          title: 'title',
          body: 'content',
          slug: '',
          excerpt: '',
          metaTitle: '',
          metaDescription: '',
          jsonLd: '',
        },
        liveUrl: LIVE,
        connectedAt: '2026-12-27T10:00:00Z',
        updatedAt: '2026-12-27T10:00:00Z',
      },
    });
    rows = [];
    expect(await (await call('GET')).json()).toEqual({ configured: true, connection: null });
  });
});

describe('POST', () => {
  it('checks the site, keeps the connection and seals the key, never answering with it', async () => {
    const res = await call('POST', input);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain(KEY);
    expect(JSON.parse(text).connection).toMatchObject({
      siteUrl: SITE,
      usersSlug: 'users',
      collectionId: null,
    });
    expect(cms.checkSite).toHaveBeenCalledWith(SITE, SIGN);
    expect(credentials.save).toHaveBeenCalledWith('cn1', { key: KEY }, { setBy: 'u1' });
    expect(JSON.stringify(rows)).not.toContain(KEY);
    expect(logCmsConnection).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'payload_cms', connected: true, site: 'acme.example' }),
    );
  });

  it('takes another users collection, and refuses what can’t be a slug', async () => {
    const { connection } = await (await call('POST', { ...input, usersSlug: 'admins' })).json();
    expect(connection.usersSlug).toBe('admins');
    expect(cms.checkSite).toHaveBeenCalledWith(SITE, { users: 'admins', key: KEY });
    expect((await call('POST', { ...input, usersSlug: 'a b' })).status).toBe(400);
  });

  it('keeps the collection and fields when the same site gets a new key', async () => {
    rows = [connectedRow()];
    const { connection } = await (await call('POST', input)).json();
    expect(connection).toMatchObject({ collectionId: 'posts', fields: { body: 'content' } });
    const other = await (await call('POST', { ...input, siteUrl: 'cms.other.example' })).json();
    expect(other.connection).toMatchObject({ collectionId: null, liveUrl: LIVE });
  });

  it('refuses a bad key before calling Payload, and says what Payload said', async () => {
    let res = await call('POST', { ...input, key: 'not-a-key' });
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain('not-a-key');
    expect(cms.checkSite).not.toHaveBeenCalled();
    cms.checkSite.mockRejectedValue(new PayloadCmsError('auth_failed', 'Payload refused it.'));
    res = await call('POST', input);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'auth_failed' });
    expect(rows).toHaveLength(0);
    expect(logged.join()).not.toContain(KEY);
  });

  it('is for admins and managers, on a server that can seal keys', async () => {
    role = 'analyst';
    expect((await call('POST', input)).status).toBe(403);
    role = 'manager';
    configured = false;
    expect(await (await call('POST', input)).json()).toMatchObject({ code: 'not_configured' });
  });

  it('marks the connection when its key can’t be sealed', async () => {
    credentials.save.mockRejectedValue(new Error('no key'));
    expect((await call('POST', input)).status).toBe(500);
    expect(rows[0].status).toBe('auth_failed');
  });
});

describe('collections', () => {
  it('lists them with the stored key, or says Payload doesn’t tell', async () => {
    rows = [connectedRow()];
    expect(await (await call('GET', undefined, '/collections')).json()).toEqual({
      collections: [LISTED],
    });
    expect(cms.listCollections).toHaveBeenCalledWith(SITE, SIGN);
    cms.listCollections.mockResolvedValue(null);
    expect(await (await call('GET', undefined, '/collections')).json()).toEqual({
      collections: null,
    });
    role = 'analyst';
    expect((await call('GET', undefined, '/collections')).status).toBe(403);
  });

  it('checks one by its slug, with the field names typed', async () => {
    rows = [connectedRow()];
    expect(await (await call('GET', undefined, '/collections/posts')).json()).toEqual({
      collection: COLLECTION,
    });
    await call('GET', undefined, '/collections/posts?field=lead&field=meta.title');
    expect(cms.readCollection).toHaveBeenLastCalledWith(SITE, SIGN, 'posts', {
      extra: ['lead', 'meta.title'],
    });
    const calls = cms.readCollection.mock.calls.length;
    const bad = await call('GET', undefined, '/collections/posts?field=a%5D%5Bb');
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ code: 'no_field' });
    const outside = '/collections/posts?field=constructor.prototype.polluted';
    expect((await call('GET', undefined, outside)).status).toBe(400);
    expect((await call('GET', undefined, '/collections/a%2Fb')).status).toBe(400);
    expect(cms.readCollection).toHaveBeenCalledTimes(calls);
    cms.readCollection.mockRejectedValue(new PayloadCmsError('no_drafts', 'Drafts are off.'));
    const res = await call('GET', undefined, '/collections/posts');
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'no_drafts' });
  });
});

describe('PUT', () => {
  it('saves the collection and the fields with their types', async () => {
    rows = [connectedRow({ collection_id: null, field_map: { fields: {} } })];
    const res = await call('PUT', settings);
    expect(res.status).toBe(200);
    expect((await res.json()).connection).toMatchObject({
      collectionId: 'posts',
      fields: { title: 'title', body: 'content', metaTitle: 'meta.title' },
    });
    expect(cms.readCollection).toHaveBeenCalledWith(SITE, SIGN, 'posts', {
      extra: ['title', 'content', 'meta.title', 'structuredData'],
    });
    expect(rows[0].field_map).toEqual({
      fields: {
        title: { id: 'title', type: 'text' },
        body: { id: 'content', type: 'richtext' },
        metaTitle: { id: 'meta.title', type: 'text' },
        jsonLd: { id: 'structuredData', type: 'json' },
      },
      liveUrl: LIVE,
    });
  });

  it('refuses a collection that would publish, and keeps what was saved', async () => {
    rows = [connectedRow()];
    cms.readCollection.mockRejectedValue(new PayloadCmsError('no_drafts', 'Drafts are off.'));
    expect(await (await call('PUT', settings)).json()).toMatchObject({ code: 'no_drafts' });
    expect(rows[0]).toEqual(connectedRow());
  });

  it('refuses a field not in the collection, of another kind, or picked twice', async () => {
    rows = [connectedRow()];
    for (const fields of [
      { ...settings.fields, slug: 'missing' },
      { ...settings.fields, title: 'content' },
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
      expect.objectContaining({ provider: 'payload_cms', connected: false }),
    );
  });
});
