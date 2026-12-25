import { MAX_DOMAIN, answer, askReadinessApi, refusedPost } from './_api';

/**
 * POST /api/public/agent-readiness { domain }: one check on the free page
 * /tools/agent-readiness (#3833), with no account. Ansvisor Cloud only.
 *
 * The API reads the site and counts the limits; this only tells it who is
 * asking (_api.ts). No session is read, and the domain isn't logged.
 */
export const dynamic = 'force-dynamic';
/** The API's own limit on a read is 30 seconds; a second visitor waits for the first's. */
export const maxDuration = 60;

export async function POST(request: Request) {
  const refused = refusedPost(request);
  if (refused) return refused;
  const body = (await request.json().catch(() => null)) as { domain?: unknown } | null;
  const domain = body?.domain;
  if (typeof domain !== 'string' || domain.length > MAX_DOMAIN) return answer(422, 'invalid');
  const { status, body: said } = await askReadinessApi('', { domain }, request.headers);
  return answer(status, said);
}
