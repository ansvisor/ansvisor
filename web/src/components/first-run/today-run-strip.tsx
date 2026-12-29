'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';
import { fillProgress } from '@/lib/first-run-fill';
import type { RunProgress } from '@/lib/run-progress';
import { cn } from '@/lib/utils';
import { SegmentedProgress } from './segmented-progress';

/**
 * While the day's run goes on: "Today's answers are arriving · 2,980 of
 * 3,750", with a bar per platform. The scores move when the run ends.
 */
export function TodayRunStrip({
  progress,
  className,
}: {
  progress: RunProgress;
  className?: string;
}) {
  const t = useTranslations('firstRun');
  const format = useFormatter();
  const answers = fillProgress(progress.platforms) ?? { current: 0, total: 0 };
  return (
    <div
      role="status"
      data-slot="today-run"
      className={cn(
        'flex items-start gap-2.5 rounded-lg border border-primary/20 bg-primary/5 px-4 py-3 text-sm',
        className,
      )}
    >
      <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-primary" aria-hidden />
      <div className="min-w-0 flex-1">
        <p>
          <span className="font-medium tabular-nums">
            {t('todayArriving', {
              current: format.number(answers.current),
              total: format.number(answers.total),
            })}
          </span>{' '}
          <span className="text-muted-foreground">{t('todayNote')}</span>
        </p>
        <SegmentedProgress platforms={progress.platforms} className="mt-2.5" />
      </div>
    </div>
  );
}
