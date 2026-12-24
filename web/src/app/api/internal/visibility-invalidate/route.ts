import { NextResponse } from 'next/server';
import { z } from 'zod';
import { internalSecretMatches } from '@/lib/chat/internal-call';
import { invalidateVisibilityCache } from '@/lib/visibility-cache/invalidate';

export const runtime = 'nodejs';

const body = z.object({ brandId: z.guid() });

/**
 * POST /api/internal/visibility-invalidate `{ brandId }`
 *
 * Drops the brand's cached Visibility results (lib/visibility-cache) at once,
 * for a change the cache's data version doesn't see: the API server asks for
 * it once it has counted the brand's stored answers again after a rename
 * (server/src/lib/brand-recount.js) and refreshed their rollups. Called by
 * the API server only, with `Authorization: Bearer ${CRON_SECRET}`, as the
 * pre-warm is. 401 without the secret, or with none configured here; 422 for
 * a body it can't read; otherwise 200. With the cache off, nothing to drop.
 */
export async function POST(req: Request) {
  const auth = req.headers.get('authorization');
  const secret = auth?.startsWith('Bearer ') ? auth.slice(7) : null;
  if (!internalSecretMatches(process.env.CRON_SECRET, secret)) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: 'invalid' }, { status: 422 });
  }
  await invalidateVisibilityCache(parsed.data.brandId);
  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}
