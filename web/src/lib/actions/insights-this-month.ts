'use server';

/**
 * Visibility › Overview's "Ansvisor this month for you" card (Plan v3 item
 * 4). A read, open while a workspace is read-only, as the person (RLS): the
 * month's completed actions (actions), whether an agent shipped or helped
 * with each (ship_events.execution_mode, 00421; chat_agent_runs), their
 * tasks' time estimates (action_tasks.details.effort), the open actions,
 * and the prompts whose position rose (prompt_position_summaries_json,
 * 00153, which checks brand access itself). A file of its own, so the
 * Overview doesn't load the Action Center's actions. Answers as a value,
 * never thrown (#1777): the card hides on a failed read, the page goes on.
 */

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { OPEN_ACTION_STATUSES, type ActionStatus } from '@/lib/action-center/registry';
import { previousWindow } from '@/lib/prompt-position-summary';
import {
  promptsMovedUp,
  thisMonthWork,
  type ActionWork,
  type CompletedActionRow,
  type PositionSummaryRow,
  type ThisMonthWork,
} from '@/lib/insights-this-month';

export type ThisMonthWorkResult = { ok: true; work: ThisMonthWork } | { ok: false };

/** Most completed actions a month reads: far past what a brand completes. */
const MONTH_MAX = 500;
/** Ids one `in` filter takes, so a request's address stays short. */
const IN_CHUNK = 100;

// guid, not uuid: the demo brand's id is made by hand.
const input = z.object({
  brandId: z.guid(),
  from: z.iso.datetime({ offset: true }),
  to: z.iso.datetime({ offset: true }),
});

type Supabase = Awaited<ReturnType<typeof createClient>>;

function chunks<T>(list: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += IN_CHUNK) out.push(list.slice(i, i + IN_CHUNK));
  return out;
}

async function readWork(
  supabase: Supabase,
  brandId: string,
  ids: string[],
): Promise<Map<string, ActionWork>> {
  const work = new Map<string, ActionWork>(
    ids.map((id) => [id, { shipModes: [], agentRunDone: false, efforts: [] }]),
  );
  for (const part of chunks(ids)) {
    const [ships, runs, tasks] = await Promise.all([
      supabase
        .from('ship_events')
        .select('action_id, execution_mode')
        .eq('brand_id', brandId)
        .in('action_id', part),
      supabase
        .from('chat_agent_runs')
        .select('action_id')
        .eq('brand_id', brandId)
        .eq('status', 'done')
        .in('action_id', part),
      supabase
        .from('action_tasks')
        .select('action_id, effort:details->>effort')
        .in('action_id', part),
    ]);
    if (ships.error) throw ships.error;
    if (runs.error) throw runs.error;
    if (tasks.error) throw tasks.error;
    for (const row of (ships.data ?? []) as { action_id: string; execution_mode: string }[]) {
      work.get(row.action_id)?.shipModes.push(row.execution_mode);
    }
    for (const row of (runs.data ?? []) as { action_id: string | null }[]) {
      const w = row.action_id ? work.get(row.action_id) : undefined;
      if (w) w.agentRunDone = true;
    }
    for (const row of (tasks.data ?? []) as unknown as {
      action_id: string;
      effort: string | null;
    }[]) {
      work.get(row.action_id)?.efforts.push(row.effort ?? null);
    }
  }
  return work;
}

async function positionRows(
  supabase: Supabase,
  brandId: string,
  window: { from: string; to: string },
): Promise<PositionSummaryRow[]> {
  const { data, error } = await supabase.rpc('prompt_position_summaries_json', {
    p_brand_id: brandId,
    p_date_from: window.from,
    p_date_to: window.to,
  });
  if (error) throw error;
  // Null when the person isn't a member of the brand's organization.
  return (Array.isArray(data) ? data : []) as unknown as PositionSummaryRow[];
}

/** The card's figures for the month so far (`from` → `to`, the browser's month). */
export async function getThisMonthWork(
  brandId: string,
  range: { from: string; to: string },
): Promise<ThisMonthWorkResult> {
  const parsed = input.safeParse({ brandId, ...range });
  if (!parsed.success) return { ok: false };
  const { from, to } = parsed.data;
  try {
    const supabase = await createClient();
    const [completedRes, openRes] = await Promise.all([
      supabase
        .from('actions')
        .select(
          'id, action_no, brand_no, kind, category, payload, completed_at, position_outcome, validation',
        )
        .eq('brand_id', brandId)
        .eq('status', 'completed')
        .gte('completed_at', from)
        .lte('completed_at', to)
        .order('completed_at', { ascending: false })
        .limit(MONTH_MAX),
      supabase
        .from('actions')
        .select('id', { count: 'exact', head: true })
        .eq('brand_id', brandId)
        .in('status', OPEN_ACTION_STATUSES as ActionStatus[]),
    ]);
    if (completedRes.error) throw completedRes.error;
    if (openRes.error) throw openRes.error;
    const completed = (completedRes.data ?? []) as unknown as CompletedActionRow[];

    const [work, movedUp] = await Promise.all([
      readWork(
        supabase,
        brandId,
        completed.map((row) => row.id),
      ),
      // The rank tile is a best effort: without it the card still shows its work.
      Promise.all([
        positionRows(supabase, brandId, { from, to }),
        positionRows(supabase, brandId, previousWindow({ from, to })),
      ])
        .then(([current, previous]) => promptsMovedUp(current, previous))
        .catch((error: unknown) => {
          console.error('[this-month] could not read positions:', (error as Error)?.message);
          return null;
        }),
    ]);

    return {
      ok: true,
      work: thisMonthWork({
        completed,
        work,
        movedUp,
        open: openRes.count ?? 0,
        capped: completed.length >= MONTH_MAX,
      }),
    };
  } catch (error) {
    console.error('[this-month] could not read the month:', (error as Error)?.message ?? error);
    return { ok: false };
  }
}
