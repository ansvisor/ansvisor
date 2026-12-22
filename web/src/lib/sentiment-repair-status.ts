import { API_BASE_URL } from '@/config/api';
import type { SentimentRepairStatus } from '@/lib/sentiment-repair';

/**
 * What Ansvisor staff's Sentiment page reads (/dashboard/admin/sentiment):
 * the API server's own memory of the sentiment analysis and of the repair
 * jobs, GET /api/internal/sentiment-repair/status (CRON_SECRET, as the other
 * internal calls). Only after the page has checked the person is staff
 * (lib/chat/staff.ts). Server only; plain module.
 */

/** How long the API has to answer. */
const STATUS_TIMEOUT_MS = 10_000;

/** The status, or null when the API didn't answer (down, or not on this release yet). */
export async function fetchSentimentRepairStatus(): Promise<SentimentRepairStatus | null> {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error('[sentiment-repair] CRON_SECRET must be configured to read the status');
    return null;
  }
  try {
    const res = await fetch(`${API_BASE_URL}/api/internal/sentiment-repair/status`, {
      headers: { Authorization: `Bearer ${secret}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.error('[sentiment-repair] the status read answered', res.status);
      return null;
    }
    const body = (await res.json()) as Partial<SentimentRepairStatus> | null;
    if (!body?.tally || !Array.isArray(body.jobs) || typeof body.serverStartedAt !== 'string') {
      return null;
    }
    return { serverStartedAt: body.serverStartedAt, tally: body.tally, jobs: body.jobs };
  } catch (err) {
    console.error('[sentiment-repair] the status read got no answer:', (err as Error)?.name ?? err);
    return null;
  }
}
