'use client';

import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { useTranslations } from 'next-intl';

/** The steps done or skipped, folded into one line at a list's end; Show lists them. */
export function DoneSteps({
  count,
  shown,
  onShow,
  after,
  children,
}: {
  count: number;
  shown: boolean;
  onShow: (shown: boolean) => void;
  /** More on the same line. */
  after?: ReactNode;
  children: ReactNode;
}) {
  const t = useTranslations('actionCenter.views.doneSteps');
  if (count === 0) {
    return after ? <p className="text-[13px] text-muted-foreground">{after}</p> : null;
  }
  return (
    <div className="space-y-2" data-done-steps={count}>
      <p className="flex flex-wrap items-center gap-x-1.5 text-[13px] text-muted-foreground">
        <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
        <span>{t('count', { count })}</span>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          aria-expanded={shown}
          onClick={() => onShow(!shown)}
          data-show-done
          className="underline underline-offset-2 hover:text-foreground"
        >
          {shown ? t('hide') : t('show')}
        </button>
        {after && (
          <>
            <span aria-hidden="true">·</span>
            {after}
          </>
        )}
      </p>
      {shown && <ul className="space-y-1.5">{children}</ul>}
    </div>
  );
}
