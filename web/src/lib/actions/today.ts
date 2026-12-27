'use server';

import { createClient } from '@/lib/supabase/server';
import { resolveAgentAuth } from '@/lib/agent/auth';
import { getVisibilitySummaryFor } from '@/lib/mcp/data';
import { getTrackingWindow } from '@/lib/actions/tracking';
import { getActivePromptCount } from '@/lib/actions/prompt';
import { getOpenActionCounts } from '@/lib/actions/action-center-counts';
import { weekStart } from '@/lib/action-center/today';
import { standingFrom, type StandingRival, type TodayStanding } from '@/lib/action-center/focus';
import { missingCompetitorTypeColumn } from '@/lib/competitor-types';
import { effectiveTimeZone } from '@/lib/time-zone';

/**
 * Action Center › Today's reads, as the signed-in person.
 * Each part of the page reads on its own, so a slow or failed read hides
 * only its part. No model call: these are the counts and the overview read
 * the rest of the app already makes.
 */

/** The header and the loop strip: each count null when it couldn't be read. */
export interface TodayOverview {
  /** The person's time zone: the one they picked in Settings › Account, else their browser's. */
  zone: string;
  /** The brand's last completed tracking run; null before its first. */
  lastRunAt: string | null;
  trackedPrompts: number | null;
  /** Open actions: new, in progress or on hold, anyone's (AC-01), as the Actions list counts them. */
  openActions: number | null;
  /** Of those, on hold and the person's own: the line under the count. */
  openBreakdown: { onHold: number; mine: number } | null;
  /** The brand's actions completed since Monday, on the person's clock. */
  doneThisWeek: number | null;
  /**
   * The brand's shipped changes still Pending in the impact ledger (Proof
   * Engine PR 3): Done's "being measured" line. Null when it can't be read.
   */
  measuring?: number | null;
}

const settled = <T>(result: PromiseSettledResult<T>): T | null =>
  result.status === 'fulfilled' ? result.value : null;

/**
 * Today's header and loop strip: the person's zone, when AI answers last
 * came in, and the counts beside each step. Throws only when no one is
 * signed in; a count that fails is null, and its cell says nothing.
 */
export async function getTodayOverview(
  brandId: string,
  browserZone: string | null,
): Promise<TodayOverview> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');
  const profile = await supabase
    .from('profiles')
    .select('time_zone')
    .eq('id', user.id)
    .maybeSingle();
  const zone = effectiveTimeZone(profile.data?.time_zone ?? null, browserZone);

  const [window, tracked, open, done, measuring] = await Promise.allSettled([
    getTrackingWindow(brandId),
    getActivePromptCount(brandId),
    getOpenActionCounts(brandId),
    supabase
      .from('actions')
      .select('id', { count: 'exact', head: true })
      .eq('brand_id', brandId)
      .eq('status', 'completed')
      .is('deleted_at', null)
      .gte('completed_at', weekStart(new Date(), zone))
      .then(({ count, error }) => {
        if (error) throw new Error(error.message);
        return count ?? 0;
      }),
    supabase
      .from('ship_events')
      .select('id, impact_measurements!inner(outcome)', { count: 'exact', head: true })
      .eq('brand_id', brandId)
      .eq('impact_measurements.outcome', 'pending')
      .then(({ count, error }) => {
        if (error) throw new Error(error.message);
        return count ?? 0;
      }),
  ]);
  const openCounts = settled(open);
  return {
    zone,
    lastRunAt: settled(window)?.lastRunAt ?? null,
    trackedPrompts: settled(tracked),
    openActions: openCounts?.open ?? null,
    openBreakdown: openCounts ? { onHold: openCounts.onHold, mine: openCounts.mine } : null,
    doneThisWeek: settled(done),
    measuring: settled(measuring),
  };
}

/** The days the score covers, and the days before them it is compared with. */
const STANDING_DAYS = 7;

/** `day` (YYYY-MM-DD, UTC) moved by whole days. */
function shiftDay(day: string, by: number): string {
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + by);
  return at.toISOString().slice(0, 10);
}

/**
 * Where the brand stands: its score over the 7 days up to its latest run,
 * the change from the 7 days before (one day's change is mostly noise), its
 * rank among its primary rivals (else every competitor named in enough
 * prompts, AC-02), the gap to the next brand, and when the latest run
 * finished (D7). The overview read behind Chat's get_overview_summary
 * (lib/mcp/overview-reads.ts), with the person's session, from the daily
 * totals. Null before the first run or without a score; throws on a failed
 * read.
 */
export async function getTodayStanding(brandId: string): Promise<TodayStanding | null> {
  const auth = await resolveAgentAuth();
  if (!auth) throw new Error('Not authenticated');
  const window = await getTrackingWindow(brandId);
  if (!window.runDays) return null;
  const lastDay = window.runDays.dayTo;
  const read = (dateTo: string) =>
    getVisibilitySummaryFor(auth, {
      brandId,
      dateFrom: shiftDay(dateTo, 1 - STANDING_DAYS),
      dateTo,
      everyCompetitor: true,
    });
  const [current, previous, rivals] = await Promise.all([
    read(lastDay),
    read(shiftDay(lastDay, -STANDING_DAYS)),
    readPrimaryRivals(brandId),
  ]);
  if (!current) return null;
  const standing = standingFrom(current, previous, rivals);
  return standing && { ...standing, runAt: window.lastRunAt };
}

/**
 * The brand's primary rivals: its competitors typed Direct competitor
 * (00542), read as the person (RLS). None before types exist.
 */
async function readPrimaryRivals(brandId: string): Promise<StandingRival[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('competitors')
    .select('id, name')
    .eq('brand_id', brandId)
    .eq('type', 'direct');
  if (error) {
    if (missingCompetitorTypeColumn(error)) return [];
    throw new Error(error.message);
  }
  return (data ?? []).map((row) => ({ id: row.id as string, name: row.name as string }));
}
