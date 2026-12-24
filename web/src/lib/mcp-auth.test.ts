// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * authenticateMcpRequest on a read-only workspace (Ansvisor Cloud, plan not
 * active): the REST routes' reads go through, their writes answer 402
 * subscription_inactive; the MCP endpoint gates its tools instead.
 */

let status: string | null;
let plan: string;
/** The key owner's profile, and the brands shared with them (member_brands) and the demo brand. */
let profile: Record<string, unknown> | null;
let profileError: { code: string; message: string } | null;
/** The custom role the profile names (00670), as its workspace reads it. */
let customRole: Record<string, unknown> | null;
let lists: Record<string, Record<string, unknown>[]>;
/** The key's request count this minute (mcp_rate_hit), and the credentials counted. */
let hits: number;
let counted: string[];
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    rpc: async (_name: string, args: { p_credential_id: string }) => {
      counted.push(args.p_credential_id);
      return { data: [{ hit_count: hits, retry_after_seconds: 30 }], error: null };
    },
    from: (table: string) => {
      const row =
        table === 'api_keys'
          ? { id: 'key-1', user_id: 'user-1', revoked_at: null }
          : table === 'profiles'
            ? profile
            : table === 'custom_roles'
              ? customRole
              : { plan, subscription_status: status };
      const query = {
        select: () => query,
        eq: () => query,
        // Paged reads (team_members, team_brands): one page here.
        in: () => query,
        order: () => query,
        range: () => query,
        update: () => query,
        then: (resolve: (value: unknown) => void) =>
          resolve({ data: lists[table] ?? null, error: null }),
        maybeSingle: async () =>
          table === 'profiles' && profileError
            ? { data: null, error: profileError }
            : { data: row, error: null },
      };
      return query;
    },
    auth: { admin: { getUserById: async () => ({ data: { user: { email: 'a@example.com' } } }) } },
  },
}));

/** The IP allowlist (#3491): whether the key's workspace lets this address in. */
const ip = vi.hoisted(() => ({ allowed: true, refusals: [] as { via: string }[] }));
vi.mock('@/lib/ip-allowlist/access', () => ({
  ipAccessForOrganization: async () =>
    ip.allowed ? { allowed: true } : { allowed: false, organizationId: 'org-1', ip: null },
  logIpRefusal: async (_refusal: unknown, entry: { via: string }) => {
    ip.refusals.push(entry);
  },
}));

const { authenticateMcpRequest } = await import('./mcp-auth');

const request = (method: string) =>
  new Request('http://localhost/api/mcp/content-drafts', {
    method,
    headers: { authorization: 'Bearer ans_test' },
  });

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
  status = 'canceled';
  plan = 'growth';
  profile = { organization_id: 'org-1', role: 'analyst', brand_scope: 'all' };
  profileError = null;
  customRole = null;
  lists = {};
  hits = 1;
  counted = [];
  ip.allowed = true;
  ip.refusals = [];
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('authenticateMcpRequest on a read-only workspace', () => {
  it('lets a read through', async () => {
    const auth = await authenticateMcpRequest(request('GET'));
    expect(auth).toMatchObject({ userId: 'user-1', organizationId: 'org-1' });
  });

  it("carries the user's role, for the tools that check it", async () => {
    expect(await authenticateMcpRequest(request('GET'))).toMatchObject({ role: 'analyst' });
  });

  it("carries a custom role's permissions, and none without one (00670)", async () => {
    expect(await authenticateMcpRequest(request('GET'))).toMatchObject({ permissions: null });
    profile = {
      organization_id: 'org-1',
      role: 'manager',
      brand_scope: 'all',
      custom_role_id: 'r1',
    };
    customRole = { base_role: 'manager', permissions: ['view', 'drafts'] };
    expect(await authenticateMcpRequest(request('GET'))).toMatchObject({
      role: 'manager',
      permissions: ['view', 'drafts'],
    });
  });

  it('answers a write with 402 subscription_inactive', async () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const res = (await authenticateMcpRequest(request(method))) as Response;
      expect(res.status).toBe(402);
      expect(await res.json()).toMatchObject({
        error: 'plan_limit',
        code: 'subscription_inactive',
      });
    }
  });

  it('leaves the MCP endpoint to gate its tools', async () => {
    const auth = await authenticateMcpRequest(request('POST'), { gateWrites: false });
    expect(auth).toMatchObject({ organizationId: 'org-1' });
  });

  it('lets a write through once the plan is active', async () => {
    status = 'active';
    expect(await authenticateMcpRequest(request('POST'))).toMatchObject({ apiKeyId: 'key-1' });
  });

  it('never gates self-hosted', async () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    expect(await authenticateMcpRequest(request('POST'))).toMatchObject({ apiKeyId: 'key-1' });
  });
});

