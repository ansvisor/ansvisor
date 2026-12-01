import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';

/**
 * The request limit for MCP and its REST API, per credential: an API key, or
 * an app's sign-in connection (`oauth:<grant id>`). Counted in Postgres
 * (mcp_rate_hit, 00576), as the app runs on serverless functions where a
 * counter in memory would be per instance.
 *
 * MCP_RATE_LIMIT_PER_MINUTE sets the limit; unset, 120 a minute. 0 or "off"
 * switches it off (a self-hosted admin may). When the count can't be read,
 * the request goes through: the limiter never takes MCP down.
 */
export const DEFAULT_MCP_RATE_LIMIT_PER_MINUTE = 120;
const WINDOW_SECONDS = 60;

export type McpRateLimit = { ok: true } | { ok: false; limit: number; retryAfterSeconds: number };

/** The requests a credential may make a minute; null when the limit is off. */
export function mcpRateLimitPerMinute(): number | null {
  const raw = process.env.MCP_RATE_LIMIT_PER_MINUTE?.trim().toLowerCase();
  if (!raw) return DEFAULT_MCP_RATE_LIMIT_PER_MINUTE;
  if (raw === 'off' || raw === 'false') return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return DEFAULT_MCP_RATE_LIMIT_PER_MINUTE;
  return value === 0 ? null : Math.floor(value);
}

/** Counts one request for the credential and says whether it is over the limit. */
export async function hitMcpRateLimit(credentialId: string): Promise<McpRateLimit> {
  const limit = mcpRateLimitPerMinute();
  if (limit === null) return { ok: true };
  try {
    const { data, error } = await supabaseAdmin.rpc('mcp_rate_hit', {
      p_credential_id: credentialId,
      p_window_seconds: WINDOW_SECONDS,
    });
    if (error) throw error;
    const row = (Array.isArray(data) ? data[0] : data) as
      | { hit_count?: number; retry_after_seconds?: number }
      | null
      | undefined;
    const count = Number(row?.hit_count);
    if (!Number.isFinite(count)) throw new Error('mcp_rate_hit returned no count');
    if (count <= limit) return { ok: true };
    const retry = Number(row?.retry_after_seconds);
    return {
      ok: false,
      limit,
      retryAfterSeconds: Number.isFinite(retry) && retry > 0 ? Math.ceil(retry) : WINDOW_SECONDS,
    };
  } catch (err) {
    console.error('[mcp-rate-limit] Could not count the request, letting it through:', err);
    return { ok: true };
  }
}

/** What an assistant reads when the credential is over its limit, so it can tell the person. */
export function rateLimitMessage(limit: number, retryAfterSeconds: number): string {
  return (
    `Too many requests: this connection may make ${limit} requests a minute to Ansvisor. ` +
    `Try again in ${retryAfterSeconds} second${retryAfterSeconds === 1 ? '' : 's'}.`
  );
}

/** The JSON-RPC id of the request a refusal answers; null when it can't be read (a batch, not JSON). */
async function jsonRpcId(req: Request): Promise<string | number | null> {
  if (req.method !== 'POST') return null;
  try {
    const body = (await req.clone().json()) as { id?: unknown } | null;
    const id = body && !Array.isArray(body) ? body.id : null;
    return typeof id === 'string' || typeof id === 'number' ? id : null;
  } catch {
    return null;
  }
}

/**
 * 429 with Retry-After. The MCP endpoint (`jsonRpc`) answers a JSON-RPC error
 * an MCP client shows the assistant; a REST route answers `{ error, code }`
 * as its other refusals.
 */
export async function rateLimitedResponse(
  req: Request,
  { limit, retryAfterSeconds }: { limit: number; retryAfterSeconds: number },
  { jsonRpc }: { jsonRpc: boolean },
): Promise<NextResponse> {
  const message = rateLimitMessage(limit, retryAfterSeconds);
  const headers = { 'Retry-After': String(retryAfterSeconds) };
  const data = { code: 'rate_limited', limit, retry_after_seconds: retryAfterSeconds };
  if (jsonRpc) {
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        id: await jsonRpcId(req),
        error: { code: -32029, message, data },
      },
      { status: 429, headers },
    );
  }
  return NextResponse.json({ error: message, ...data }, { status: 429, headers });
}
