import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * /api/cms/brands/:brandId/sanity (Send to CMS, #2160, 00738): a brand's
 * Sanity project. Members read it; admins and managers connect a dataset
 * with an API token, checked with Sanity first, pick the document type and
 * fields pages go to, and disconnect; the token is never
 * kept in the clear, logged or sent back.
 */

const BRAND = '33333333-3333-3333-3333-333333333333';
const TOKEN = `sk${'a1B2c3D4'.repeat(20)}`;

let role;
let rows;
let configured;
const assertBrandAccess = vi.fn();
const credentials = { save: vi.fn(), read: vi.fn() };
const st = { checkWrite: vi.fn(), listTypes: vi.fn(), readType: vi.fn() };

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
vi.mock('../lib/cms/sanity.js', async (importOriginal) => ({
  ...(await importOriginal()),
  checkWrite: (...args) => st.checkWrite(...args),
  listTypes: (...args) => st.listTypes(...args),
  readType: (...args) => st.readType(...args),
}));
const logCmsConnection = vi.fn();
vi.mock('../lib/activity-log.js', () => ({
  logCmsConnection: (...args) => logCmsConnection(...args),
}));
vi.mock('../middleware/rate-limiter.js', () => ({ cmsLimiter: (_req, _res, next) => next() }));

const { default: router } = await import('./cms-sanity.js');
const { SanityError } = await import('../lib/cms/sanity.js');

let server;
let base;
let logged;
const TYPE = {
  id: 'post',
  fields: [
    { id: 'body', type: 'blocks' },
    { id: 'mainImage', type: 'other' },
    { id: 'slug', type: 'slug' },
    { id: 'title', type: 'text' },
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
  st.checkWrite.mockReset().mockResolvedValue(undefined);
  st.listTypes.mockReset().mockResolvedValue(['author', 'post']);
  st.readType.mockReset().mockResolvedValue(TYPE);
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
  base = `http://127.0.0.1:${server.address().port}/api/cms/brands/${BRAND}/sanity`;
});

afterEach(() => new Promise((resolve) => server.close(resolve)));

const call = (method, body, path = '') =>
  fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const TARGET = { projectId: 'abc12345', dataset: 'production' };
const LIVE = 'https://acme.example/blog/{slug}';
const input = { projectId: ' abc12345 ', dataset: 'production', token: ` ${TOKEN} ` };
const connectedRow = (extra = {}) => ({
  id: 'cn1',
  brand_id: BRAND,
  provider: 'sanity',
  status: 'connected',
  site_id: 'abc12345',
  account: 'production',
  site_name: 'abc12345/production',
  collection_id: 'post',
  collection_name: 'post',
  field_map: {
    fields: { title: { id: 'title', type: 'text' }, body: { id: 'body', type: 'blocks' } },
    liveUrl: LIVE,
  },
  created_at: '2026-12-27T10:00:00Z',
  updated_at: '2026-12-27T10:00:00Z',
  ...extra,
});
const settings = {
  typeId: 'post',
  fields: { title: 'title', body: 'body', slug: 'slug', metaTitle: 'seoTitle' },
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
        ...TARGET,
        typeId: 'post',
        fields: {
          title: 'title',
          body: 'body',
          slug: '',
          excerpt: '',
          metaTitle: '',
          metaDescription: '',
          jsonLd: '',
        },
        bodyFormat: 'blocks',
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
  it('checks the project, keeps the connection and seals the token, never answering with it', async () => {
    const res = await call('POST', input);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain(TOKEN);
    expect(JSON.parse(text).connection).toMatchObject({ ...TARGET, typeId: null });
    expect(st.listTypes).toHaveBeenCalledWith(TARGET, TOKEN);
    expect(credentials.save).toHaveBeenCalledWith('cn1', { token: TOKEN }, { setBy: 'u1' });
    expect(JSON.stringify(rows)).not.toContain(TOKEN);
    expect(logCmsConnection).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'sanity', connected: true, site: 'abc12345/production' }),
    );
  });

  it('keeps the document type and fields when the same dataset gets a new token', async () => {
    rows = [connectedRow()];
    const { connection } = await (await call('POST', input)).json();
    expect(connection).toMatchObject({ typeId: 'post', liveUrl: LIVE });
    const other = await (await call('POST', { ...input, dataset: 'staging' })).json();
    expect(other.connection).toMatchObject({ dataset: 'staging', typeId: null, liveUrl: LIVE });
  });

  it('refuses a bad token, project or dataset before calling Sanity', async () => {
    for (const bad of [
      { token: 'not-a-token' },
      { projectId: 'x.evil.example/' },
      { dataset: '../a' },
    ]) {
      const res = await call('POST', { ...input, ...bad });
      expect(res.status).toBe(400);
      expect(await res.text()).not.toContain('not-a-token');
    }
    expect(st.listTypes).not.toHaveBeenCalled();
  });

  it('says what Sanity said, and keeps nothing', async () => {
    st.listTypes.mockRejectedValue(new SanityError('auth_failed', 'Sanity refused the token.'));
    const res = await call('POST', input);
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

describe('document types', () => {
  it('lists them with the stored token, for admins and managers', async () => {
    rows = [connectedRow()];
    expect(await (await call('GET', undefined, '/types')).json()).toEqual({
      types: ['author', 'post'],
    });
    expect(st.listTypes).toHaveBeenCalledWith(TARGET, TOKEN);
    role = 'analyst';
    expect((await call('GET', undefined, '/types')).status).toBe(403);
  });

  it('reads one’s fields by its name', async () => {
    rows = [connectedRow()];
    expect(await (await call('GET', undefined, '/types/post')).json()).toEqual({ type: TYPE });
    expect((await call('GET', undefined, '/types/sanity.imageAsset')).status).toBe(400);
  });
});

describe('PUT', () => {
  it('saves the type and its fields, once the token may write a draft of it', async () => {
    rows = [connectedRow({ collection_id: null, field_map: { fields: {} } })];
    const res = await call('PUT', settings);
    expect(res.status).toBe(200);
    expect((await res.json()).connection).toMatchObject({
      typeId: 'post',
      fields: settings.fields,
    });
    expect(st.checkWrite).toHaveBeenCalledWith(TARGET, TOKEN, 'post');
    expect(rows[0].field_map).toEqual({
      fields: {
        title: { id: 'title', type: 'text' },
        body: { id: 'body', type: 'blocks' },
        slug: { id: 'slug', type: 'slug' },
        // Typed: no document fills it.
        metaTitle: { id: 'seoTitle', type: 'text' },
      },
      liveUrl: LIVE,
    });
  });

  it('takes a body no document fills as the person says, and one they fill as it is', async () => {
    rows = [connectedRow()];
    const fields = { title: 'title', body: 'content' };
    await call('PUT', { ...settings, fields, bodyFormat: 'text' });
    expect(rows[0].field_map.fields.body).toEqual({ id: 'content', type: 'text' });
    await call('PUT', { ...settings, bodyFormat: 'text' });
    expect(rows[0].field_map.fields.body).toEqual({ id: 'body', type: 'blocks' });
  });

  it('refuses a field of another kind, a path, or one picked twice', async () => {
    rows = [connectedRow()];
    for (const fields of [
      { ...settings.fields, metaTitle: 'mainImage' },
      { ...settings.fields, metaTitle: 'seo.title' },
      { ...settings.fields, metaTitle: '_id' },
      { ...settings.fields, title: 'body' },
      { ...settings.fields, slug: 'title' },
    ]) {
      const res = await call('PUT', { ...settings, fields });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: 'invalid_field' });
    }
    expect(rows[0]).toEqual(connectedRow());
  });

  it('keeps what was saved when the token can only read', async () => {
    rows = [connectedRow()];
    st.checkWrite.mockRejectedValue(new SanityError('no_access', 'The token isn’t allowed.'));
    const res = await call('PUT', settings);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'no_access' });
    expect(rows[0]).toEqual(connectedRow());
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
      expect.objectContaining({ provider: 'sanity', connected: false }),
    );
  });
});
