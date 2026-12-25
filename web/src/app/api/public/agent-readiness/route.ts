import { API_BASE_URL } from '@/config/api';
import { isCloud } from '@/config/plans';
import { clientIpFromHeaders } from '@/lib/ip-allowlist/client-ip';

/**
 * POST /api/public/agent-readiness { domain }: one check on the free page
 * /tools/agent-readiness (#3833), with no account. Ansvisor Cloud only.
 *
 * The API reads the site and counts the limits; this only tells it who is
 * asking: the address our own edge saw (lib/ip-allowlist/client-ip.ts), never
 * one the request names. CRON_SECRET tells the API it is us. No session is
 * read, and the domain isn't logged.
 */
export const dynamic = 'force-dynamic';
/** The API's own limit on a read is 30 seconds; a second visitor waits for the first's. */
export const maxDuration = 60;

const TIMEOUT_MS = 50_000;
const MAX_DOMAIN = 300;
const HEADERS = { 'Cache-Control': 'no-store' };

const answer = (status: number, code: string) =>
  Response.json({ code }, { status, headers: HEADERS });

export async function POST(request: Request) {
  if (!isCloud()) return answer(404, 'not_found');
  // JSON only, so another site's page can't post here without a preflight, which it won't get.
  if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) {
    return answer(415, 'invalid');
  }
  const body = (await request.json().catch(() => null)) as { domain?: unknown } | null;
  const domain = body?.domain;
  if (typeof domain !== 'string' || domain.length > MAX_DOMAIN) return answer(422, 'invalid');

  const secret = process.env.CRON_SECRET;
  if (!secret) return answer(503, 'error');
  try {
    const res = await fetch(`${API_BASE_URL}/internal/agent-readiness`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
      body: JSON.stringify({ domain, visitor: clientIpFromHeaders(request.headers) }),
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return Response.json(await res.json(), {
      status: res.status === 401 ? 503 : res.status,
      headers: HEADERS,
    });
  } catch {
    console.error('[agent-readiness] the API did not answer');
    return answer(502, 'error');
  }
}
