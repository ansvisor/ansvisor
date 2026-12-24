import { NextResponse } from 'next/server';
import { syncAllGoogleWorkspaces } from '@/lib/directory/google-sync';

/**
 * GET /api/cron/google-workspace-sync (Vercel cron, hourly): every workspace
 * that connected Google Workspace syncs its picked groups' people
 * (lib/directory/google-sync.ts, #3701). A self-hosted install calls it the
 * same way, with its CRON_SECRET.
 */
export const maxDuration = 300;

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get('authorization');
  const vercelHeader = request.headers.get('x-vercel-cron-auth');
  const token = vercelHeader ?? authHeader?.replace('Bearer ', '');
  if (!cronSecret || token !== cronSecret) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  try {
    const result = await syncAllGoogleWorkspaces();
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    console.error('[cron] google-workspace-sync failed:', err);
    return NextResponse.json({ success: false, message: 'Internal error' }, { status: 500 });
  }
}
