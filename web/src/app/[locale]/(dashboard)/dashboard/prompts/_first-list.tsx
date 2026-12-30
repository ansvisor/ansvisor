'use client';

import { useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';

/**
 * A brand's first list of suggestions (owner, 2026-12-27): what is being
 * written while it is, over grey rows shaped like the list, and, right after
 * setup, one window saying what the list is and what picking from it does.
 */

/** Widths of the grey rows, so they read as questions of different lengths. */
const ROWS = ['w-2/3', 'w-3/5', 'w-1/2', 'w-3/5', 'w-2/5'];

export function FirstListWriting() {
  const t = useTranslations('prompts.suggestions');
  return (
    <div data-slot="first-list-writing" role="status">
      <div className="flex flex-col items-center px-4 py-8 text-center">
        <Loader2 className="mb-3 size-6 animate-spin text-amber-600 dark:text-amber-500" />
        <p className="text-base font-semibold">{t('firstListTitle')}</p>
        <p className="mt-1 max-w-md text-sm text-balance text-muted-foreground">
          {t('firstListBody')}
        </p>
      </div>
      <div aria-hidden className="space-y-2">
        {ROWS.map((width, i) => (
          <div key={i} className="flex items-center gap-3 rounded-lg border p-3">
            <span className="size-6 shrink-0 rounded-md bg-muted" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className={`h-2.5 animate-pulse rounded-full bg-muted ${width}`} />
              <div className="h-2.5 w-1/4 animate-pulse rounded-full bg-muted" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
