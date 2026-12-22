'use server';

/**
 * Visibility › Overview's rival alerts (Plan v3 item 6): the brand's open
 * `competitor_crossed` and `competitor_overtaken` signals of the last week,
 * and its nightly runs' completion times, so the page can tell a lasting pass
 * from one day's swing (lib/rival-alerts.ts). A read, open while a workspace
 * is read-only, as the person (RLS), no new table. Answers as a value, never
 * thrown (#1777): the alerts hide on a failed read, the page goes on.
 */

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { OPEN_SIGNAL_STATUSES, type SignalStatus } from '@/lib/signals/registry';
import {
  competitorIdOf,
  RIVAL_KINDS,
  RIVAL_WINDOW_DAYS,
  rivalFigures,
  type RivalKind,
  type RivalSignal,
} from '@/lib/rival-alerts';

export type RivalSignalsResult =
  | { ok: true; signals: RivalSignal[]; runs: string[]; now: string }
  | { ok: false };

const DAY_MS = 86_400_000;
/** Far past the competitors a brand tracks. */
const SIGNALS_MAX = 100;

// guid, not uuid: the demo brand's id is made by hand.
const input = z.guid();

interface Row {
  id: string;
  kind: string;
  dedup_key: string | null;
  detected_at: string;
  last_detected_at: string;
  payload: Record<string, unknown> | null;
  action_id: string | null;
}

export async function getRivalSignals(brandId: string): Promise<RivalSignalsResult> {
  const parsed = input.safeParse(brandId);
  if (!parsed.success) return { ok: false };
  try {
    const supabase = await createClient();
    const now = new Date();
    // A day past the window, so the run that raised a signal is counted too.
    const since = new Date(now.getTime() - (RIVAL_WINDOW_DAYS + 1) * DAY_MS).toISOString();
    const [signals, runs] = await Promise.all([
      supabase
        .from('signals')
        .select('id, kind, dedup_key, detected_at, last_detected_at, payload, action_id')
        .eq('brand_id', parsed.data)
        .in('kind', [...RIVAL_KINDS])
        .in('status', OPEN_SIGNAL_STATUSES as SignalStatus[])
        .gte('last_detected_at', since)
        .order('last_detected_at', { ascending: false })
        .limit(SIGNALS_MAX),
      supabase
        .from('tracking_runs')
        .select('completed_at')
        .eq('brand_id', parsed.data)
        .eq('source', 'cron')
        .gte('completed_at', since)
        .order('completed_at', { ascending: false })
        .limit(50),
    ]);
    if (signals.error || runs.error) return { ok: false };
    return {
      ok: true,
      now: now.toISOString(),
      runs: ((runs.data ?? []) as { completed_at: string }[]).map((run) => run.completed_at),
      signals: ((signals.data ?? []) as Row[]).map((row) => ({
        id: row.id,
        kind: row.kind as RivalKind,
        competitorId: competitorIdOf(row.dedup_key),
        ...rivalFigures(row.payload),
        detectedAt: row.detected_at,
        lastDetectedAt: row.last_detected_at,
        actionId: row.action_id,
      })),
    };
  } catch {
    return { ok: false };
  }
}
