'use client';

import { useEffect, useState } from 'react';
import { newlyAnswered } from '@/lib/first-run-fill';

/** How long a row whose first answers just landed stays lit. */
export const JUST_IN_MS = 6_000;

const NONE: ReadonlySet<string> = new Set();

/**
 * While answers fill the table in (`live`), the prompts whose first answers
 * landed at the last read, for JUST_IN_MS after the latest of them: so the
 * eye finds the rows that changed. Nothing on the page's first read (or a
 * brand's, from an empty table), nor once it stops filling.
 */
export function useJustIn(answered: ReadonlySet<string>, live: boolean): ReadonlySet<string> {
  const [seen, setSeen] = useState(answered);
  const [lit, setLit] = useState(NONE);
  if (seen !== answered) {
    // Adjusted while rendering, as React suggests for a value that follows a prop.
    setSeen(answered);
    const fresh = live ? newlyAnswered(seen, answered) : [];
    if (fresh.length > 0) setLit(new Set([...lit, ...fresh]));
  }
  useEffect(() => {
    if (lit.size === 0) return undefined;
    const timer = setTimeout(() => setLit(NONE), JUST_IN_MS);
    return () => clearTimeout(timer);
  }, [lit]);
  return lit;
}
