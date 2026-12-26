'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowRight } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { track } from '@/lib/analytics';
import { buttonVariants } from '@/components/ui/button';
import { GoalCard, goalMainButton } from '@/components/ui/goal-card';
import { Skeleton } from '@/components/ui/skeleton';
import { actionHref } from '@/lib/action-center/queue';
import { shownTime, totalMinutes, type TodayBoardCard } from '@/lib/action-center/today-board';
import { cn } from '@/lib/utils';

/**
 * The dark "Today's focus" strip over Today's work (Plan v3, item 8): how
 * many tasks today holds and about how long those left take (the first
 * steps' estimates added up, left out when none has one), why to start with
 * the first, how many are done, and "Start the first task", which opens it.
 * While the focus reads, a strip of the same height waits in its place.
 */
export function TodayFocusStrip({
  open,
  done,
  reason,
  view,
}: {
  /** Today's open tasks, first first; null while they read. */
  open: readonly TodayBoardCard[] | null;
  /** How many of today's tasks are done. */
  done: number;
  /** Why the first task matters, as its card says; null when it says nothing. */
  reason: string | null;
  /** The view it sits on, for the click's event. */
  view: 'list' | 'board';
}) {
  const t = useTranslations('actionCenter.today.strip');
  const titleId = useId();
  if (open === null) {
    return (
      <GoalCard aria-hidden="true" data-today-strip="loading" className="space-y-1">
        <Skeleton className="h-7 w-1/3" />
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="mt-2 h-2 w-full max-w-md" />
        <Skeleton className="h-4 w-20" />
      </GoalCard>
    );
  }
  const total = open.length + done;
  const minutes = totalMinutes(open);
  const time = minutes === null ? null : shownTime(minutes);
  const first = open[0] ?? null;
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;

  return (
    <GoalCard
      aria-labelledby={titleId}
      data-today-strip={view}
      className="grid items-center gap-4 sm:grid-cols-[minmax(0,1fr)_auto]"
    >
      <div className="min-w-0 space-y-1">
        <p id={titleId} className="text-lg font-semibold">
          {t('title', { count: total })}
          {time && <> · {t(`time.${time.unit}`, { count: time.count })}</>}
        </p>
        <p className="truncate text-sm text-muted-foreground" title={reason ?? undefined}>
          {total === 0
            ? t('empty')
            : first
              ? reason
                ? t('reason', { reason })
                : t('noReason')
              : t('allDone')}
        </p>
        {total > 0 && (
          <>
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={done}
              aria-label={t('progress', { done, total })}
              className="mt-2 h-2 w-full max-w-md overflow-hidden rounded-full bg-muted"
            >
              <div className="h-full rounded-full bg-green-500" style={{ width: `${percent}%` }} />
            </div>
            <p className="text-xs text-muted-foreground tabular-nums">
              {t('progress', { done, total })}
            </p>
          </>
        )}
      </div>
      {first && (
        <Link
          href={actionHref(first.action.id)}
          data-action="today.strip.start"
          onClick={() => track('today_strip_started', { view, action_kind: first.action.kind })}
          className={cn(
            buttonVariants(),
            goalMainButton,
            'h-10 shrink-0 gap-1.5 rounded-full px-4',
          )}
        >
          {t('start')}
          <ArrowRight aria-hidden="true" className="h-4 w-4 rtl:rotate-180" />
        </Link>
      )}
    </GoalCard>
  );
}
