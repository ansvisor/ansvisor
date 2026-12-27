'use client';

import { useEffect, useState } from 'react';
import type { FirstAnswers } from '@/lib/onboarding/first-prompts';
import { getFirstAnswers } from '@/lib/visibility-reads';

/** How often a new brand's first answers are counted again while they come in. */
export const FIRST_ANSWERS_POLL_MS = 15_000;

/**
 * How far AI is with the brand's first prompts, read again until their
 * results are in. Null before the first read; with `enabled` false nothing is
 * read. A hidden tab doesn't read, and a failed read keeps what the last said.
 */
export function useFirstAnswers(brandId: string | null, enabled: boolean): FirstAnswers | null {
  const [read, setRead] = useState<{ brandId: string; answers: FirstAnswers } | null>(null);
  const answers = read && read.brandId === brandId ? read.answers : null;
  const ready = answers?.ready ?? false;
  useEffect(() => {
    if (!brandId || !enabled || ready) return;
    let cancelled = false;
    const look = () => {
      if (document.hidden) return;
      void getFirstAnswers(brandId)
        .then((next) => {
          if (!cancelled) setRead({ brandId, answers: next });
        })
        .catch(() => undefined);
    };
    look();
    const timer = setInterval(look, FIRST_ANSWERS_POLL_MS);
    document.addEventListener('visibilitychange', look);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [brandId, enabled, ready]);
  return answers;
}
