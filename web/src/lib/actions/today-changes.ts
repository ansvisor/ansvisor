'use server';

import { createClient } from '@/lib/supabase/server';
import { resolveAgentAuth } from '@/lib/agent/auth';
import { getVisibilitySummaryFor } from '@/lib/mcp/data';
import { standingFrom } from '@/lib/action-center/focus';
import { mapSignalRows, SIGNAL_ROW_COLUMNS, type Signal, type SignalRow } from '@/lib/signals/map';
import { OPEN_SIGNAL_STATUSES, type SignalStatus } from '@/lib/signals/registry';
import {
  defaultPeriod,
  isChangePeriod,
  PERIOD_DAYS,
  periodStart,
  pickPeriodChanges,
  type ChangePeriod,
  type ChangeSeen,
  type PeriodStanding,
} from '@/lib/action-center/since';

/** Today's "Changes in the last 7 days": the period, where it starts, and the changes to list. */
export interface TodayChanges {
  /** The period read: the person's choice, or the brand's default. */
  period: ChangePeriod;
  /** The period Today opens on without a choice (Yesterday in the brand's first week). */
  defaultPeriod: ChangePeriod;
  /** The window's start. Yesterday: the earlier of the last visit and the latest nightly run's start. */
  since: string;
  /** The biggest high and medium impact changes, at most 5. */
  items: Signal[];
  /** Every high and medium impact change in the window. */
  total: number;
  /** The low impact ones: "Small moves are in all signals". */
  small: number;
  /** For each listed change, by signal id: the period's runs it was seen in, and whether it lasts. */
  seen: Record<string, ChangeSeen>;
  /** Over 7 or 30 days: the brand's average score and rank against the period before; else null. */
  standing: PeriodStanding | null;
}

const DAY_MS = 86_400_000;

/** Runs read for "seen in N of M runs": the longest period and a day. */
const RUN_DAYS = PERIOD_DAYS['30d'] + 1;

const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * "Changes in the last 7 days" on Action Center › Today: the brand's open
 * signals (new or acknowledged) found or found again in the period (Yesterday,
 * 7 days or 30 days; `period` null opens on the brand's default), with how
 * many of the period's completed nightly runs each was seen in
 * (lib/action-center/since.ts). Yesterday starts at the person's last visit
 * or the latest nightly run's start, whichever is earlier, at most a week
 * back. `hidden` is the person's menu sections that are off: their signals
 * aren't listed. Over 7 or 30 days, the brand's average visibility and rank
 * against the period before, as Monday's Last week reads them. Read as the
 * person (RLS), no new table; throws on a failed read of the signals or runs,
 * and Today then shows itself without the part.
 */
export async function getTodayChanges(
  brandId: string,
  seenAt: string | null,
  hidden: string[],
  period: ChangePeriod | null = null,
): Promise<TodayChanges> {
  const supabase = await createClient();
  const now = new Date();
  const [nightly, first, recent] = await Promise.all([
    supabase
      .from('tracking_runs')
      .select('started_at')
      .eq('brand_id', brandId)
      .eq('source', 'cron')
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('tracking_runs')
      .select('completed_at')
      .eq('brand_id', brandId)
      .not('completed_at', 'is', null)
      .order('completed_at', { ascending: true })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('tracking_runs')
      .select('completed_at')
      .eq('brand_id', brandId)
      .eq('source', 'cron')
      .gte('completed_at', new Date(now.getTime() - RUN_DAYS * DAY_MS).toISOString())
      .order('completed_at', { ascending: false })
      .limit(200),
  ]);
  for (const read of [nightly, first, recent]) if (read.error) throw new Error(read.error.message);
  const opening = defaultPeriod((first.data?.completed_at as string | undefined) ?? null, now);
  const chosen = isChangePeriod(period) ? period : opening;
  const since = periodStart(chosen, {
    seenAt,
    nightlyStart: (nightly.data?.started_at as string | undefined) ?? null,
    now,
  });

  const [signals, standing] = await Promise.all([
    supabase
      .from('signals')
      .select(SIGNAL_ROW_COLUMNS)
      .eq('brand_id', brandId)
      .in('status', OPEN_SIGNAL_STATUSES as SignalStatus[])
      .or(`detected_at.gte.${since},last_detected_at.gte.${since}`)
      .order('last_detected_at', { ascending: false })
      .limit(500),
    chosen === 'yesterday'
      ? Promise.resolve(null)
      : periodStanding(brandId, PERIOD_DAYS[chosen], now).catch(() => null),
  ]);
  if (signals.error) throw new Error(signals.error.message);
  const runs = ((recent.data ?? []) as { completed_at: string }[]).map((run) => run.completed_at);
  const picked = pickPeriodChanges(
    mapSignalRows((signals.data ?? []) as SignalRow[]),
    new Set(hidden),
    chosen,
    runs,
    since,
  );
  return { period: chosen, defaultPeriod: opening, since, standing, ...picked };
}

/**
 * The brand's average visibility and rank over the last `days` (UTC days,
 * today included) against the `days` before, from the overview read behind
 * Chat's get_overview_summary; null when it can't be read.
 */
async function periodStanding(
  brandId: string,
  days: number,
  now: Date,
): Promise<PeriodStanding | null> {
  const auth = await resolveAgentAuth();
  if (!auth) return null;
  const end = now.getTime();
  const range = (from: number, to: number) => ({
    brandId,
    dateFrom: utcDay(from),
    dateTo: utcDay(to),
  });
  const [current, previous] = await Promise.all([
    getVisibilitySummaryFor(auth, range(end - (days - 1) * DAY_MS, end)),
    getVisibilitySummaryFor(auth, range(end - (2 * days - 1) * DAY_MS, end - days * DAY_MS)),
  ]);
  if (!current) return null;
  const over = standingFrom(current, previous);
  if (!over) return null;
  const before = previous ? standingFrom(previous, null) : null;
  return {
    score: over.score,
    change: over.change,
    rank: over.rank,
    rankBefore: before?.rank ?? null,
  };
}
