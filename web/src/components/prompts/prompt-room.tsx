'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { getLocationQuota } from '@/lib/actions/prompt';
import { cn } from '@/lib/utils';

/**
 * What adding prompts costs, said before the click (UX-01): each prompt
 * added from a suggestion, a fan-out search, Generate by topic or an
 * untracked Google query is tracked at the brand's location, so it uses one
 * of the plan's prompt locations. Past what's left the rest are saved
 * waiting for a spot, as today: the line only says so first, it never
 * blocks the add.
 */

/**
 * Prompt locations left on the plan: null when the plan has no cap, or the
 * quota couldn't be read (the server still checks each prompt).
 */
export function roomLeftOf(
  quota: { maxPrompts: number; used: number } | null | undefined,
): number | null {
  if (!quota || typeof quota.maxPrompts !== 'number' || quota.maxPrompts < 0) return null;
  return Math.max(0, quota.maxPrompts - (quota.used ?? 0));
}

/** Of `count` prompts, how many are tracked now and how many wait for a spot. */
export function splitByRoom(count: number, left: number): { now: number; wait: number } {
  const now = Math.min(count, Math.max(0, left));
  return { now, wait: count - now };
}

/**
 * The prompt locations left on the brand's plan, read once for a surface
 * and again after `reload()` (an add changed them). null while reading, on
 * an unlimited plan or when it can't be read: the line is left out then.
 */
export function usePromptRoom(brandId: string): {
  left: number | null;
  /** The prompt locations the plan has; null for no limit, or not read. */
  max: number | null;
  /** The plan's room was read: a null `left` then means no limit (or unreadable). */
  read: boolean;
  reload: () => void;
} {
  const [reads, setReads] = useState(0);
  const [room, setRoom] = useState<{
    key: string;
    left: number | null;
    max: number | null;
  } | null>(null);
  const key = `${brandId}|${reads}`;

  useEffect(() => {
    let cancelled = false;
    Promise.resolve()
      .then(() => getLocationQuota(brandId))
      .catch(() => null)
      .then((quota) => {
        if (!cancelled) {
          const left = roomLeftOf(quota);
          setRoom({ key, left, max: left === null ? null : (quota?.maxPrompts ?? null) });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [brandId, key]);

  const reload = useCallback(() => setReads((n) => n + 1), []);
  // The last read stays shown while the next one runs, for the same brand.
  const read = room !== null && room.key.startsWith(`${brandId}|`);
  return { left: read ? room.left : null, max: read ? room.max : null, read, reload };
}

/**
 * Each prompt added uses a prompt location, and how many are left: the
 * line beside a list of single adds (+ or Track). Nothing when `left` is null.
 */
export function PromptRoomLeft({ left, className }: { left: number | null; className?: string }) {
  const t = useTranslations('prompts.room');
  if (left === null) return null;
  return (
    <span
      data-prompt-room
      className={cn(
        'text-xs',
        left === 0 ? 'text-amber-700 dark:text-amber-300' : 'text-muted-foreground',
        className,
      )}
    >
      {left === 0 ? t('fullEach') : t('eachUses', { left })}
    </span>
  );
}

/**
 * "Uses N of your M prompt locations left", and "K go now · M wait for a
 * spot" past what's left ("No prompt locations left" with none). Nothing on an unlimited plan or an unread
 * quota (`left` null), or with nothing to add.
 */
export function PromptRoomLine({
  count,
  left,
  className,
}: {
  count: number;
  left: number | null;
  className?: string;
}) {
  const t = useTranslations('prompts.room');
  if (left === null || count <= 0) return null;
  const { now, wait } = splitByRoom(count, left);
  return (
    <span
      data-prompt-room
      className={cn(
        'text-xs',
        wait > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-muted-foreground',
        className,
      )}
    >
      {left === 0 ? (
        t('full', { count })
      ) : (
        <>
          {t('uses', { count, left })}
          {wait > 0 && ` · ${t('split', { now, wait })}`}
        </>
      )}
    </span>
  );
}
