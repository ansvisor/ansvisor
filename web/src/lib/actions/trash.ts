'use server';

import { z } from 'zod';
import { isDailyRuns } from '@/lib/daily-runs';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { brandPromptRoom } from '@/lib/pitch-usage';
import { placeNewPrompt, promptLocationCount } from '@/lib/prompt-locations';
import { getBrandContext, settleOrgSlots } from '@/lib/prompt-writes';
import { assertWritable } from '@/lib/subscription-guard';
import { createClient } from '@/lib/supabase/server';
import {
  outranTimeLimit,
  TRASH_DELETE_BATCH,
  TRASH_KINDS,
  TRASH_LIST_MAX,
  trashDaysLeft,
  type RestoreResult,
  type TrashItem,
  type TrashKind,
  type TrashRef,
} from '@/lib/trash';
import { weeklyTrackingAllowed } from '@/lib/weekly-tracking';

/**
 * Settings › Trash (#4240, 00797). Everything runs as the signed-in person:
 * the table's policies and trash_restore let an admin or a manager use the
 * trash of the brands they can reach, as they may delete there, and nobody
 * else. No admin client.
 */

const id = z.guid();
const ref = z.union([z.object({ id }), z.object({ kind: z.enum(TRASH_KINDS), itemId: id })]);

export type TrashRead = { ok: true; items: TrashItem[]; total: number } | { ok: false };

/** What is in the trash of the person's brands, the newest first. */
export async function getTrash(): Promise<TrashRead> {
  try {
    const supabase = await createClient();
    const { data, error, count } = await supabase
      .from('trash_items')
      .select('id, kind, title, detail, brand_id, deleted_by, deleted_at, expires_at', {
        count: 'exact',
      })
      .gt('expires_at', new Date().toISOString())
      .order('deleted_at', { ascending: false })
      .limit(TRASH_LIST_MAX);
    if (error) throw new Error(error.message);
    const rows = data ?? [];
    const people = [...new Set(rows.flatMap((row) => row.deleted_by ?? []))];
    const [brands, profiles] = await Promise.all([
      supabase
        .from('brands')
        .select('id, name')
        .in('id', [...new Set(rows.map((row) => row.brand_id))]),
      supabase.from('profiles').select('id, full_name').in('id', people),
    ]);
    const brandName = new Map((brands.data ?? []).map((brand) => [brand.id, brand.name]));
    const personName = new Map((profiles.data ?? []).map((p) => [p.id, p.full_name]));
    return {
      ok: true,
      total: count ?? rows.length,
      items: rows.map((row) => {
        const detail = (row.detail ?? {}) as { topic?: string | null; prompts?: number };
        return {
          id: row.id,
          kind: row.kind as TrashKind,
          title: row.title,
          brandId: row.brand_id,
          brandName: brandName.get(row.brand_id) ?? '',
          deletedBy: (row.deleted_by && personName.get(row.deleted_by)) || null,
          deletedAt: row.deleted_at,
          daysLeft: trashDaysLeft(row.expires_at),
          topic: detail.topic ?? null,
          prompts: detail.prompts ?? 0,
        };
      }),
    };
  } catch (error) {
    console.error('[trash] could not read the trash:', error);
    return { ok: false };
  }
}

/**
 * Puts one thing back, with its history. A prompt that was being tracked is
 * measured against the plan first, as the plan counts it (its countries, runs
 * a day and weekly tracking): without room it comes back waiting for a spot,
 * as any prompt past the limit is saved.
 */
export async function restoreTrashItem(input: TrashRef): Promise<RestoreResult> {
  const parsed = ref.safeParse(input);
  if (!parsed.success) return { ok: false, reason: 'gone' };
  await assertWritable();
  try {
    const supabase = await createClient();
    const wanted = parsed.data;
    const query = supabase.from('trash_items').select('id, kind, brand_id, detail');
    const { data: item, error } = await (
      'id' in wanted
        ? query.eq('id', wanted.id)
        : query.eq('kind', wanted.kind).eq('item_id', wanted.itemId)
    ).maybeSingle();
    if (error) throw new Error(error.message);
    if (!item) return { ok: false, reason: 'gone' };

    const detail = (item.detail ?? {}) as {
      active?: boolean;
      regions?: unknown[] | null;
      daily_runs?: number;
      tracking_frequency?: string;
    };
    const tracked = item.kind === 'prompt' && detail.active === true;
    let wait = false;
    let organizationId: string | null = null;
    if (tracked) {
      ({ organizationId } = await getBrandContext(supabase, item.brand_id));
      const orgPlan = await getOrgPlan(organizationId);
      const [{ plan, usage }, { data: settings }] = await Promise.all([
        brandPromptRoom(supabase, orgPlan, organizationId, item.brand_id),
        supabase
          .from('organizations')
          .select('max_daily_runs, weekly_tracking')
          .eq('id', organizationId)
          .maybeSingle(),
      ]);
      const org = settings as { max_daily_runs?: unknown; weekly_tracking?: unknown } | null;
      const mostRuns = isDailyRuns(org?.max_daily_runs) ? org.max_daily_runs : 1;
      const places = promptLocationCount(
        detail.regions,
        // trash_restore brings it back with no more runs than are allowed now.
        Math.min(detail.daily_runs ?? 1, mostRuns),
        // Where weekly tracking is off, a weekly prompt counts as a daily one.
        weeklyTrackingAllowed(orgPlan, org?.weekly_tracking) ? detail.tracking_frequency : 'daily',
      );
      wait = placeNewPrompt(plan, usage.total, places) === 'wait';
    }

    const { data, error: restoreError } = await supabase.rpc('trash_restore', {
      p_trash: item.id,
      p_wait: wait,
    });
    if (outranTimeLimit(restoreError)) return { ok: false, reason: 'too_long' };
    // A custom role with content but not daily work (00671) may delete a
    // draft, not write one.
    if (restoreError?.code === '42501') return { ok: false, reason: 'role' };
    if (restoreError) throw new Error(restoreError.message);
    if (!data) return { ok: false, reason: 'gone' };
    if (organizationId && !wait) await settleOrgSlots(organizationId);
    const result = data as { waiting?: boolean; lost_topic?: boolean };
    return {
      ok: true,
      kind: item.kind as TrashKind,
      waiting: result.waiting === true,
      lostTopic: result.lost_topic === true,
    };
  } catch (error) {
    console.error('[trash] could not restore an item:', error);
    return { ok: false, reason: 'failed' };
  }
}

/** Deletes items for good; how many went. Fewer than asked: gone already, or not theirs. */
export async function deleteTrashItems(
  ids: string[],
): Promise<{ ok: true; deleted: number } | { ok: false }> {
  const parsed = z.array(id).min(1).max(TRASH_DELETE_BATCH).safeParse(ids);
  if (!parsed.success) return { ok: false };
  await assertWritable();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('trash_items')
    .delete()
    .in('id', parsed.data)
    .select('id');
  if (error) {
    console.error('[trash] could not delete items for good:', error.message);
    return { ok: false };
  }
  return { ok: true, deleted: data?.length ?? 0 };
}
