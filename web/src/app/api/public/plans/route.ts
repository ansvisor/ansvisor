import { isCloud } from '@/config/plans';
import { publicPlanFacts } from '@/lib/public-plans';

/**
 * GET /api/public/plans: the plan facts anyone may read (lib/public-plans.ts),
 * for the marketing site (public/plan-facts.js) and anyone comparing plans.
 * No sign-in; any site may read it (CORS). Read at request time, so
 * NO_CARD_TRIAL and the first-month offer's settings show without a build,
 * and kept at the edge for an hour. Ansvisor Cloud's plans only: a
 * self-hosted instance has none to give.
 */
export const dynamic = 'force-dynamic';

const HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400',
};

export function GET() {
  if (!isCloud()) return Response.json({ error: 'Not found' }, { status: 404 });
  return Response.json(publicPlanFacts(), { headers: HEADERS });
}
