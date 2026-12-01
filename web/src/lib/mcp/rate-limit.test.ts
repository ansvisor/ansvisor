// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The MCP request limit (00576): a count per credential and minute in
 * Postgres, here a map standing in for mcp_rate_hit. Under the limit a
 * request goes through; over it, it is refused with the wait; a count that
 * can't be read lets it through.
 */

const db = vi.hoisted(() => ({
  counts: new Map<string, number>(),
  fail: null as Error | null,
  calls: 0,
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    rpc: async (name: string, args: { p_credential_id: string; p_window_seconds: number }) => {
      db.calls += 1;
      if (name !== 'mcp_rate_hit') throw new Error(`unexpected rpc ${name}`);
      if (db.fail) return { data: null, error: db.fail };
      const count = (db.counts.get(args.p_credential_id) ?? 0) + 1;
      db.counts.set(args.p_credential_id, count);
      return { data: [{ hit_count: count, retry_after_seconds: 42 }], error: null };
    },
  },
}));

const { hitMcpRateLimit, mcpRateLimitPerMinute, rateLimitedResponse } =
  await import('./rate-limit');

beforeEach(() => {
  db.counts.clear();
  db.fail = null;
  db.calls = 0;
  vi.stubEnv('MCP_RATE_LIMIT_PER_MINUTE', '3');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('mcpRateLimitPerMinute', () => {
  it('is 120 by default, the env var otherwise, and off with 0 or "off"', () => {
    vi.stubEnv('MCP_RATE_LIMIT_PER_MINUTE', '');
    expect(mcpRateLimitPerMinute()).toBe(120);
    vi.stubEnv('MCP_RATE_LIMIT_PER_MINUTE', '300');
    expect(mcpRateLimitPerMinute()).toBe(300);
    vi.stubEnv('MCP_RATE_LIMIT_PER_MINUTE', '0');
    expect(mcpRateLimitPerMinute()).toBeNull();
    vi.stubEnv('MCP_RATE_LIMIT_PER_MINUTE', 'off');
    expect(mcpRateLimitPerMinute()).toBeNull();
    vi.stubEnv('MCP_RATE_LIMIT_PER_MINUTE', 'lots');
    expect(mcpRateLimitPerMinute()).toBe(120);
  });
});

describe('hitMcpRateLimit', () => {
  it('lets requests under the limit through', async () => {
    for (let i = 0; i < 3; i++) expect(await hitMcpRateLimit('key-1')).toEqual({ ok: true });
  });

  it('refuses the request over the limit, with the wait', async () => {
    for (let i = 0; i < 3; i++) await hitMcpRateLimit('key-1');
    expect(await hitMcpRateLimit('key-1')).toEqual({ ok: false, limit: 3, retryAfterSeconds: 42 });
  });

  it("doesn't share a count between credentials", async () => {
    for (let i = 0; i < 3; i++) await hitMcpRateLimit('key-1');
    expect(await hitMcpRateLimit('key-1')).toMatchObject({ ok: false });
    expect(await hitMcpRateLimit('key-2')).toEqual({ ok: true });
    expect(await hitMcpRateLimit('oauth:grant-1')).toEqual({ ok: true });
  });

  it('lets the request through, and logs, when the count fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    db.fail = new Error('connection refused');
    for (let i = 0; i < 5; i++) expect(await hitMcpRateLimit('key-1')).toEqual({ ok: true });
    expect(log).toHaveBeenCalled();
  });

  it("doesn't count when the limit is off", async () => {
    vi.stubEnv('MCP_RATE_LIMIT_PER_MINUTE', 'off');
    for (let i = 0; i < 10; i++) expect(await hitMcpRateLimit('key-1')).toEqual({ ok: true });
    expect(db.calls).toBe(0);
  });
});

describe('rateLimitedResponse', () => {
  const limited = { limit: 120, retryAfterSeconds: 42 };

  it('answers the MCP endpoint with a JSON-RPC error, 429 and Retry-After', async () => {
    const req = new Request('http://localhost/api/mcp', {
      method: 'POST',
      body: JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/call' }),
    });
    const res = await rateLimitedResponse(req, limited, { jsonRpc: true });
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('42');
    const body = await res.json();
    expect(body).toMatchObject({
      jsonrpc: '2.0',
      id: 7,
      error: { code: -32029, data: { code: 'rate_limited', retry_after_seconds: 42 } },
    });
    expect(body.error.message).toContain('Try again in 42 seconds');
    expect(body.error.message).toContain('120 requests a minute');
  });

  it('answers a REST route with { error, code }', async () => {
    const req = new Request('http://localhost/api/mcp/brands');
    const res = await rateLimitedResponse(req, limited, { jsonRpc: false });
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('42');
    expect(await res.json()).toMatchObject({
      code: 'rate_limited',
      retry_after_seconds: 42,
      error: expect.stringContaining('Try again in 42 seconds'),
    });
  });
});
