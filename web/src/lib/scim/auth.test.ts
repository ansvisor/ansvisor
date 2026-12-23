// @vitest-environment node
import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Who a SCIM request is for (#3483 part 6): the workspace of the token in
 * use, found by its hash; a revoked or unknown token gets 401; company
 * sign-in must be connected; adding people needs the plan, turning them off
 * doesn't; and the request limit counts per token.
 */

const ORG = 'b0000000-0000-4000-8000-000000000001';
const TOKEN = 'scim_9fK2xQ7mVt3LwB8nR4cY1hZ6pD0sJ5gE2aU7kN3qW8vXk7Qz';

const db = vi.hoisted(() => ({
  token: null as Record<string, unknown> | null,
  connection: null as Record<string, unknown> | null,
  reads: [] as { table: string; filters: [string, unknown][] }[],
  updates: [] as { table: string; value: Record<string, unknown> }[],
  rate: { ok: true } as { ok: boolean; limit?: number; retryAfterSeconds?: number },
  rateKeys: [] as string[],
  plan: true,
  active: true,
}));

function from(table: string) {
  const filters: [string, unknown][] = [];
  const chain: Record<string, unknown> = {
    select: () => chain,
    eq: (col: string, val: unknown) => (filters.push([col, val]), chain),
    is: (col: string, val: unknown) => (filters.push([col, val]), chain),
    update: (value: Record<string, unknown>) => (db.updates.push({ table, value }), chain),
    maybeSingle: async () => {
      db.reads.push({ table, filters: [...filters] });
      return { data: table === 'scim_tokens' ? db.token : db.connection, error: null };
    },
    then: (resolve: (v: unknown) => void) => resolve({ data: null, error: null }),
  };
  return chain;
}

vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from: (t: string) => from(t) } }));
vi.mock('@/lib/mcp/rate-limit', () => ({
  hitMcpRateLimit: async (key: string) => (db.rateKeys.push(key), db.rate),
}));
vi.mock('@/lib/guards/plan-guard', () => ({ getOrgPlan: async () => ({ ok: db.plan }) }));
vi.mock('@/lib/mcp/subscription-gate', () => ({ subscriptionActiveFor: async () => db.active }));
vi.mock('@/config/plans', () => ({
  hasFeature: (plan: { ok: boolean }, feature: string) => feature === 'sso_saml' && plan.ok,
}));

const { authenticateScim } = await import('./auth');

const request = (auth?: string) =>
  new Request('https://app.example.com/api/scim/v2/Users', {
    headers: auth ? { authorization: auth } : {},
  });

beforeEach(() => {
  db.token = { id: 'tok-1', organization_id: ORG, last_used_at: null };
  db.connection = { id: 'c1', sso_domains: [{ domain: 'acme.example' }] };
  db.reads = [];
  db.updates = [];
  db.rate = { ok: true };
  db.rateKeys = [];
  db.plan = true;
  db.active = true;
});

describe('authenticateScim', () => {
  it('finds the workspace by the token’s hash, in use only, with its domains', async () => {
    const ctx = await authenticateScim(request(`Bearer ${TOKEN}`), 'give');
    expect(ctx).toEqual({ organizationId: ORG, tokenId: 'tok-1', domains: ['acme.example'] });
    expect(db.reads[0]).toEqual({
      table: 'scim_tokens',
      filters: [
        ['token_hash', createHash('sha256').update(TOKEN).digest('hex')],
        ['revoked_at', null],
      ],
    });
    expect(db.reads[1].filters).toEqual([['organization_id', ORG]]);
    expect(db.rateKeys).toEqual(['scim:tok-1']);
    expect(db.updates[0]).toMatchObject({ table: 'scim_tokens' });
  });

  it('answers 401 without a SCIM token, or with one not in use', async () => {
    for (const auth of [undefined, 'Bearer ', 'Bearer ak_live_123', `Basic ${TOKEN}`]) {
      const res = (await authenticateScim(request(auth), 'read')) as NextResponse;
      expect(res.status).toBe(401);
    }
    expect(db.reads).toEqual([]);
    db.token = null;
    const res = (await authenticateScim(request(`Bearer ${TOKEN}`), 'read')) as NextResponse;
    expect(res.status).toBe(401);
    expect(res.headers.get('content-type')).toBe('application/scim+json');
    expect(JSON.parse(await res.text())).toMatchObject({ status: '401' });
  });

  it('answers 429 over the limit, with when to try again', async () => {
    db.rate = { ok: false, limit: 120, retryAfterSeconds: 12 };
    const res = (await authenticateScim(request(`Bearer ${TOKEN}`), 'read')) as NextResponse;
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('12');
  });

  it('answers 403 without company sign-in connected', async () => {
    db.connection = null;
    const res = (await authenticateScim(request(`Bearer ${TOKEN}`), 'take')) as NextResponse;
    expect(res.status).toBe(403);
  });

  it('lets a plan without company sign-in read and turn people off, not add them', async () => {
    db.plan = false;
    expect(await authenticateScim(request(`Bearer ${TOKEN}`), 'read')).not.toBeInstanceOf(
      NextResponse,
    );
    expect(await authenticateScim(request(`Bearer ${TOKEN}`), 'take')).not.toBeInstanceOf(
      NextResponse,
    );
    const res = (await authenticateScim(request(`Bearer ${TOKEN}`), 'give')) as NextResponse;
    expect(res.status).toBe(403);
  });

  it('adds no one while the workspace is read-only', async () => {
    db.active = false;
    const res = (await authenticateScim(request(`Bearer ${TOKEN}`), 'give')) as NextResponse;
    expect(res.status).toBe(403);
    expect(await authenticateScim(request(`Bearer ${TOKEN}`), 'take')).not.toBeInstanceOf(
      NextResponse,
    );
  });

  it('writes the last request at most once a minute', async () => {
    db.token = { id: 'tok-1', organization_id: ORG, last_used_at: new Date().toISOString() };
    await authenticateScim(request(`Bearer ${TOKEN}`), 'read');
    expect(db.updates).toEqual([]);
  });
});
