import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import batchResponse from './fixtures/google-sheets-batch-update.json' with { type: 'json' };

/**
 * Google Sheets is each person's own sign-in (#2172): Settings › Integrations
 * connects, reads and removes only the caller's account under their own
 * Composio entity, with no workspace row, and an export from a brand the
 * caller can access writes only with that account.
 */

const BRAND = '22222222-2222-4222-8222-222222222222';
const OWN = 'sheets_org-1_u1';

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
  // Only the caller's own entity holds an active Sheets account.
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

describe('Settings › Integrations: the caller’s own Sheets sign-in', () => {
  it('reads only the caller’s own account and writes no workspace row', async () => {
    const res = await fetch(`${baseUrl}/google-sheets/status`);
    expect(await res.json()).toEqual({
      configured: true,
      status: 'connected',
      accountId: 'ca_own',
    });
    expect(getActiveConnection).toHaveBeenCalledWith('google-sheets', OWN);
    expect(writes).toEqual([]);
  });

  it('says not connected to a teammate who hasn’t connected theirs', async () => {
    getActiveConnection.mockResolvedValue(null);
    const res = await fetch(`${baseUrl}/google-sheets/status`);
    expect((await res.json()).status).toBe('not_connected');
    expect(writes).toEqual([]);
  });

  it('lets any member connect, under their own entity, with no workspace row', async () => {
    const callbackUrl = 'http://localhost:3000/dashboard/settings?tab=integrations';
    const res = await post('/google-sheets/connect', { callbackUrl });
    expect(res.status).toBe(200);
    expect(initiateConnection).toHaveBeenCalledWith('google-sheets', OWN, callbackUrl);
    expect(writes).toEqual([]);
  });

  it('disconnects only the caller’s own accounts, for any member', async () => {
    role = 'admin';
    const res = await fetch(`${baseUrl}/google-sheets`, { method: 'DELETE' });
    expect(res.status).toBe(200);
    expect(listActiveConnections).toHaveBeenCalledWith('google-sheets', OWN);
    expect(deleteConnection.mock.calls).toEqual([['ca_own']]);
    expect(writes).toEqual([]);
  });

  it('keeps the workspace providers for admins and managers', async () => {
    const res = await post('/google-analytics/connect', { callbackUrl: 'http://localhost:3000/x' });
    expect(res.status).toBe(403);
    expect(initiateConnection).not.toHaveBeenCalled();
  });
});