describe('authenticateMcpRequest per plan (DECISIONS S, 2026-10-30)', () => {
  it.each([
    ['starter', 'active'],
    ['growth', 'trialing'],
  ])('answers a write on %s (%s) with 402 plan_required, and lets reads through', async (p, s) => {
    plan = p;
    status = s;
    expect(await authenticateMcpRequest(request('GET'))).toMatchObject({ apiKeyId: 'key-1' });
    const res = (await authenticateMcpRequest(request('PATCH'))) as Response;
    expect(res.status).toBe(402);
    expect(await res.json()).toMatchObject({ code: 'plan_required', required_plan: 'growth' });
  });

  it.each([
    ['growth', 'active'],
    ['enterprise', 'trialing'],
  ])('lets a write through on %s (%s)', async (p, s) => {
    plan = p;
    status = s;
    expect(await authenticateMcpRequest(request('POST'))).toMatchObject({ apiKeyId: 'key-1' });
  });

  it('answers a plan that ended with subscription_inactive first', async () => {
    plan = 'starter';
    const res = (await authenticateMcpRequest(request('POST'))) as Response;
    expect(await res.json()).toMatchObject({ code: 'subscription_inactive' });
  });
});

describe("authenticateMcpRequest carries the key owner's brand access (BRAND-ACCESS)", () => {
  it('gives All brands to everyone who has them, as everyone starts', async () => {
    expect(await authenticateMcpRequest(request('GET'))).toMatchObject({ brandAccess: 'all' });
    // An Admin always has All brands, whatever the scope says.
    profile = { organization_id: 'org-1', role: 'admin', brand_scope: 'selected' };
    expect(await authenticateMcpRequest(request('GET'))).toMatchObject({ brandAccess: 'all' });
  });

  it('gives a Selected-brands person the brands shared with them, and the demo brand', async () => {
    profile = { organization_id: 'org-1', role: 'manager', brand_scope: 'selected' };
    lists = { member_brands: [{ brand_id: 'b2' }], brands: [{ id: 'demo' }] };
    expect(await authenticateMcpRequest(request('GET'))).toMatchObject({
      brandAccess: ['b2', 'demo'],
    });
  });

  it('reaches no brand without a workspace', async () => {
    profile = { organization_id: null, role: null, brand_scope: 'all' };
    expect(await authenticateMcpRequest(request('GET'))).toMatchObject({
      organizationId: null,
      brandAccess: null,
    });
  });

  it('answers 503 when the access can’t be read, so no tool runs on a guess', async () => {
    profileError = { code: '57014', message: 'timeout' };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = (await authenticateMcpRequest(request('GET'))) as Response;
    expect(res.status).toBe(503);
  });
});

describe('authenticateMcpRequest and the request limit', () => {
  it("counts the request against the key's id and lets it through under the limit", async () => {
    hits = 120;
    expect(await authenticateMcpRequest(request('GET'))).toMatchObject({ apiKeyId: 'key-1' });
    expect(counted).toEqual(['key-1']);
  });

  it('answers a REST route over the limit with 429 and Retry-After', async () => {
    hits = 121;
    const res = (await authenticateMcpRequest(request('GET'))) as Response;
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('30');
    expect(await res.json()).toMatchObject({ code: 'rate_limited', retry_after_seconds: 30 });
  });

  it('answers the MCP endpoint over the limit with a JSON-RPC error', async () => {
    hits = 121;
    const req = new Request('http://localhost/api/mcp', {
      method: 'POST',
      headers: { authorization: 'Bearer ans_test' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call' }),
    });
    const res = (await authenticateMcpRequest(req, {
      gateWrites: false,
      allowOAuth: true,
    })) as Response;
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({
      jsonrpc: '2.0',
      id: 3,
      error: { message: expect.stringContaining('Try again in 30 seconds') },
    });
  });
});

describe('authenticateMcpRequest and the IP allowlist (#3491)', () => {
  it('answers 403 ip_not_allowed from a network the workspace does not allow', async () => {
    status = 'active';
    ip.allowed = false;
    const res = await authenticateMcpRequest(
      new Request('http://localhost/api/v1/brands', {
        headers: { authorization: 'Bearer ans_test' },
      }),
    );
    expect(res).toBeInstanceOf(Response);
    expect((res as Response).status).toBe(403);
    expect(await (res as Response).json()).toMatchObject({ code: 'ip_not_allowed' });
    expect(ip.refusals).toEqual([expect.objectContaining({ via: 'api' })]);
  });

  it('names MCP as the way in for the MCP endpoint', async () => {
    status = 'active';
    ip.allowed = false;
    await authenticateMcpRequest(request('POST'));
    expect(ip.refusals).toEqual([expect.objectContaining({ via: 'mcp' })]);
  });
});
