import { NextResponse } from 'next/server';
import { reconcileNoCardTrials } from '@/lib/billing/no-card-reconcile';

/**
 * GET /api/cron/no-card-trials (Vercel cron, nightly): free trials without a
 * card still trialing past their end are read again from Stripe
 * (lib/billing/no-card-reconcile.ts), in case its webhook was missed.
 */
export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get('authorization');
  const vercelHeader = request.headers.get('x-vercel-cron-auth');
  const token = vercelHeader ?? authHeader?.replace('Bearer ', '');
  if (!cronSecret || token !== cronSecret) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  try {
    const result = await reconcileNoCardTrials();
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    console.error('[cron] no-card-trials failed:', err);
    return NextResponse.json({ success: false, message: 'Internal error' }, { status: 500 });
  }
}