describe('Export a brand’s report to Sheets', () => {
  const path = `/google-sheets/brands/${BRAND}`;
  const body = {
    accountId: 'ca_own',
    title: 'Ansvisor – İzlenen istemler',
    values: [
      ['text', 'volume'],
      ["'=1", 2],
    ],
  };

  it('says which of the caller’s accounts the dialog sends with', async () => {
    expect(await (await fetch(baseUrl + path + '/status')).json()).toEqual({
      configured: true,
      accountId: 'ca_own',
    });
  });

  it('creates a spreadsheet named by the client’s title with the caller’s account', async () => {
    proxy.mockResolvedValue({ status: 200, data: { spreadsheetId: 'fixture' } });
    const res = await post(path + '/export', body);
    expect(res.status).toBe(200);
    expect((await res.json()).url).toMatch(
      /^https:\/\/docs\.google\.com\/spreadsheets\/d\/fixture\/edit#gid=\d+$/,
    );
    expect(getActiveConnection).toHaveBeenCalledWith('google-sheets', OWN, 'ca_own');
    const [account, request] = proxy.mock.calls[0];
    expect(account).toBe('ca_own');
    expect(request.endpoint).toBe('https://sheets.googleapis.com/v4/spreadsheets');
    expect(request.body.properties.title).toBe(body.title);
    expect(request.body.sheets[0].properties.title).toBe(body.title);
    expect(request.body.sheets[0].data[0].rowData[1].values).toEqual([
      { userEnteredValue: { stringValue: "'=1" } },
      { userEnteredValue: { numberValue: 2 } },
    ]);
  });

  it('adds and fills a fresh tab atomically in an existing file', async () => {
    proxy.mockResolvedValue(batchResponse);
    const res = await post(path + '/export', { ...body, spreadsheetId: 'existing' });
    expect(res.status).toBe(200);
    const request = proxy.mock.calls[0][1];
    expect(request.endpoint).toBe(
      'https://sheets.googleapis.com/v4/spreadsheets/existing:batchUpdate',
    );
    const [add, update] = request.body.requests;
    expect(update.updateCells.start.sheetId).toBe(add.addSheet.properties.sheetId);
    expect(update.updateCells.rows).toHaveLength(2);
  });

  it('lays the report out: a bold header in view, dates as dates, columns as wide as asked', async () => {
    const values = [
      ['Prompt', 'Added', 'Last run'],
      ['a long prompt', '2026-12-26', '2026-12-26 12:00'],
      ['another', '', 'soon'],
    ];
    const columns = [
      { kind: 'text', width: 420 },
      { kind: 'date', width: 100 },
      { kind: 'datetime', width: 140 },
    ];
    proxy.mockResolvedValue({ status: 200, data: { spreadsheetId: 'fixture' } });
    expect((await post(path + '/export', { ...body, values, columns })).status).toBe(200);
    const [sheet] = proxy.mock.calls[0][1].body.sheets;
    expect(sheet.properties.gridProperties.frozenRowCount).toBe(1);
    expect(sheet.data[0].columnMetadata).toEqual([
      { pixelSize: 420 },
      { pixelSize: 100 },
      { pixelSize: 140 },
    ]);
    const [header, first, second] = sheet.data[0].rowData;
    expect(header.values[1]).toEqual({
      userEnteredValue: { stringValue: 'Added' },
      userEnteredFormat: { textFormat: { bold: true } },
    });
    expect(first.values).toEqual([
      {
        userEnteredValue: { stringValue: 'a long prompt' },
        userEnteredFormat: { wrapStrategy: 'WRAP' },
      },
      {
        userEnteredValue: { numberValue: 46382 },
        userEnteredFormat: { numberFormat: { type: 'DATE' } },
      },
      {
        userEnteredValue: { numberValue: 46382.5 },
        userEnteredFormat: { numberFormat: { type: 'DATE_TIME' } },
      },
    ]);
    // Not a date: the text stays.
    expect(second.values[2]).toEqual({ userEnteredValue: { stringValue: 'soon' } });

    proxy.mockResolvedValue(batchResponse);
    await post(path + '/export', { ...body, values, columns, spreadsheetId: 'existing' });
    const [, update, ...widths] = proxy.mock.calls[1][1].body.requests;
    expect(update.updateCells.fields).toBe('userEnteredValue,userEnteredFormat');
    expect(widths.map((w) => w.updateDimensionProperties.properties.pixelSize)).toEqual([
      420, 100, 140,
    ]);
  });

  it('refuses columns that don’t match the rows', async () => {
    const columns = [{ kind: 'plain', width: 100 }];
    expect((await post(path + '/export', { ...body, columns })).status).toBe(400);
    expect(proxy).not.toHaveBeenCalled();
  });

  it('refuses another person’s account id, with nothing sent to Google', async () => {
    const res = await post(path + '/export', { ...body, accountId: 'ca_someone_else' });
    expect(res.status).toBe(409);
    expect(getActiveConnection).toHaveBeenCalledWith('google-sheets', OWN, 'ca_someone_else');
    expect(proxy).not.toHaveBeenCalled();
  });

  it('refuses a brand the caller can’t access before reading any account', async () => {
    access.mockRejectedValueOnce(Object.assign(new Error(), { status: 403 }));
    expect((await post(path + '/export', body)).status).toBe(403);
    expect(getActiveConnection).not.toHaveBeenCalled();
  });

  it('offers nothing on an unconfigured install or the demo brand', async () => {
    configured.mockReturnValue(false);
    expect(await (await fetch(baseUrl + path + '/status')).json()).toEqual({
      configured: false,
      accountId: null,
    });
    expect((await post(path + '/export', body)).status).toBe(409);
    configured.mockReturnValue(true);
    access.mockResolvedValue({ brand: brand({ is_demo: true }), role: 'viewer' });
    expect((await post(path + '/export', body)).status).toBe(409);
    expect(proxy).not.toHaveBeenCalled();
  });

  it('needs a title and caps it at Google’s 100 characters', async () => {
    const { title: _title, ...untitled } = body;
    expect((await post(path + '/export', untitled)).status).toBe(400);
    expect((await post(path + '/export', { ...body, title: 'x'.repeat(101) })).status).toBe(400);
    expect(proxy).not.toHaveBeenCalled();
  });

  it('accepts 10,000 data rows plus a header and declines one more', async () => {
    const values = Array.from({ length: 10_001 }, () => ['x']);
    proxy.mockResolvedValue({ status: 200, data: { spreadsheetId: 'fixture' } });
    expect((await post(path + '/export', { ...body, values })).status).toBe(200);
    proxy.mockClear();
    expect((await post(path + '/export', { ...body, values: [...values, ['x']] })).status).toBe(
      400,
    );
    expect(proxy).not.toHaveBeenCalled();
  });

  it('hides provider failures and rejects malformed destinations', async () => {
    expect((await post(path + '/export', { ...body, spreadsheetId: 'bad/path' })).status).toBe(400);
    proxy.mockRejectedValue(new Error('private response'));
    const response = await post(path + '/export', body);
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain('private');
  });
});
