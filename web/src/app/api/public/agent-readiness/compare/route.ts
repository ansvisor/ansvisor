import { MAX_DOMAIN, answer, askReadinessApi, refusedPost } from '../_api';

/**
 * POST /api/public/agent-readiness/compare { site, rival }: two sites side by
 * side on the free page /tools/compare-agent-readiness (#3848), as
 * ../route.ts checks one. Neither domain is logged.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const isDomain = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= MAX_DOMAIN;

export async function POST(request: Request) {
  const refused = refusedPost(request);
  if (refused) return refused;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const { site, rival } = body ?? {};
  if (!isDomain(site) || !isDomain(rival)) return answer(422, 'invalid');
  const { status, body: said } = await askReadinessApi(
    '/compare',
    { site, rival },
    request.headers,
  );
  return answer(status, said);
}
