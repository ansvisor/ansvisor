import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * /api/cms/brands/:brandId/contentful (Send to CMS, #2158, 00699): a brand's
 * Contentful space. Members read it; admins and managers connect a space
 * with a personal access token, checked with Contentful first, pick the
 * content type and fields pages go to, and disconnect; the token is never
 * kept in the clear, logged or sent back.
 */

const BRAND = '33333333-3333-3333-3333-333333333333';
const TOKEN = 'CFPAT-abcdefghijklmnopqrstuvwxyz0123456789';

let role;
let rows;
let configured;
const assertBrandAccess = vi.fn();
const credentials = { save: vi.fn(), read: vi.fn() };
const cf = { checkSpace: vi.fn(), listContentTypes: vi.fn(), readContentType: vi.fn() };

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
vi.mock('../lib/cms/contentful.js', async (importOriginal) => ({
  ...(await importOriginal()),
  checkSpace: (...args) => cf.checkSpace(...args),
  listContentTypes: (...args) => cf.listContentTypes(...args),
  readContentType: (...args) => cf.readContentType(...args),
}));
const logCmsConnection = vi.fn();
vi.mock('../lib/activity-log.js', () => ({
  logCmsConnection: (...args) => logCmsConnection(...args),
}));
vi.mock('../middleware/rate-limiter.js', () => ({ cmsLimiter: (_req, _res, next) => next() }));

const { default: router } = await import('./cms-contentful.js');
const { ContentfulError } = await import('../lib/cms/contentful.js');

let server;
let base;
let logged;
const TYPE = {
  id: 'blogPost',
  name: 'Blog post',
  fields: [
    { id: 'title', name: 'Title', type: 'Symbol' },
    { id: 'body', name: 'Body', type: 'RichText' },
    { id: 'slug', name: 'Slug', type: 'Symbol' },
    { id: 'summary', name: 'Summary', type: 'Text' },
  ],
};

beforeEach(async () => {
  role = 'manager';
  rows = [];
  logged = [];
  configured = true;
  assertBrandAccess.mockReset().mockResolvedValue({ orgId: 'o1' });
  credentials.save.mockReset().mockResolvedValue(undefined);
  logCmsConnection.mockReset().mockResolvedValue(undefined);
  credentials.read.mockReset().mockResolvedValue({ token: TOKEN });
  cf.checkSpace.mockReset().mockResolvedValue({ spaceName: 'Acme Marketing', locale: 'en-US' });
  cf.listContentTypes.mockReset().mockResolvedValue([TYPE]);
  cf.readContentType.mockReset().mockResolvedValue(TYPE);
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
  base = `http://127.0.0.1:${server.address().port}/api/cms/brands/${BRAND}/contentful`;
});

afterEach(() => new Promise((resolve) => server.close(resolve)));

const call = (method, body, path = '') =>
  fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const input = { spaceId: 'a1b2c3d4e5f6', environment: 'master', region: 'eu', token: ` ${TOKEN} ` };
const connectedRow = (extra = {}) => ({
  id: 'cn1',
  brand_id: BRAND,
  provider: 'contentful',
  status: 'connected',
  site_id: 'a1b2c3d4e5f6',
  site_name: 'Acme Marketing',
  collection_id: 'blogPost',
  collection_name: 'Blog post',
  field_map: {
    region: 'eu',
    environment: 'master',
    locale: 'en-US',
    fields: { title: { id: 'title', type: 'Symbol' }, body: { id: 'body', type: 'RichText' } },
    liveUrl: 'https://acme.example/blog/{slug}',
  },
  created_at: '2026-12-20T10:00:00Z',
  updated_at: '2026-12-20T10:00:00Z',
  ...extra,
});
const settings = {
  contentTypeId: 'blogPost',
  fields: { title: 'title', body: 'body', slug: 'slug', excerpt: 'summary' },
  liveUrl: 'https://acme.example/blog/{slug}',
};

describe('GET', () => {
  it('reads the brand’s connection for any member, never a token', async () => {
    role = 'analyst';
    rows = [connectedRow()];
    const body = await (await call('GET')).json();
    expect(body).toEqual({
      configured: true,
      connection: {
        status: 'connected',
        spaceId: 'a1b2c3d4e5f6',
        spaceName: 'Acme Marketing',
        environment: 'master',
        region: 'eu',
        contentTypeId: 'blogPost',
        contentTypeName: 'Blog post',
        fields: {
          title: 'title',
          body: 'body',
          slug: '',
          excerpt: '',
          metaTitle: '',
          metaDescription: '',
        },
        bodyType: 'RichText',
        liveUrl: 'https://acme.example/blog/{slug}',
        connectedAt: '2026-12-20T10:00:00Z',
        updatedAt: '2026-12-20T10:00:00Z',
      },
    });
    rows = [];
    expect(await (await call('GET')).json()).toEqual({ configured: true, connection: null });
  });
});

describe('POST', () => {
  it('checks the space, keeps the connection and seals the token, never answering with it', async () => {
    const res = await call('POST', input);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain('CFPAT');
    expect(JSON.parse(text).connection).toMatchObject({
      spaceName: 'Acme Marketing',
      region: 'eu',
      contentTypeId: null,
    });
    expect(cf.checkSpace).toHaveBeenCalledWith(
      { region: 'eu', space: 'a1b2c3d4e5f6', environment: 'master' },
      TOKEN,
    );
    expect(credentials.save).toHaveBeenCalledWith('cn1', { token: TOKEN }, { setBy: 'u1' });
    expect(rows[0]).not.toHaveProperty('token');
    expect(logCmsConnection).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'contentful', connected: true }),
    );
  });

  it('keeps the content type and fields when the same space gets a new token', async () => {
    rows = [connectedRow()];
    const { connection } = await (await call('POST', input)).json();
    expect(connection).toMatchObject({ contentTypeId: 'blogPost', bodyType: 'RichText' });
    const other = await (await call('POST', { ...input, spaceId: 'zzz999' })).json();
    expect(other.connection).toMatchObject({ contentTypeId: null, bodyType: null });
    expect(other.connection.liveUrl).toBe('https://acme.example/blog/{slug}');
  });

  it('refuses a bad token before calling Contentful, and says what Contentful said', async () => {
    let res = await call('POST', { ...input, token: 'not-a-contentful-token-at-all' });
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain('not-a-contentful');
    expect(cf.checkSpace).not.toHaveBeenCalled();
    cf.checkSpace.mockRejectedValue(
      new ContentfulError('auth_failed', 'Contentful refused the access token.'),
    );
    res = await call('POST', input);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'auth_failed' });
    expect(rows).toHaveLength(0);
    expect(logged.join()).not.toContain('CFPAT');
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

