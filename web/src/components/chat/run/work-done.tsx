'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Check } from 'lucide-react';

/**
 * What a run did, in one card under its answer (owner, 27 Dec 2026): the
 * actions it sent, the pages it wrote and the work it scheduled, a row each
 * with its own buttons. The rows are the cards they were, without a frame of
 * their own. Nothing without one.
 */
export function WorkDone({ count, children }: { count: number; children: ReactNode }) {
  const t = useTranslations('chatRun.workDone');
  if (count === 0) return null;
  return (
    <section
      data-slot="work-done"
      aria-label={t('title')}
      className="overflow-hidden rounded-[14px] border bg-card shadow-[0_1px_2px_rgba(10,10,10,.04)]"
    >
      <h3 className="flex items-center gap-2 border-b px-4 py-2.5 text-sm font-semibold">
        <Check className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden />
        {t('title')}
        <span className="text-[13px] font-normal text-muted-foreground">
          {t('count', { count })}
        </span>
      </h3>
      <div className="divide-y [&>article]:rounded-none [&>article]:border-x-0 [&>article]:border-b-0 [&>article]:bg-transparent [&>article]:px-4 [&>article]:py-3 [&>article:first-child]:border-t-0">
        {children}
      </div>
    </section>
  );
}
