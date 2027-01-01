// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Who may reach a workspace from where (the IP allowlist, #3491): the proxy
 * and the API/MCP auth ask here, so it must refuse what isn't listed, keep
 * working when the database hiccups, and not flood the activity log.
 */

const ORG = '11111111-1111-4111-8111-111111111111';

const state = vi.hoisted(() => ({
  org: null as { ip_allowlist_enabled: boolean; organization_ip_rules: { cidr: string }[] } | null,
  workspace: '11111111-1111-4111-8111-111111111111' as string | null,
  fail: false,
  reads: 0,
  activity: [] as Record<string, unknown>[],
}));

vi.mock('@/lib/activity-log/record', () => ({
  recordActivity: async (entry: Record<string, unknown>) => {
    state.activity.push(entry);
  },
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => {
            state.reads++;
            if (state.fail) return { data: null, error: { message: 'down' } };
            return table === 'organizations'
              ? { data: state.org, error: null }
              : { data: { organization_id: state.workspace }, error: null };
          },
        }),
      }),
    }),
  },
}));

const { ipAccessForOrganization, ipAccessForUser, logIpRefusal, resetIpAllowlistCache, CACHE_MS } =
  await import('./access');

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
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('ipAccessForOrganization', () => {
  it('lets in a listed address and refuses others, an unknown one included', async () => {
    expect(await ipAccessForOrganization(ORG, '203.0.113.200')).toEqual({ allowed: true });
    expect(await ipAccessForOrganization(ORG, '2001:db8::1')).toEqual({ allowed: true });
    expect(await ipAccessForOrganization(ORG, '198.51.100.1')).toEqual({
      allowed: false,
      organizationId: ORG,
      ip: '198.51.100.1',
    });
    expect(await ipAccessForOrganization(ORG, null)).toMatchObject({ allowed: false });
  });

  it('lets everyone in while the list is off, and without a workspace', async () => {
    state.org = {
      ip_allowlist_enabled: false,
      organization_ip_rules: [{ cidr: '203.0.113.0/24' }],
    };
    expect(await ipAccessForOrganization(ORG, '198.51.100.1')).toEqual({ allowed: true });
    expect(await ipAccessForOrganization(null, null)).toEqual({ allowed: true });
  });

  it('reads the list once per 30 seconds', async () => {
    vi.useFakeTimers();
    await ipAccessForOrganization(ORG, '203.0.113.1');
    await ipAccessForOrganization(ORG, '203.0.113.2');
    expect(state.reads).toBe(1);
    vi.advanceTimersByTime(CACHE_MS + 1);
    await ipAccessForOrganization(ORG, '203.0.113.3');
    expect(state.reads).toBe(2);
  });

  it('keeps the last list known when a read fails, and lets in with none known', async () => {
    vi.useFakeTimers();
    await ipAccessForOrganization(ORG, '203.0.113.1');
    vi.advanceTimersByTime(CACHE_MS + 1);
    state.fail = true;
    expect(await ipAccessForOrganization(ORG, '198.51.100.1')).toMatchObject({ allowed: false });

    resetIpAllowlistCache();
    expect(await ipAccessForOrganization(ORG, '198.51.100.1')).toEqual({ allowed: true });
  });
});

describe('ipAccessForUser', () => {
  it("checks the person's own workspace", async () => {
    expect(await ipAccessForUser('me', '198.51.100.1')).toMatchObject({
      allowed: false,
      organizationId: ORG,
    });
    state.workspace = null;
    resetIpAllowlistCache();
    expect(await ipAccessForUser('me', '198.51.100.1')).toEqual({ allowed: true });
  });
});

describe('logIpRefusal', () => {
  it('writes a refusal at most once an hour per person and way in, with the address for the dashboard alone', async () => {
    const refusal = { allowed: false as const, organizationId: ORG, ip: '198.51.100.1' };
    await logIpRefusal(refusal, { userId: 'me', via: 'dashboard' });
    await logIpRefusal(refusal, { userId: 'me', via: 'dashboard' });
    await logIpRefusal(refusal, { userId: 'me', via: 'api' });
    expect(state.activity).toEqual([
      {
        organizationId: ORG,
        actorId: 'me',
        action: 'security.ip_refused',
        details: { via: 'dashboard' },
        address: '198.51.100.1',
      },
      {
        organizationId: ORG,
        actorId: 'me',
        action: 'security.ip_refused',
        details: { via: 'api' },
        address: null,
      },
    ]);
  });
});
