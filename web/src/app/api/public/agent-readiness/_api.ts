import { API_BASE_URL } from '@/config/api';
import { isCloud } from '@/config/plans';
import { clientIpFromHeaders } from '@/lib/ip-allowlist/client-ip';

/**
 * How the free readiness pages' routes ask the API (server
 * routes/internal-agent-readiness.js), which reads the sites and counts the
 * limits. The visitor is the address our own edge saw
 * (lib/ip-allowlist/client-ip.ts), never one the request names. CRON_SECRET
 * tells the API it is us.
 */

/** The API's own limit on a read is 30 seconds; a second visitor waits for the first's. */
const TIMEOUT_MS = 50_000;
export const MAX_DOMAIN = 300;

/** An answer to the page, kept nowhere: a code, or what the API said. */
export const answer = (status: number, said: string | object) =>
  Response.json(typeof said === 'string' ? { code: said } : said, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });

/** Why a visitor's POST isn't taken, or null when it is. */
export function refusedPost(request: Request): Response | null {
  if (!isCloud()) return answer(404, 'not_found');
  // JSON only, so another site's page can't post here without a preflight, which it won't get.
  if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) {
    return answer(415, 'invalid');
  }
  return null;
}

export async function askReadinessApi(
  path: '' | '/compare' | '/comparison',
  body: Record<string, string>,
  headers: Headers,
): Promise<{ status: number; body: object }> {
  const secret = process.env.CRON_SECRET;
  if (!secret) return { status: 503, body: { code: 'error' } };
  try {
    const res = await fetch(`${API_BASE_URL}/internal/agent-readiness${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
      body: JSON.stringify({ ...body, visitor: clientIpFromHeaders(headers) }),
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return { status: res.status === 401 ? 503 : res.status, body: await res.json() };
  } catch {
    console.error('[agent-readiness] the API did not answer');
    return { status: 502, body: { code: 'error' } };
  }
}
