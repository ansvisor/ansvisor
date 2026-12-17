'use client';

import { useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';
import type { FirstRun } from '@/hooks/use-first-run';
import type { PlatformFill } from '@/lib/first-run-fill';
import { cn } from '@/lib/utils';

/**
 * A run bringing answers in, as much of it as is known: queued, or how many
 * answers are in of those expected and about how long is left. `first`: the
 * brand's first answers (the default), else more of them (Track now, Run
 * All, the daily run).
 */
export type ArrivingRun = Pick<FirstRun, 'queued' | 'progress' | 'left'> & { first?: boolean };

/**
 * In place of an empty page, a 0 or a step's way to it while the brand's
 * first tracking run goes on: "Your first answers are arriving (18 of 40) ·
 * ~6 min. This fills in when tracking finishes." So a page with nothing in
 * it yet doesn't read as a product that doesn't work. The run comes from
 * useFirstRun, the same reading as the Action Center's line, or from
 * Visibility's run (`first` false: "New answers are arriving (3 of 40)").
 * `live`: the page shows the answers as they land (Tracked Prompts), so it
 * says so in place of "This fills in when tracking finishes."
 * `platforms`: each platform's answers in so far (platformFill), shown under
 * a progress bar; both keep their room from the start, so the page below
 * doesn't move as they fill.
 */
export function FirstRunEmptyState({
  run,
  className,
  live = false,
  platforms,
}: {
  run: ArrivingRun;
  className?: string;
  live?: boolean;
  platforms?: PlatformFill[];
}) {
  const t = useTranslations('firstRun');
  const { progress, left, first = true } = run;
  const count =
    progress && progress.total > 0
      ? ` ${t('count', { current: progress.current, total: progress.total })}`
      : '';
  const share = progress && progress.total > 0 ? Math.min(1, progress.current / progress.total) : 0;
  const time = left ? ` · ${'hours' in left ? t('hoursLeft', left) : t('minutesLeft', left)}` : '';

  return (
    <div
      role="status"
      className={cn(
        'flex items-start gap-2.5 rounded-lg border border-primary/20 bg-primary/5 px-4 py-3 text-sm',
        className,
      )}
    >
      <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-primary" aria-hidden />
      <div className="min-w-0 flex-1">
        <p>
          <span className="font-medium tabular-nums">
            {run.queued
              ? t(first ? 'queued' : 'moreQueued')
              : `${t(first ? 'arriving' : 'moreArriving')}${count}${time}`}
            .
          </span>{' '}
          <span className="text-muted-foreground">
            {t(first ? (live ? 'fillsLive' : 'fillsIn') : 'updates')}
          </span>
        </p>
        {platforms && (
          <>
            <div
              className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-muted"
              aria-hidden
              data-testid="first-run-progress"
            >
              <div
                className="h-full rounded-full bg-gold transition-[width] duration-500"
                style={{ width: `${Math.round(share * 100)}%` }}
              />
            </div>
            <ul className="mt-2 flex min-h-6 flex-wrap gap-1.5 text-xs">
              {platforms.map((p) => (
                <li
                  key={p.id}
                  className="inline-flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-0.5"
                >
                  <span
                    className={cn(
                      'h-1.5 w-1.5 rounded-full',
                      p.done >= p.total ? 'bg-emerald-500' : 'animate-pulse bg-gold',
                    )}
                    aria-hidden
                  />
                  {t('platformCount', { platform: p.label, done: p.done, total: p.total })}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