describe('content types', () => {
  it('lists the environment’s content types with the stored token', async () => {
    rows = [connectedRow()];
    expect(await (await call('GET', undefined, '/content-types')).json()).toEqual({
      contentTypes: [TYPE],
    });
    expect(cf.listContentTypes).toHaveBeenCalledWith(
      { region: 'eu', space: 'a1b2c3d4e5f6', environment: 'master' },
      TOKEN,
    );
    credentials.read.mockResolvedValue(null);
    expect(await (await call('GET', undefined, '/content-types')).json()).toMatchObject({
      code: 'auth_failed',
    });
  });
});

describe('PUT', () => {
  it('saves the content type and the fields, with their types', async () => {
    rows = [
      connectedRow({
        collection_id: null,
        field_map: { region: 'eu', environment: 'master', locale: 'en-US', fields: {} },
      }),
    ];
    const res = await call('PUT', settings);
    expect(res.status).toBe(200);
    expect((await res.json()).connection).toMatchObject({
      contentTypeId: 'blogPost',
      contentTypeName: 'Blog post',
      fields: { title: 'title', body: 'body', slug: 'slug', excerpt: 'summary' },
      bodyType: 'RichText',
    });
    expect(rows[0].field_map).toEqual({
      region: 'eu',
      environment: 'master',
      locale: 'en-US',
      fields: {
        title: { id: 'title', type: 'Symbol' },
        body: { id: 'body', type: 'RichText' },
        slug: { id: 'slug', type: 'Symbol' },
        excerpt: { id: 'summary', type: 'Text' },
      },
      liveUrl: 'https://acme.example/blog/{slug}',
    });
  });

  it('refuses a field not in the type, of another kind, or picked twice', async () => {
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
      expect.objectContaining({ provider: 'contentful', connected: false }),
    );
  });
});
