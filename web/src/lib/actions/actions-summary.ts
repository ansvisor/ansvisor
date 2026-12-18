'use server';

/**
 * Action Center › Actions › Summary (unified work, PR 5): the month so far
 * on one screen. A read, open while a workspace is read-only, as the person
 * (RLS): the actions that came in, those taken on (accepted_at, 00644), the
 * ones stuck (open and stale, or past their due day), and the month's
 * completed work with who did it and what it measurably changed
 * (getThisMonthWork). Answers as a value, never thrown (#1777).
 */

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { OPEN_ACTION_STATUSES, type ActionStatus } from '@/lib/action-center/registry';
import { getThisMonthWork } from '@/lib/actions/insights-this-month';
import type { ActionsSummaryResult } from '@/lib/action-center/summary';

// guid, not uuid: the demo brand's id is made by hand.
const input = z.object({
  brandId: z.guid(),
  from: z.iso.datetime({ offset: true }),
  to: z.iso.datetime({ offset: true }),
  today: z.iso.date(),
});

/** The month so far (`from` → `to`, the browser's month); `today` is the person's day, for past due. */
export async function getActionsSummary(
  brandId: string,
  range: { from: string; to: string; today: string },
): Promise<ActionsSummaryResult> {
  const parsed = input.safeParse({ brandId, ...range });
  if (!parsed.success) return { ok: false };
  const { from, to, today } = parsed.data;
  try {
    const supabase = await createClient();
    const count = () => supabase.from('actions').select('id', { count: 'exact', head: true });
    const [came, accepted, stuck, month] = await Promise.all([
      count().eq('brand_id', brandId).gte('created_at', from).lte('created_at', to),
      count().eq('brand_id', brandId).gte('accepted_at', from).lte('accepted_at', to),
      count()
        .eq('brand_id', brandId)
        .in('status', OPEN_ACTION_STATUSES as ActionStatus[])
        .or(`stale_at.not.is.null,due_date.lt.${today}`),
      getThisMonthWork(brandId, { from, to }),
    ]);
    if (came.error) throw came.error;
    if (accepted.error) throw accepted.error;
    if (stuck.error) throw stuck.error;
    if (!month.ok) return { ok: false };
    return {
      ok: true,
      summary: {
        came: came.count ?? 0,
        accepted: accepted.count ?? 0,
        stuck: stuck.count ?? 0,
        work: month.work,
      },
    };
  } catch (error) {
    console.error('[actions-summary] could not read:', (error as Error)?.message ?? error);
    return { ok: false };
  }
}
