import { useCallback, useEffect, useState } from 'react';
import { WORKING_ON, listFaqSets, type FaqSet, type FaqSetStatus } from '@/lib/content/faqs-client';

const POLL_MS = 4000;

/**
 * The brand's sets at these steps, read again every few seconds while the
 * server works on one, and never while the tab is hidden.
 */
export function useSets(brandId: string, statuses: readonly FaqSetStatus[]) {
  const key = statuses.join(',');
  const [sets, setSets] = useState<FaqSet[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [turn, setTurn] = useState(0);

  useEffect(() => {
    let live = true;
    void listFaqSets(brandId, key.split(',') as FaqSetStatus[]).then((result) => {
      if (!live) return;
      setFailed(!result.ok);
      if (result.ok) setSets(result.value.sets);
    });
    return () => {
      live = false;
    };
  }, [brandId, key, turn]);

  const working = !!sets?.some((s) => WORKING_ON.includes(s.status));
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => {
      if (!document.hidden) setTurn((n) => n + 1);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [working]);

  const reload = useCallback(() => setTurn((n) => n + 1), []);
  /** A set as the server answered it, in its place. */
  const replace = useCallback(
    (set: FaqSet | null) =>
      set && setSets((all) => all?.map((s) => (s.id === set.id ? set : s)) ?? all),
    [],
  );
  return { sets, failed, reload, replace };
}
