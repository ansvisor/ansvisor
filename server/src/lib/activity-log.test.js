import { createHmac } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The workspace activity log's server writer (00602): an entry becomes one
 * row of workspace_activity_log, a secret or a person's details never reach
 * it, a failed write never throws, and the daily purge asks for rows past
 * 18 months only.
 */

const calls = [];
let insertAnswer;
let rpcAnswers;
vi.mock('../config/supabase.js', () => ({
  default: {
    from: (table) => ({
      insert: async (row) => {
        calls.push(['insert', table, row]);
        if (insertAnswer instanceof Error) throw insertAnswer;
        return insertAnswer;
      },
    }),
    rpc: async (name, args) => {
      calls.push(['rpc', name, args]);
      return rpcAnswers.shift() ?? { data: 0, error: null };
    },
  },
}));
const plan = { hasLog: true };
vi.mock('./plan-guard.js', () => ({
  getOrgPlan: async () => ({ features: plan.hasLog ? ['audit_log'] : [] }),
}));
vi.mock('../config/plans.js', () => ({
  hasFeature: (p, feature) => p.features.includes(feature),
}));
vi.mock('./logger.js', () => ({ default: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

const {
  activityRow,
  clearOldActivityAddresses,
  detailText,
  logCmsConnection,
  logCmsSend,
  logStore,
  pruneWorkspaceActivity,
  recordActivity,
} = await import('./activity-log.js');
const { CLIENT_ADDRESS_HEADER, rememberClientAddress } = await import('./client-address.js');

const ORG = '11111111-1111-4111-8111-111111111111';
const BRAND = '22222222-2222-4222-8222-222222222222';
const USER = '33333333-3333-4333-8333-333333333333';
const DRAFT = '44444444-4444-4444-8444-444444444444';
const RUN = '55555555-5555-4555-8555-555555555555';

beforeEach(() => {
  calls.length = 0;
  insertAnswer = { error: null };
  rpcAnswers = [];
});

describe('recordActivity', () => {
  it('writes the entry as one row of workspace_activity_log', async () => {
    const written = await recordActivity({
      orgId: ORG,
      brandId: BRAND,
      actorId: USER,
      action: 'brand.deleted',
      target: { type: 'brand', id: BRAND },
      details: { name: 'Example Brand' },
    });
    expect(written).toBe(true);
    expect(calls).toEqual([
      [
        'insert',
        'workspace_activity_log',
        {
          organization_id: ORG,
          brand_id: BRAND,
          actor_id: USER,
          action: 'brand.deleted',
          target_type: 'brand',
          target_id: BRAND,
          details: { name: 'Example Brand' },
        },
      ],
    ]);
  });

  it('writes nothing for an action it does not know or without a workspace', async () => {
    expect(await recordActivity({ orgId: ORG, actorId: USER, action: 'brand.renamed' })).toBe(
      false,
    );
    expect(await recordActivity({ orgId: 'o1', actorId: USER, action: 'brand.deleted' })).toBe(
      false,
    );
    expect(await recordActivity({ orgId: null, actorId: USER, action: 'cms.connected' })).toBe(
      false,
    );
    expect(calls).toEqual([]);
  });

  it('leaves out details holding a secret, a person’s details or an e-mail, and still logs', async () => {
    for (const details of [
      { apiKey: 'x' },
      { site: { access_token: 'x' } },
      { owner: { email: 'x' } },
      { site: 'someone@example.com' },
      { header: 'Bearer abc' },
      { key: 'sk-live-abc' },
      { long: 'x'.repeat(3000) },
    ]) {
      const built = activityRow({ orgId: ORG, actorId: USER, action: 'cms.connected', details });
      expect(built.row.details, JSON.stringify(details).slice(0, 40)).toEqual({ redacted: true });
    }
    const safe = activityRow({
      orgId: ORG,
      actorId: USER,
      action: 'cms.connected',
      details: { provider: 'wordpress', site: 'Example site', skipped: undefined },
    });
    expect(safe).toEqual({
      row: expect.objectContaining({ details: { provider: 'wordpress', site: 'Example site' } }),
      redacted: null,
    });
  });

  it('drops ids that are not ids, never the row', () => {
    const built = activityRow({
      orgId: ORG,
      brandId: 'not-an-id',
      actorId: 'u1',
      action: 'cms.disconnected',
      target: { type: 'cms', id: 'x' },
    });
    expect(built.row).toMatchObject({ brand_id: null, actor_id: null, target_id: null });
  });

  it('never throws: a refused or failed write answers false', async () => {
    insertAnswer = { error: { message: 'denied' } };
    expect(await recordActivity({ orgId: ORG, actorId: USER, action: 'brand.deleted' })).toBe(
      false,
    );
    insertAnswer = new Error('network');
    expect(await recordActivity({ orgId: ORG, actorId: USER, action: 'brand.deleted' })).toBe(
      false,
    );
  });
});

describe('detailText', () => {
  it('keeps a text short and on one line', () => {
    expect(detailText('  A   title\nhere ')).toBe('A title here');
    expect(detailText('x'.repeat(200))).toHaveLength(120);
    expect(detailText('')).toBeUndefined();
    expect(detailText(null)).toBeUndefined();
  });
});

describe('logCmsSend', () => {
  const send = (over = {}) => ({
    orgId: ORG,
    brandId: BRAND,
    actorId: USER,
    provider: 'webflow',
    mode: 'draft',
    pages: [{ draftId: DRAFT, title: 'How to choose a desk' }],
    deliveries: [{ draftId: DRAFT, status: 'sent' }],
    ...over,
  });

  it('logs one page with its title and draft', async () => {
    expect(await logCmsSend(send())).toBe(true);
    expect(calls[0][2]).toMatchObject({
      action: 'cms.draft_sent',
      target_type: 'draft',
      target_id: DRAFT,
      details: { provider: 'webflow', mode: 'draft', title: 'How to choose a desk' },
    });
  });

  it('logs several queued pages as a count, and an agent’s run', async () => {
    await logCmsSend(
      send({
        pages: [
          { draftId: DRAFT, title: 'A' },
          { draftId: BRAND, title: 'B' },
        ],
        deliveries: [{ status: 'queued' }, { status: 'queued' }],
        agentRunId: RUN,
      }),
    );
    expect(calls[0][2]).toMatchObject({
      target_id: null,
      details: { provider: 'webflow', mode: 'draft', count: 2, agentRunId: RUN },
    });
  });

  it('logs nothing when the page did not go', async () => {
    expect(await logCmsSend(send({ deliveries: [{ status: 'failed' }] }))).toBe(false);
    expect(await logCmsSend(send({ deliveries: [null] }))).toBe(false);
    expect(calls).toEqual([]);
  });
});

describe('logCmsConnection', () => {
  it('logs a connection and a disconnection with the provider and site, never a key', async () => {
    await logCmsConnection({
      orgId: ORG,
      brandId: BRAND,
      actorId: USER,
      provider: 'wordpress',
      connected: true,
      site: 'Example site',
    });
    await logCmsConnection({
      orgId: ORG,
      brandId: BRAND,
      actorId: USER,
      provider: 'hubspot',
      connected: false,
    });
    expect(calls.map((c) => [c[2].action, c[2].target_type, c[2].details])).toEqual([
      ['cms.connected', 'cms', { provider: 'wordpress', site: 'Example site' }],
      ['cms.disconnected', 'cms', { provider: 'hubspot' }],
    ]);
  });
});

describe('pruneWorkspaceActivity', () => {
  it('purges rows past 18 months, a batch at a time, until a batch is short', async () => {
    rpcAnswers = [
      { data: 2, error: null },
      { data: 1, error: null },
    ];
    const now = new Date('2026-12-10T02:00:00Z');
    expect(await pruneWorkspaceActivity({ now, batch: 2 })).toBe(3);
    expect(calls).toEqual([
      ['rpc', 'purge_workspace_activity_log', { p_before: '2025-06-09T02:00:00.000Z', p_limit: 2 }],
      ['rpc', 'purge_workspace_activity_log', { p_before: '2025-06-09T02:00:00.000Z', p_limit: 2 }],
    ]);
  });

  it('says so when the purge failed', async () => {
    rpcAnswers = [{ data: null, error: { message: 'boom' } }];
    await expect(pruneWorkspaceActivity()).rejects.toThrow('boom');
  });
});

describe("the person's IP address (00842)", () => {
  const entry = { orgId: ORG, actorId: USER, action: 'site_audit.started' };
  const signed = (secret = 'key') => {
    const at = Math.floor(Date.now() / 1000);
    const body = `203.0.113.9;${at}`;
    const hmac = createHmac('sha256', secret).update(`activity-log-client-address:v1;${body}`);
    return `${body};${hmac.digest('hex')}`;
  };
  /** The row written by a request of `userId`'s with this header. */
  const during = async (header, userId = USER) => {
    const req = { headers: { [CLIENT_ADDRESS_HEADER]: header }, user: { id: userId } };
    await new Promise((resolve, reject) => {
      rememberClientAddress(req, {}, () => recordActivity(entry).then(resolve, reject));
    });
    return calls.at(-1)[2];
  };

  beforeEach(() => {
    plan.hasLog = true;
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'key');
  });

  it('keeps what the web app signed, for the person of the request', async () => {
    expect(await during(signed())).toMatchObject({ ip_address: '203.0.113.9' });
    expect(await during(signed(), BRAND)).not.toHaveProperty('ip_address');
    expect(await during(signed('another'))).not.toHaveProperty('ip_address');
    expect(await during('203.0.113.9')).not.toHaveProperty('ip_address');
    plan.hasLog = false;
    expect(await during(signed())).not.toHaveProperty('ip_address');
  });

  it('empties those past 90 days, a batch at a time', async () => {
    rpcAnswers = [
      { data: 2, error: null },
      { data: 0, error: null },
    ];
    const now = new Date('2027-04-01T02:00:00Z');
    expect(await clearOldActivityAddresses({ now, batch: 2 })).toBe(2);
    expect(calls).toEqual(
      [1, 2].map(() => [
        'rpc',
        'clear_workspace_activity_ips',
        { p_before: '2027-01-01T01:59:00.000Z', p_limit: 2 },
      ]),
    );
    rpcAnswers = [{ data: null, error: { message: 'boom' } }];
    await expect(clearOldActivityAddresses()).rejects.toThrow('boom');
  });
});

describe('logStore', () => {
  it('writes a store by its name, else its account, on its brand', async () => {
    const source = { brand_id: BRAND, kind: 'woocommerce', label: 'Example shop', account: 'x' };
    await logStore(source, { orgId: ORG, actorId: USER, change: 'connected' });
    await logStore(
      { ...source, label: null, account: 'shop.example.com' },
      {
        orgId: ORG,
        actorId: USER,
        change: 'disconnected',
      },
    );
    expect(
      calls.map(([, , row]) => [row.action, row.brand_id, row.target_type, row.details]),
    ).toEqual([
      [
        'integration.connected',
        BRAND,
        'integration',
        { provider: 'woocommerce', name: 'Example shop' },
      ],
      [
        'integration.disconnected',
        BRAND,
        'integration',
        { provider: 'woocommerce', name: 'shop.example.com' },
      ],
    ]);
  });
});
