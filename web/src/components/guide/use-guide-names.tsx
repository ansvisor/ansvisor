'use client';

import { useMemo, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { GUIDE_NAMES } from '@/lib/guide-topics';

/** A button's name in a topic's words. */
export const strong = (chunks: ReactNode) => <strong className="font-semibold">{chunks}</strong>;

/** The names of the screen's own buttons, for the topics' words and to find them by. */
export function useGuideNames(): Record<string, string> {
  const t = useTranslations();
  return useMemo(
    () => Object.fromEntries(Object.entries(GUIDE_NAMES).map(([name, key]) => [name, t(key)])),
    [t],
  );
}
