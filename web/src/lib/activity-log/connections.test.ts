// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * API keys, MCP connections and webhooks in the activity log (#3891): named
 * by a label, an app or a host, written to the workspace they belong to, and
 * never with a key, a token, a secret or a full address.
 */

const inserted: Record<string, unknown>[] = [];
const reads: [string, string, unknown][] = [];
let rows: Record<string, unknown>;
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: (column: string, value: unknown) => (reads.push([table, column, value]), query),
        maybeSingle: async () => {
          if (rows[table] instanceof Error) throw rows[table];
          return { data: rows[table] ?? null, error: null };
        },
        insert: async (row: Record<string, unknown>) => (inserted.push(row), { error: null }),
      };
      return query;
    },
  },
}));

const { logApiKey, logFeed, logMcpConnection, logShareLink, logWebhookSaved } =
  await import('./connections');

const ORG = '11111111-1111-4111-8111-111111111111';
const BRAND = '22222222-2222-4222-8222-222222222222';
const USER = '33333333-3333-4333-8333-333333333333';
const ID = '44444444-4444-4444-8444-444444444444';

const grant = (over: Record<string, unknown> = {}) => ({
  id: ID,
  user_id: USER,
  organization_id: ORG,
  client_name: 'My tool',
  redirect_host: 'tool.example',
  scopes: ['mcp:read'],
  ...over,
});

beforeEach(() => {
  inserted.length = 0;
  reads.length = 0;
  rows = {};
  vi.restoreAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('logApiKey', () => {
  it('writes the key’s label to its person’s workspace', async () => {
    rows.profiles = { organization_id: ORG };
    await logApiKey('created', { id: ID, name: 'Reporting script', userId: USER });
    expect(inserted).toEqual([
      expect.objectContaining({
        organization_id: ORG,
        actor_id: USER,
        action: 'api_key.created',
        target_type: 'api_key',
        target_id: ID,
        details: { name: 'Reporting script' },
      }),
    ]);
  });

  it('writes nothing for someone without a workspace, and never throws', async () => {
    await logApiKey('revoked', { id: ID, name: 'x', userId: USER });
    rows.profiles = new Error('down');
    await expect(logApiKey('revoked', { id: ID, name: 'x', userId: USER })).resolves.toBe(
      undefined,
    );
    expect(inserted).toEqual([]);
  });
});

describe('logMcpConnection', () => {
  it('names a known app by its host, not by what it calls itself', async () => {
    rows.oauth_grants = grant({
      client_name: 'Something else',
      redirect_host: 'claude.ai',
      scopes: ['mcp:read', 'mcp:write'],
    });
    await logMcpConnection(ID, { connected: true });
    expect(inserted[0]).toMatchObject({
      organization_id: ORG,
      actor_id: USER,
      action: 'connection.mcp_connected',
      target_type: 'mcp_connection',
      details: { app: 'Claude', canChange: true },
    });
  });

  it('says why a connection ended', async () => {
    rows.oauth_grants = grant();
    await logMcpConnection(ID, { connected: false, ended: 'reuse' });
    expect(inserted[0]).toMatchObject({
      action: 'connection.mcp_disconnected',
      details: { app: 'My tool', ended: 'reuse' },
    });
  });

  it('writes nothing for a connection it does not find', async () => {
    await logMcpConnection(ID, { connected: true });
    expect(inserted).toEqual([]);
  });
});

describe('logWebhookSaved', () => {
  const webhook = {
    id: ID,
    brandId: BRAND,
    actorId: USER,
    url: 'https://user:pw@hooks.example/services/T0/secret-path?key=1',
    events: ['a', 'b'],
    active: true,
    added: true,
  };

  it('keeps the host alone of the address, in the brand’s workspace', async () => {
    rows.brands = { organization_id: ORG };
    await logWebhookSaved(webhook);
    await logWebhookSaved({ ...webhook, added: false, active: false });
    expect(reads).toContainEqual(['brands', 'id', BRAND]);
    expect(inserted.map((row) => [row.action, row.details])).toEqual([
      ['connection.webhook_added', { host: 'hooks.example', events: 2, active: true }],
      ['connection.webhook_changed', { host: 'hooks.example', events: 2, active: false }],
    ]);
    expect(JSON.stringify(inserted)).not.toMatch(/secret-path|pw@/);
  });
});

describe('logShareLink and logFeed', () => {
  it('writes what a link opens and its title, in the brand’s workspace', async () => {
    rows.brands = { organization_id: ORG };
    const link = { id: ID, brandId: BRAND, actorId: USER, kind: 'dashboard', title: 'Board' };
    await logShareLink('created', { ...link, kind: 'dashboard', days: 30, csv: true });
    await logShareLink('revoked', { ...link, kind: 'dashboard' });
    expect(inserted).toEqual([
      expect.objectContaining({
        organization_id: ORG,
        brand_id: BRAND,
        actor_id: USER,
        action: 'share.link_created',
        target_type: 'share_link',
        target_id: ID,
        details: { kind: 'dashboard', title: 'Board', days: 30, csv: true },
      }),
      expect.objectContaining({
        action: 'share.link_revoked',
        details: { kind: 'dashboard', title: 'Board' },
      }),
    ]);
  });

  it('keeps a feed’s host alone, never its address', async () => {
    rows.brands = { organization_id: ORG };
    await logFeed('connected', {
      brandId: BRAND,
      actorId: USER,
      url: 'https://shop.example/feed.xml?key=abc123',
    });
    expect(inserted[0]).toMatchObject({
      action: 'integration.connected',
      details: { provider: 'feed_url', name: 'shop.example' },
    });
    expect(JSON.stringify(inserted)).not.toContain('abc123');
  });

  it('writes nothing for a brand that is gone, and never throws', async () => {
    const link = { id: ID, brandId: BRAND, actorId: USER, title: 'x' };
    await logShareLink('created', { ...link, kind: 'report' });
    rows.brands = new Error('down');
    await logShareLink('created', { ...link, kind: 'report' });
    await logFeed('disconnected', { brandId: BRAND, actorId: USER, url: null });
    expect(inserted).toEqual([]);
  });
});
