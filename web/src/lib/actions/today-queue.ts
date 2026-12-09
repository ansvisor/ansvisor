'use server';

import { createClient } from '@/lib/supabase/server';
import { API_BASE_URL } from '@/config/api';
import type { ActionItem } from '@/lib/actions/action-center';
import { taskProgress } from '@/lib/action-center/registry';
import { readEntityCounts } from '@/lib/action-center/entity-counts';
import { ACTION_COLUMNS, actionItemFromRow, type ActionRow } from '@/lib/action-center/rows';
import { skippedActions } from '@/lib/action-center/focus';
import { readQueueOrder, upNextIds, type UpNextCandidate } from '@/lib/action-center/queue';
import { readUserBrandState } from '@/lib/actions/user-brand-state';
import { isUuid } from '@/lib/user-brand-state';

/** An action up next: as the Actions list reads it. */
export interface UpNextItem {
  id: string;
  action: ActionItem;
}

export interface TodayQueueRead {
  /** After the focus, in the server's order. */
  upNext: UpNextItem[];
  /** The Inbox's pick of the day, for its Daily suggestion chip; null when none. */
  suggestedId: string | null;
  /** The ranked actions after the ten the server lists, for the "Later" line. */
  more: number;
}

/**
 * Today's queue after the person's focus (development plan, item 02), on a
 * brand: the server's ranking (GET /api/action-center/today, the one the
 * focus and the Chat Inbox use), without the focus's actions (`focusIds`,
 * as Today shows them) and what the focus leaves out, read as the person
 * (RLS). Reads only. Throws on a failed read: Today then shows its focus
 * without the queue.
 */
export async function getTodayQueue(brandId: string, focusIds: string[]): Promise<TodayQueueRead> {
  const empty: TodayQueueRead = { upNext: [], suggestedId: null, more: 0 };
  if (!isUuid(brandId)) return empty;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!user || !session) throw new Error('Not authenticated');

  const [state, res] = await Promise.all([
    readUserBrandState(brandId),
    fetch(`${API_BASE_URL}/api/action-center/today?brandId=${encodeURIComponent(brandId)}`, {
      headers: { Authorization: `Bearer ${session.access_token}` },
      cache: 'no-store',
    }),
  ]);
  if (!res.ok) throw new Error(`Server error: ${res.status}`);
  const order = readQueueOrder(await res.json().catch(() => null));
  if (order.ids.length === 0) return { ...empty, more: order.more };

  const rows = await supabase
    .from('actions')
    .select(ACTION_COLUMNS)
    .eq('brand_id', brandId)
    .is('deleted_at', null)
    .in('id', order.ids);
  if (rows.error) throw new Error(rows.error.message);
  const actionRows = (rows.data ?? []) as ActionRow[];
  const candidates = new Map<string, UpNextCandidate>(
    actionRows.map((row) => [
      row.id,
      { id: row.id, kind: row.kind, status: row.status, assigneeId: row.assignee_id },
    ]),
  );
  const ids = upNextIds({
    ranking: order.ids,
    focusIds: new Set(focusIds.filter(isUuid).map((id) => id.toLowerCase())),
    actions: candidates,
    skipped: skippedActions(state?.hidden ?? {}),
    userId: user.id,
  });

  if (ids.length === 0) return { upNext: [], suggestedId: order.suggestedId, more: order.more };
  const [tasks, entityCounts] = await Promise.all([
    supabase.from('action_tasks').select('action_id, status').in('action_id', ids),
    readEntityCounts(supabase, ids),
  ]);
  if (tasks.error) throw new Error(tasks.error.message);
  const statusesOf = new Map<string, string[]>();
  for (const task of tasks.data ?? []) {
    statusesOf.set(task.action_id, [...(statusesOf.get(task.action_id) ?? []), task.status]);
  }

  const rowOf = new Map(actionRows.map((row) => [row.id, row]));
  const upNext = ids.flatMap((id) => {
    const row = rowOf.get(id);
    if (!row) return [];
    const progress = taskProgress(statusesOf.get(id) ?? []);
    return [
      {
        id,
        action: actionItemFromRow(row, {
          assignee: null,
          taskTotal: progress.total,
          taskCompleted: progress.completed,
          signalCount: 0,
          entityCounts: entityCounts.get(id),
        }),
      },
    ];
  });
  return { upNext, suggestedId: order.suggestedId, more: order.more };
}
