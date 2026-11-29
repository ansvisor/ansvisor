import { NextResponse } from 'next/server';
import { z } from 'zod';
import { internalSecretMatches } from '@/lib/chat/internal-call';
import { prewarmVisibility } from '@/lib/visibility-cache/prewarm';

export const runtime = 'nodejs';
// Over the pre-warm's own budget (PREWARM_BUDGET_MS), so it reports before the platform cuts it off.
export const maxDuration = 60;

const body = z.object({
  brandId: z.guid(),
  runId: z.string().max(100).nullish(),
  completedAt: z.iso.datetime({ offset: true }),
  perception: z.boolean().optional(),
});

/**
 * POST /api/internal/visibility-prewarm `{ brandId, runId?, completedAt, perception? }`
 *
 * Fills the Visibility result cache with the brand's common views after its
 * tracking run (lib/visibility-cache/prewarm.ts). Called by the API server
 * only, with `Authorization: Bearer ${CRON_SECRET}` (as the report card's PDF
 * is), once the run's stamp `completedAt` has refreshed the brand's rollups;
 * `perception` when it refreshed the Perception snapshots too. Never a
 * browser: 401 without the secret, or with none configured here; 422 for a
 * body it can't read. Otherwise 200 with what each view did; no data is
 * returned. With VISIBILITY_CACHE_ENABLED off, or for a workspace not in
 * VISIBILITY_CACHE_ORGS, nothing is read (200, `skipped`).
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
  const outcome = await prewarmVisibility({
    brandId: parsed.data.brandId,
    runId: parsed.data.runId ?? null,
    completedAt: parsed.data.completedAt,
    perception: parsed.data.perception === true,
  });
  return NextResponse.json({ ok: true, ...outcome }, { headers: { 'Cache-Control': 'no-store' } });
}
