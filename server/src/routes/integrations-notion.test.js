import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import created from '../lib/__fixtures__/notion/pages-create.json' with { type: 'json' };

/**
 * Notion is each person's own sign-in, as Google Docs is (#2174): Settings ›
 * Integrations connects, reads and removes only the caller's account under
 * their own Composio entity, with no workspace row, and a send from a brand
 * the caller can access creates a new page only with that account.
 */

const BRAND = '22222222-2222-4222-8222-222222222222';
const OWN = 'notion_org-1_u1';

let role;
const writes = [];
const access = vi.fn();
const configured = vi.fn(() => true);
const proxy = vi.fn();
const getActiveConnection = vi.fn();
const listActiveConnections = vi.fn();
const deleteConnection = vi.fn();
const initiateConnection = vi.fn();

vi.mock('../config/supabase.js', () => ({
  default: {
    from: (table) => {
      const chain = {
        select: () => chain,
        upsert: (payload) => (writes.push({ table, upsert: payload }), chain),
        update: (payload) => (writes.push({ table, update: payload }), chain),
        delete: () => (writes.push({ table, delete: true }), chain),
        eq: () => chain,
        is: () => chain,
        single: async () => ({ data: { organization_id: 'org-1', role }, error: null }),
        maybeSingle: async () => ({ data: null, error: null }),
        then: (resolve) => resolve({ data: [], error: null }),
      };
      return chain;
    },
  },
}));
vi.mock('../lib/composio.js', () => ({
  PROVIDERS: {},
  entityIdFor: (orgId) => `org_${orgId}`,
  isKnownProvider: () => true,
  isComposioConfigured: (...args) => configured(...args),
  proxyRequest: (...args) => proxy(...args),
  initiateConnection: (...args) => initiateConnection(...args),
  getActiveConnection: (...args) => getActiveConnection(...args),
  listActiveConnections: (...args) => listActiveConnections(...args),
  deleteConnection: (...args) => deleteConnection(...args),
  connectedAccountStatus: vi.fn(),
  listGscSites: vi.fn(),
  listGaProperties: vi.fn(),
}));
vi.mock('../lib/brand-integrations.js', () => ({
  BRAND_GOOGLE_PROVIDERS: ['google-search-console', 'google-analytics'],
  brandConnection: vi.fn(),
}));
vi.mock('../lib/ga-sync.js', () => ({ runGaSync: vi.fn() }));
vi.mock('../lib/gsc-sync.js', () => ({ runGscSync: vi.fn() }));
vi.mock('../lib/page-opportunities.js', () => ({ detectPageOpportunitiesInWindow: vi.fn() }));
vi.mock('../lib/access.js', () => ({
  assertBrandAccess: (...args) => access(...args),
  assertAllBrands: vi.fn(),
  assertEveryBrand: vi.fn(),
  brandAccessOf: vi.fn(),
}));

let server;
let baseUrl;

