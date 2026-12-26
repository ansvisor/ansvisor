import { z } from 'zod';
import { getMenuState } from '@/lib/actions/menu-state';
import { isDotArea } from '@/lib/menu-dots';

/**
 * POST /api/menu-state — what the menu's dots compare, for one brand
 * (getMenuState, with the member's session). A route because Next runs a
 * page's server actions one at a time: the dots' read is a dozen lookups,
 * and whatever the page or the person asked next waited for them.
 */

export const runtime = 'nodejs';

const body = z.object({
  brandId: z.guid(),
  areas: z.array(z.string().max(60)).max(60),
  waiting: z.boolean().optional(),
  red: z.boolean().optional(),
});

export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'invalid' }, { status: 400 });
  const { brandId, areas, waiting, red } = parsed.data;
  // Null signed out, or when it can't be read: the menu then shows no dots.
  const state = await getMenuState(brandId, { areas: areas.filter(isDotArea), waiting, red });
  return Response.json({ state }, { headers: { 'Cache-Control': 'private, no-store' } });
}
