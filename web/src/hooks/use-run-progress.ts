'use client';

import { useEffect, useRef, useState } from 'react';
import { JUST_IN_MS } from '@/hooks/use-just-in';
import { rowsJustDone, type RunProgress } from '@/lib/run-progress';
import { getRunProgress } from '@/lib/visibility-reads';

/** How often a run's answers are read while it goes on. */
export const RUN_PROGRESS_POLL_MS = 20_000;
/** And how often a page without one looks whether it started. */
export const RUN_PROGRESS_IDLE_MS = 120_000;

const NO_ROWS: ReadonlySet<string> = new Set();
const NO_IDS: readonly string[] = [];

/**
 * The brand's running full run, read again every RUN_PROGRESS_POLL_MS while
 * the tab is in sight; null when none goes on. `promptIds`: the rows in
 * view, whose platforms it says; `lit`: those that got their last answer at
 * the latest read, for JUST_IN_MS. `onEnd`: the run this page followed is
 * done, so its numbers can be read again.
 */
export function useRunProgress(
  brandId: string | null,
  {
    enabled = true,
    promptIds = NO_IDS,
    onEnd,
  }: { enabled?: boolean; promptIds?: readonly string[]; onEnd?: () => void } = {},
): { progress: RunProgress | null; lit: ReadonlySet<string> } {
  const [state, setState] = useState<{ brandId: string; progress: RunProgress | null } | null>(
    null,
  );
  const [lit, setLit] = useState(NO_ROWS);
  const last = useRef<{ brandId: string; progress: RunProgress | null } | null>(null);
  const ended = useRef(onEnd);
  useEffect(() => {
    ended.current = onEnd;
  }, [onEnd]);

  const rows = promptIds.join(',');
  useEffect(() => {
    if (!enabled || !brandId) return undefined;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      const going = last.current?.brandId === brandId && last.current.progress !== null;
      timer = setTimeout(tick, going ? RUN_PROGRESS_POLL_MS : RUN_PROGRESS_IDLE_MS);
    };
    async function tick() {
      if (!document.hidden) {
        // A failed read keeps what the page says until the next one.
        const progress = await getRunProgress(brandId!, rows ? rows.split(',') : []).catch(
          () => undefined,
        );
        if (!live) return;
        if (progress !== undefined) {
          const before = last.current?.brandId === brandId ? last.current.progress : null;
          last.current = { brandId: brandId!, progress };
          setState(last.current);
          const done = rowsJustDone(before, progress);
          if (done.length > 0) setLit(new Set(done));
          if (before && !progress) ended.current?.();
        }
      }
      if (live) next();
    }
    void tick();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [brandId, enabled, rows]);

  useEffect(() => {
    if (lit.size === 0) return undefined;
    const timer = setTimeout(() => setLit(NO_ROWS), JUST_IN_MS);
    return () => clearTimeout(timer);
  }, [lit]);

  return { progress: enabled && state?.brandId === brandId ? state.progress : null, lit };
}
