import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/supabase';

/**
 * Trash (#4240, 00797): a deleted prompt, topic or draft leaves its table
 * for 30 days, with everything a delete would have taken along, so nothing
 * else in the app can read it. Shared by the actions that delete and by
 * Settings › Trash.
 */

export const TRASH_KINDS = ['prompt', 'topic', 'content'] as const;
export type TrashKind = (typeof TRASH_KINDS)[number];

export const TRASH_DAYS = 30;
/** Most items listed at once, the newest first. */
export const TRASH_LIST_MAX = 500;
/** Items deleted for good per call. */
export const TRASH_DELETE_BATCH = 50;

export interface TrashItem {
  id: string;
  kind: TrashKind;
  title: string;
  brandId: string;
  brandName: string;
  /** Who deleted it: their name now; null once they left. */
  deletedBy: string | null;
  deletedAt: string;
  daysLeft: number;
  /** A prompt's topic when it was deleted. */
  topic: string | null;
  /** How many prompts a topic held. */
  prompts: number;
}

/** What to restore: a row of the trash, or the thing just deleted (Undo). */
export type TrashRef = { id: string } | { kind: TrashKind; itemId: string };

export type RestoreResult =
  | { ok: true; kind: TrashKind; waiting: boolean; lostTopic: boolean }
  /**
   * gone: restored, deleted for good or expired meanwhile, or not theirs to
   * restore. role: their custom role may delete it but not write it again.
   * too_long: its history outran the database's time limit; still in the trash.
   */
  | { ok: false; reason: 'gone' | 'role' | 'too_long' | 'failed' };

/** What `settings.trash` says about a restore that failed for a reason worth telling. */
export const RESTORE_WHY = { role: 'restoreRole', too_long: 'restoreTooLong' } as const;

/** The database stopped the statement at its time limit, and undid all of it. */
export function outranTimeLimit(error: { code?: string } | null): boolean {
  return error?.code === '57014';
}

/** Moving it to the trash outran the time limit: nothing was deleted. */
export class TrashTooLong extends Error {}

/** Whole days until it is deleted for good, the last one counted: 1 on its last day. */
export function trashDaysLeft(expiresAt: string, now: number = Date.now()): number {
  return Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 86_400_000));
}

/**
 * Moves one thing to its brand's trash, as the signed-in person. False when
 * there is no such thing or they may not delete it; throws when it failed,
 * and then nothing was deleted (TrashTooLong: a very long history).
 */
export async function putInTrash(
  supabase: Pick<SupabaseClient<Database>, 'rpc'>,
  kind: TrashKind,
  itemId: string,
): Promise<boolean> {
  const { data, error } = await supabase.rpc('trash_put', { p_kind: kind, p_item: itemId });
  if (outranTimeLimit(error)) throw new TrashTooLong(error?.message);
  if (error) throw new Error(error.message);
  return data !== null;
}

/**
 * Restores several, one after another (a prompt brings its whole history),
 * and counts how they went. It goes on past one that fails.
 */
export async function restoreAll(
  refs: TrashRef[],
  restore: (ref: TrashRef) => Promise<RestoreResult>,
): Promise<{
  restored: number;
  waiting: number;
  lostTopic: number;
  failed: number;
  /** Why some failed, where there is something to say. */
  why: (keyof typeof RESTORE_WHY)[];
}> {
  const tally = { restored: 0, waiting: 0, lostTopic: 0, failed: 0 };
  const why = new Set<keyof typeof RESTORE_WHY>();
  for (const ref of refs) {
    const result = await restore(ref).catch((): RestoreResult => ({ ok: false, reason: 'failed' }));
    if (!result.ok) {
      tally.failed++;
      if (result.reason === 'role' || result.reason === 'too_long') why.add(result.reason);
      continue;
    }
    tally.restored++;
    if (result.waiting) tally.waiting++;
    if (result.lostTopic) tally.lostTopic++;
  }
  return { ...tally, why: [...why] };
}
