import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isLive, readDraftQueue, type QueuedDraft } from '@/lib/content/draft-queue';

/** How often the queue is read while something in it waits or is written. */
export const QUEUE_POLL_MS = 8_000;

/**
 * Where the brand's queued drafts stand, by opportunity: read once, then
 * every few seconds while one waits or is written. `onMoved` runs when one
 * started or ended, for the Plan to read its drafts again. A read that fails
 * keeps the last one.
 */
export function useDraftQueue(brandId: string | null, onMoved: () => void) {
  const [read, setRead] = useState<{ brandId: string; items: QueuedDraft[] } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const moved = useRef(onMoved);
  useEffect(() => {
    moved.current = onMoved;
  });
  const last = useRef<{ brandId: string; statuses: string } | null>(null);

  const items = useMemo(
    () => (read && read.brandId === brandId ? read.items : []),
    [read, brandId],
  );
  const live = items.some(isLive);

  useEffect(() => {
    if (!brandId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = async () => {
      try {
        const next = await readDraftQueue(brandId);
        if (cancelled) return;
        const statuses = next.map((item) => `${item.id}:${item.status}:${item.draftId}`).join();
        if (last.current?.brandId === brandId && last.current.statuses !== statuses) {
          moved.current();
        }
        last.current = { brandId, statuses };
        setRead({ brandId, items: next });
        if (next.some(isLive)) timer = setTimeout(look, QUEUE_POLL_MS);
      } catch (err) {
        console.error('Failed to read the draft queue:', err);
        if (!cancelled && last.current?.brandId === brandId)
          timer = setTimeout(look, QUEUE_POLL_MS);
      }
    };
    void look();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [brandId, attempt]);

  const refresh = useCallback(() => setAttempt((n) => n + 1), []);
  const byOpportunity = useMemo(
    () => new Map(items.map((item) => [item.opportunityId, item])),
    [items],
  );
  return { items, byOpportunity, live, refresh };
}
