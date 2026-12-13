'use server';

import { API_BASE_URL } from '@/config/api';
import { isChatStaff } from '@/lib/chat/staff';
import { REPAIR_MAX_CALLS, REPAIR_MAX_DAYS, daysBetween, isDay } from '@/lib/sentiment-repair';
import { createClient } from '@/lib/supabase/server';

/**
 * Starts the sentiment repair from Ansvisor staff's Sentiment page
 * (/dashboard/admin/sentiment): the answers saved neutral while the
 * sentiment analysis failed, analysed again by the API server as a job with
 * its own keys (server/src/lib/sentiment-repair-job.js), a count (a dry run:
 * no model call, no write) or a run. The API runs one job at a time and logs
 * who started it. Staff only (STAFF_EMAILS, lib/chat/staff.ts): anyone else
 * is told nothing is there.
 */

/** Why the job didn't start; the page has the words for each. */
export type SentimentRepairRefusal = 'invalid' | 'running' | 'unavailable';

export type SentimentRepairStartResult =
  | { ok: true; jobId: string }
  | { ok: false; reason: SentimentRepairRefusal };

export interface SentimentRepairInput {
  from: string;
  to: string;
  dryRun: boolean;
  maxCalls: number;
}

/** How long the API has to say it started the job. */
const START_TIMEOUT_MS = 15_000;

/** The staff member's e-mail; anyone else is told nothing is there. */
async function staffEmail(): Promise<string> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) throw new Error('Not found');
  return (user.email ?? '').trim().toLowerCase();
}

/** Asks the API server to start the job; it goes on there in the background. */
export async function startSentimentRepair(
  input: SentimentRepairInput,
): Promise<SentimentRepairStartResult> {
  const startedBy = await staffEmail();
  const { from, to, dryRun, maxCalls } = input ?? {};
  if (
    !isDay(from) ||
    !isDay(to) ||
    from > to ||
    daysBetween(from, to) > REPAIR_MAX_DAYS ||
    typeof dryRun !== 'boolean' ||
    !Number.isInteger(maxCalls) ||
    maxCalls < 1 ||
    maxCalls > REPAIR_MAX_CALLS
  ) {
    return { ok: false, reason: 'invalid' };
  }
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return { ok: false, reason: 'unavailable' };

  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}/api/internal/sentiment-repair/${dryRun ? 'count' : 'run'}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cronSecret}` },
      body: JSON.stringify(dryRun ? { from, to, startedBy } : { from, to, maxCalls, startedBy }),
      cache: 'no-store',
      signal: AbortSignal.timeout(START_TIMEOUT_MS),
    });
  } catch (err) {
    console.error('[sentiment-repair] the API could not be reached', err);
    return { ok: false, reason: 'unavailable' };
  }
  if (res.status === 409) return { ok: false, reason: 'running' };
  if (res.status === 400) return { ok: false, reason: 'invalid' };
  const body = (await res.json().catch(() => null)) as { job?: { id?: unknown } } | null;
  if (!res.ok || typeof body?.job?.id !== 'string') {
    console.error('[sentiment-repair] the API did not start the job', res.status);
    return { ok: false, reason: 'unavailable' };
  }
  return { ok: true, jobId: body.job.id };
}
