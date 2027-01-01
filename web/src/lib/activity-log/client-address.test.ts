// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The IP address in the activity log (00842): a person's own, from their
 * browser's request, on the plans with the log alone, and told to the API
 * server signed, which reads it with a file of its own.
 */
const request = vi.hoisted(() => ({ headers: null as Headers | null }));
vi.mock('next/headers', () => ({
  headers: async () => {
    if (!request.headers) throw new Error('outside a request');
    return request.headers;
  },
}));
const plan = vi.hoisted(() => ({ hasLog: true, fails: false }));
vi.mock('@/lib/guards/plan-guard', () => ({
  getOrgPlan: async () => {
    if (plan.fails) throw new Error('down');
    return plan.hasLog ? { features: ['audit_log'] } : { features: [] };
  },
}));
vi.mock('@/config/plans', () => ({
  hasFeature: (p: { features: string[] }, feature: string) => p.features.includes(feature),
}));
const inserted: Record<string, unknown>[] = [];
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: () => ({
      insert: async (row: Record<string, unknown>) => (inserted.push(row), { error: null }),
    }),
  },
}));

const { CLIENT_ADDRESS_HEADER, currentAddress, personAddress, signedAddress } =
  await import('./client-address');
const { withVia } = await import('./via');
const { recordActivity } = await import('./record');

const server = (await import(
  /* @vite-ignore */ `data:text/javascript;charset=utf-8,${encodeURIComponent(
    readFileSync(join(__dirname, '../../../../server/src/lib/client-address.js'), 'utf8'),
  )}`
)) as {
  CLIENT_ADDRESS_HEADER: string;
  readClientAddress: (
    header: string | undefined,
    options: { secret?: string; now?: number },
  ) => string | null;
};

const ORG = '11111111-1111-4111-8111-111111111111';
const USER = '33333333-3333-4333-8333-333333333333';
const VERCEL = { VERCEL: '1' };
const browser = (extra: Record<string, string> = {}) =>
  new Headers({ 'x-real-ip': '203.0.113.9', 'sec-fetch-site': 'same-origin', ...extra });
const change = { organizationId: ORG, actorId: USER, action: 'brand.created' } as const;

beforeEach(() => {
  inserted.length = 0;
  request.headers = browser();
  plan.hasLog = true;
  plan.fails = false;
  vi.stubEnv('VERCEL', '1');
});

describe('personAddress', () => {
  it("is a browser's, in the app or through Chat", () => {
    expect(personAddress(browser(), VERCEL)).toBe('203.0.113.9');
    expect(withVia('chat', () => personAddress(browser(), VERCEL))).toBe('203.0.113.9');
    const action = new Headers({ 'x-real-ip': '203.0.113.9', 'next-action': 'a1' });
    expect(personAddress(action, VERCEL)).toBe('203.0.113.9');
  });

  it("is never an agent run's, another server's or a header nobody vouches for", () => {
    expect(withVia('agent', () => personAddress(browser(), VERCEL))).toBeNull();
    expect(personAddress(new Headers({ 'x-real-ip': '203.0.113.9' }), VERCEL)).toBeNull();
    expect(personAddress(browser(), {})).toBeNull();
  });
});

describe('recordActivity', () => {
  it('keeps the address on the plans with the log', async () => {
    await recordActivity(change);
    expect(inserted[0]).toMatchObject({ actor_id: USER, ip_address: '203.0.113.9' });
  });

  it('writes the row without one on other plans, or when the plan cannot be read', async () => {
    plan.hasLog = false;
    await recordActivity(change);
    plan.fails = true;
    await recordActivity(change);
    expect(inserted).toHaveLength(2);
    for (const row of inserted) expect(row).not.toHaveProperty('ip_address');
  });

  it('leaves it out for no person, when told to, and outside a request', async () => {
    await recordActivity({ ...change, actorId: null });
    await recordActivity({ ...change, address: null });
    request.headers = null;
    await recordActivity(change);
    expect(await currentAddress()).toBeNull();
    expect(inserted).toHaveLength(3);
    for (const row of inserted) expect(row).not.toHaveProperty('ip_address');
  });
});

describe('signedAddress', () => {
  const secret = 'a-shared-key';
  const now = Date.parse('2027-01-01T12:00:00Z');
  const sent = (address = '203.0.113.9') =>
    signedAddress(address, { secret, now })[CLIENT_ADDRESS_HEADER];

  it('is read by the API server as it was sent', () => {
    expect(server.CLIENT_ADDRESS_HEADER).toBe(CLIENT_ADDRESS_HEADER);
    for (const address of ['203.0.113.9', '2001:db8::1']) {
      expect(server.readClientAddress(sent(address), { secret, now: now + 60_000 })).toBe(address);
    }
  });

  it('is refused when changed, unsigned, old or signed with another key', () => {
    const header = sent();
    for (const bad of [
      undefined,
      '203.0.113.9',
      header.replace('203.0.113.9', '198.51.100.1'),
      `${header};x`,
      `${header.slice(0, -1)}é`,
    ]) {
      expect(server.readClientAddress(bad, { secret, now })).toBeNull();
    }
    expect(server.readClientAddress(header, { secret, now: now + 301_000 })).toBeNull();
    expect(server.readClientAddress(header, { secret: 'another', now })).toBeNull();
    expect(server.readClientAddress(header, { secret: '', now })).toBeNull();
  });

  it('says nothing without an address or a key', () => {
    expect(signedAddress(null, { secret })).toEqual({});
    expect(signedAddress('203.0.113.9', { secret: '' })).toEqual({});
  });
});