beforeAll(async () => {
  const { default: router } = await import('./integrations.js');
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: 'u1' };
    req.log = { error: vi.fn(), info: vi.fn() };
    next();
  });
  app.use('/api/integrations', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/api/integrations`;
});

afterAll(() => new Promise((resolve) => server.close(resolve)));

const brand = (over = {}) => ({ id: BRAND, organization_id: 'org-1', is_demo: false, ...over });

beforeEach(() => {
  role = 'viewer';
  writes.length = 0;
  access.mockReset().mockResolvedValue({ brand: brand(), role: 'viewer' });
  configured.mockReset().mockReturnValue(true);
  proxy.mockReset();
  // Only the caller's own entity holds an active Notion account.
  getActiveConnection
    .mockReset()
    .mockImplementation(async (_p, entity, id) =>
      entity === OWN && (!id || id === 'ca_own') ? { id: 'ca_own' } : null,
    );
  listActiveConnections
    .mockReset()
    .mockImplementation(async (_p, entity) => (entity === OWN ? [{ id: 'ca_own' }] : []));
  deleteConnection.mockReset();
  initiateConnection.mockReset().mockResolvedValue({
    redirectUrl: 'https://hosted.test/sign-in',
    connectedAccountId: 'ca_new',
  });
});

const post = (path, body) =>
  fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

describe('Settings › Integrations: the caller’s own Notion sign-in', () => {
  it('reads only the caller’s own account and writes no workspace row', async () => {
    const res = await fetch(`${baseUrl}/notion/status`);
    expect(await res.json()).toEqual({
      configured: true,
      status: 'connected',
      accountId: 'ca_own',
    });
    expect(getActiveConnection).toHaveBeenCalledWith('notion', OWN);
    expect(writes).toEqual([]);
  });

  it('lets any member connect, under their own entity, with no workspace row', async () => {
    const callbackUrl = 'http://localhost:3000/dashboard/settings?tab=integrations';
    const res = await post('/notion/connect', { callbackUrl });
    expect(res.status).toBe(200);
    expect(initiateConnection).toHaveBeenCalledWith('notion', OWN, callbackUrl);
    expect(writes).toEqual([]);
  });

  it('disconnects only the caller’s own accounts', async () => {
    const res = await fetch(`${baseUrl}/notion`, { method: 'DELETE' });
    expect(res.status).toBe(200);
    expect(listActiveConnections).toHaveBeenCalledWith('notion', OWN);
    expect(deleteConnection.mock.calls).toEqual([['ca_own']]);
    expect(writes).toEqual([]);
  });
});

describe('Send a brief or draft to Notion', () => {
  const path = `/notion/brands/${BRAND}`;
  const body = {
    accountId: 'ca_own',
    title: 'Best running shoes',
    blocks: [
      { kind: 'heading', level: 1, runs: [{ text: 'Best running shoes' }] },
      { kind: 'paragraph', runs: [{ text: 'Support first.' }] },
    ],
  };
  const PAGE = 'https://www.notion.so/598337872cf94fdf8782e53db20768a5';

  it('says which of the caller’s accounts the send uses', async () => {
    expect(await (await fetch(baseUrl + path + '/status')).json()).toEqual({
      configured: true,
      accountId: 'ca_own',
    });
  });

  it('creates a new page with the caller’s own account, every time', async () => {
    proxy.mockResolvedValue(created);
    for (let i = 0; i < 2; i += 1) {
      const res = await post(path + '/page', body);
      expect(res.status).toBe(200);
      expect((await res.json()).url).toBe(PAGE);
    }
    expect(getActiveConnection).toHaveBeenCalledWith('notion', OWN, 'ca_own');
    // Two sends: two page creates, never a write to an earlier page.
    expect(proxy.mock.calls.map(([account, r]) => [account, r.method, r.endpoint])).toEqual([
      ['ca_own', 'POST', 'https://api.notion.com/v1/pages'],
      ['ca_own', 'POST', 'https://api.notion.com/v1/pages'],
    ]);
  });

  it('refuses another person’s account id, with nothing sent to Notion', async () => {
    const res = await post(path + '/page', { ...body, accountId: 'ca_someone_else' });
    expect(res.status).toBe(409);
    expect(proxy).not.toHaveBeenCalled();
  });

  it('refuses a brand the caller can’t access before reading any account', async () => {
    access.mockRejectedValueOnce(Object.assign(new Error(), { status: 403 }));
    expect((await post(path + '/page', body)).status).toBe(403);
    expect(getActiveConnection).not.toHaveBeenCalled();
  });

  it('offers nothing on an unconfigured install or the demo brand', async () => {
    configured.mockReturnValue(false);
    expect(await (await fetch(baseUrl + path + '/status')).json()).toEqual({
      configured: false,
      accountId: null,
    });
    expect((await post(path + '/page', body)).status).toBe(409);
    configured.mockReturnValue(true);
    access.mockResolvedValue({ brand: brand({ is_demo: true }), role: 'viewer' });
    expect((await post(path + '/page', body)).status).toBe(409);
    expect(proxy).not.toHaveBeenCalled();
  });

  it('refuses a malformed page and hides provider failures', async () => {
    expect((await post(path + '/page', { ...body, blocks: [] })).status).toBe(400);
    expect((await post(path + '/page', { ...body, title: '' })).status).toBe(400);
    proxy.mockRejectedValue(new Error('private response'));
    const response = await post(path + '/page', body);
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain('private');
  });
});
