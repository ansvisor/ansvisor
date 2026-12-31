'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { jobsOf, type JobEffect } from '@/lib/simulation/jobs';
import { shortUrl, type ResultRow } from '@/lib/simulation/results';
import { jobPrompts, jobText } from '@/lib/simulation/words';
import { cn } from '@/lib/utils';
import { ResultCard } from './_result-parts';

const TONES: Record<JobEffect, string> = {
  high: 'bg-green-100 text-green-900 dark:bg-green-950/60 dark:text-green-200',
  medium: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200',
  low: 'bg-muted text-muted-foreground',
};

/** Up to three pages to look at first; nothing where no page has much to win. */
export function JobsCard({ rows, onOpen }: { rows: ResultRow[]; onOpen: (id: string) => void }) {
  const t = useTranslations('simulation');
  const jobs = jobsOf(rows);
  if (!jobs.length) return null;
  return (
    <ResultCard image="simulation-jobs" title={t('jobs.title')} hint={t('jobs.help')}>
      <ol className="divide-y">
        {jobs.map((job, i) => (
          <li
            key={job.open}
            className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0"
          >
            <div className="flex min-w-0 flex-[1_1_16rem] gap-3">
              <span
                aria-hidden
                className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-[13px] font-medium"
              >
                {i + 1}
              </span>
              <div className="min-w-0 space-y-0.5">
                <p className="font-medium break-words">{jobText(t, job)}</p>
                {job.url && (
                  <p className="break-all">
                    <bdi dir="ltr">{shortUrl(job.url)}</bdi>
                  </p>
                )}
                <p className="break-words text-muted-foreground">
                  <bdi>{jobPrompts(t, job)}</bdi>
                </p>
                <p className="break-words text-muted-foreground">
                  {(job.state === 'gone' || job.state === 'unread') &&
                    `${t(`results.page.${job.state}`)} `}
                  {job.state !== 'gone' && t(job.url ? 'jobs.check' : 'jobs.noPage')}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 ps-9 sm:ps-0">
              <span className={cn('rounded-full px-2.5 py-0.5 text-[13px]', TONES[job.effect])}>
                {t(`jobs.effect.${job.effect}`)}
              </span>
              <Button
                variant="outline"
                size="sm"
                data-card-image="skip"
                aria-label={t('results.openOne', { name: job.prompts[0] })}
                onClick={() => onOpen(job.open)}
              >
                {t('results.open')}
              </Button>
            </div>
          </li>
        ))}
      </ol>
    </ResultCard>
  );
}
