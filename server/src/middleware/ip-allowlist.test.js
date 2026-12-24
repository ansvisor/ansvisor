import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * The IP allowlist (00684, #3491) on the API server: the dashboard calls this
 * API from the browser, so a workspace that limits where it's opened from is
 * refused here too, from any address it doesn't list.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';

const state = vi.hoisted(() => ({
  org: null,
  workspace: null,
  fail: false,
  reads: 0,
  activity: [],
}));

vi.mock('../config/supabase.js', () => ({
  default: {
    from: (table) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => {
          state.reads++;
          if (state.fail) return { data: null, error: { message: 'down' } };
          return table === 'profiles'
            ? { data: { organization_id: state.workspace }, error: null }
            : { data: state.org, error: null };
        },
      };
      return chain;
    },
  },
}));
vi.mock('../lib/activity-log.js', () => ({
  recordActivity: async (entry) => {
    state.activity.push(entry);
    return true;
  },
}));
vi.mock('../lib/logger.js', () => ({
  default: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

const {
  CACHE_MS,
  clientIp,
  ipInRanges,
  normaliseIp,
  refuseOutsideIpAllowlist,
  resetIpAllowlistCache,
} = await import('./ip-allowlist.js');

/** A tiny app: the person is "signed in", then the check, then a route. */
function app() {
  const a = express();
  a.set('trust proxy', 1);
  a.use((req, _res, next) => {
    req.user = { id: USER };
    next();
  });
  a.use(refuseOutsideIpAllowlist);
  a.get('/api/x', (_req, res) => res.json({ ok: true }));
  return a;
}

async function call(ip, headers = {}) {
  const server = app().listen(0);
  try {
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}/api/x`, {
      headers: { 'x-forwarded-for': ip, ...headers },
    });
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

beforeEach(() => {
  resetIpAllowlistCache();
  state.org = {
    ip_allowlist_enabled: true,
    organization_ip_rules: [{ cidr: '203.0.113.0/24' }, { cidr: '2001:db8::/32' }],
  };
  state.workspace = ORG;
  state.fail = false;
  state.reads = 0;
  state.activity = [];
  delete process.env.TRUSTED_CLIENT_IP_HEADER;
  delete process.env.CHAT_ACTING_SECRET;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('refuseOutsideIpAllowlist', () => {
  it('lets a listed address through and refuses another with 403, logged once an hour', async () => {
    expect((await call('203.0.113.9')).status).toBe(200);
    expect((await call('2001:db8::5')).status).toBe(200);
    const refused = await call('198.51.100.1');
    expect(refused).toEqual({
      status: 403,
      body: expect.objectContaining({ code: 'ip_not_allowed' }),
    });
    await call('198.51.100.1');
    expect(state.activity).toEqual([
      { orgId: ORG, actorId: USER, action: 'security.ip_refused', details: { via: 'dashboard' } },
    ]);
  });

  it('lets everyone in while the list is off, or without a workspace', async () => {
    state.org = {
      ip_allowlist_enabled: false,
      organization_ip_rules: [{ cidr: '203.0.113.0/24' }],
    };
    expect((await call('198.51.100.1')).status).toBe(200);
    resetIpAllowlistCache();
    state.org.ip_allowlist_enabled = true;
    state.workspace = null;
    expect((await call('198.51.100.1')).status).toBe(200);
  });

  it('reads the list once per 30 seconds, and keeps it when a read fails', async () => {
    await call('203.0.113.9');
    await call('203.0.113.9');
    expect(state.reads).toBe(2); // the workspace and the list, once each
    state.fail = true;
    expect((await call('198.51.100.1')).status).toBe(403);
  });

  it('lets a request through when no list was ever read and the database is down', async () => {
    state.fail = true;
    expect((await call('198.51.100.1')).status).toBe(200);
  });

  it("lets the web's Chat acting for a member through", async () => {
    process.env.CHAT_ACTING_SECRET = 'acting-secret-value-long-enough';
    const res = await call('198.51.100.1', {
      authorization: 'Bearer acting-secret-value-long-enough',
    });
    expect(res.status).toBe(200);
  });
});

describe('clientIp', () => {
  it("reads Express's req.ip by default, and only the configured header when set", () => {
    expect(clientIp({ ip: '::ffff:203.0.113.9', headers: {} })).toBe('203.0.113.9');
    const req = {
      ip: '10.0.0.1',
      headers: { 'cf-connecting-ip': '198.51.100.7', 'x-forwarded-for': '1.1.1.1, 203.0.113.9' },
    };
    expect(clientIp(req, { TRUSTED_CLIENT_IP_HEADER: 'CF-Connecting-IP' })).toBe('198.51.100.7');
    expect(clientIp(req, { TRUSTED_CLIENT_IP_HEADER: 'x-forwarded-for' })).toBe('203.0.113.9');
    expect(clientIp({ headers: {} }, { TRUSTED_CLIENT_IP_HEADER: 'x-real-ip' })).toBeNull();
  });
});

describe('ipInRanges and normaliseIp', () => {
  it('matches IPv4 and IPv6 ranges and single addresses', () => {
    const ranges = ['203.0.113.0/24', '198.51.100.9/32', '2001:db8::/32', '192.0.2.5'];
    expect(ipInRanges('203.0.113.255', ranges)).toBe(true);
    expect(ipInRanges('203.0.114.1', ranges)).toBe(false);
    expect(ipInRanges('198.51.100.9', ranges)).toBe(true);
    expect(ipInRanges('198.51.100.10', ranges)).toBe(false);
    expect(ipInRanges('2001:db8:ffff::1', ranges)).toBe(true);
    expect(ipInRanges('2001:db9::1', ranges)).toBe(false);
    expect(ipInRanges('192.0.2.5', ranges)).toBe(true);
    expect(ipInRanges(null, ranges)).toBe(false);
  });

  it('reads an address, never something else', () => {
    expect(normaliseIp(' [2001:DB8::1] ')).toBe('2001:db8::1');
    expect(normaliseIp('not-an-ip')).toBeNull();
    expect(normaliseIp(undefined)).toBeNull();
  });

  it('keeps the cache time the web uses', () => {
    expect(CACHE_MS).toBe(30_000);
  });
});
