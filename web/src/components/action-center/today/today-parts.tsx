'use client';

import type { ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Check } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/utils';
import { dayIn } from '@/lib/time-zone';
import { RANK_MIN_PROMPTS, type TodayStanding } from '@/lib/action-center/focus';
import type { FirstRun } from '@/hooks/use-first-run';
import { useBrandFreshness, useStaleDay } from '@/components/providers/brand-freshness-provider';
import { Skeleton } from '@/components/ui/skeleton';
import { KPI_TREND_TINTS } from '@/app/[locale]/(dashboard)/dashboard/(brand-visibility)/insights/_kpi-cards';
import type { TodayLoad } from './use-today';

/**
 * Today's parts that read nothing of their own: the frame each part sits
 * in, the loop strip and Where you stand. The page reads, and hands each
 * its answer.
 */

/** A part of Today, named for screen readers by its title. */
export function TodaySection({
  part,
  title,
  link,
  aside,
  sub,
  dashed = false,
  children,
}: {
  part: string;
  title: ReactNode;
  link?: { href: string; label: string; onClick?: () => void };
  aside?: ReactNode;
  sub?: ReactNode;
  dashed?: boolean;
  children?: ReactNode;
}) {
  const titleId = `today-${part}-title`;
  return (
    <section
      aria-labelledby={titleId}
      data-today-part={part}
      className={cn('space-y-3 rounded-xl border p-5', dashed ? 'border-dashed' : 'bg-card')}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div className="min-w-0 space-y-1">
          <h2 id={titleId} className="text-base font-semibold">
            {title}
          </h2>
          {sub && <p className="text-sm text-muted-foreground">{sub}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {aside}
          {link && (
            <Link
              href={link.href}
              onClick={link.onClick}
              className="text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
              {link.label}
            </Link>
          )}
        </div>
      </div>
      {children}
    </section>
  );
}

/** Where a row's work is: its status box's three states. */
export type RowStatus = 'todo' | 'in_progress' | 'done';

/**
 * A row's status box (Plan v3, item 8): empty for to do, blue for in
 * progress, green with a tick for done. Named for screen readers; it
 * shows the status, it doesn't change it.
 */
export function StatusBox({ status }: { status: RowStatus }) {
  const t = useTranslations('actionCenter.today.rowStatus');
  return (
    <span
      role="img"
      aria-label={t(status)}
      title={t(status)}
      data-row-status={status}
      className={cn(
        'flex size-[18px] shrink-0 items-center justify-center rounded-[6px] border-[1.5px]',
        status === 'todo' && 'border-muted-foreground/50',
        status === 'in_progress' &&
          'border-blue-500 bg-blue-500/15 dark:border-blue-400 dark:bg-blue-400/15',
        status === 'done' &&
          'border-green-600 bg-green-600 text-white dark:border-green-500 dark:bg-green-500',
      )}
    >
      {status === 'done' && <Check aria-hidden="true" className="size-3" strokeWidth={3} />}
    </span>
  );
}

/** A part loading: a few grey lines in its frame. */
export function TodaySkeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="space-y-2" aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

/** A score as Today shows it: one decimal. */
export function useScore() {
  const format = useFormatter();
  return {
    score: (value: number) =>
      format.number(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
    change: (value: number) =>
      format.number(value, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
        signDisplay: 'exceptZero',
      }),
  };
}

/** Green up, orange down, muted for none. */
export function changeTone(change: number): string {
  if (change > 0) return 'text-emerald-600 dark:text-emerald-400';
  if (change < 0) return 'text-orange-700 dark:text-orange-300';
  return 'text-muted-foreground';
}

export type LoopStep = 'prompts' | 'answers' | 'actions' | 'done' | 'results';

/**
 * Each step's top stripe, in the KPI cards' colours (owner's mockup, 22 Dec
 * 2026): AI answers green, Actions amber, Results orange; Prompts and Done
 * the quiet blue-grey.
 */
const STEP_TONES: Record<LoopStep, keyof typeof KPI_TREND_TINTS> = {
  prompts: 'none',
  answers: 'good',
  actions: 'neutral',
  done: 'none',
  results: 'bad',
};

/** A loop strip cell: its step's name, and what it says now (null: nothing to say). */
export interface LoopCell {
  value: ReactNode | null;
  note?: ReactNode;
  /** A first run's progress, as a bar under the value. */
  progress?: { current: number; total: number } | null;
}

/**
 * The loop strip (Prompts → AI answers → Actions → Done → Results): where
 * the brand's daily loop stands, the step to act on outlined.
 */
export function LoopStrip({
  cells,
  current,
  here = false,
}: {
  cells: Record<LoopStep, LoopCell>;
  current: LoopStep | null;
  /** Name the current step as "you are here" (a brand's first day). */
  here?: boolean;
}) {
  const t = useTranslations('actionCenter.today.loop');
  const steps: LoopStep[] = ['prompts', 'answers', 'actions', 'done', 'results'];
  return (
    <ol aria-label={t('label')} className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
      {steps.map((step, index) => {
        const cell = cells[step];
        const isCurrent = step === current;
        return (
          <li
            key={step}
            data-loop-step={step}
            aria-current={isCurrent ? 'step' : undefined}
            data-tone={STEP_TONES[step]}
            className={cn(
              'relative flex flex-col gap-1 overflow-hidden rounded-xl bg-card px-3.5 py-3',
              KPI_TREND_TINTS[STEP_TONES[step]].card,
              isCurrent ? 'border-2 border-foreground px-[13px] py-[11px]' : 'border',
            )}
          >
            <span className={cn('text-xs', isCurrent ? 'font-semibold' : 'text-muted-foreground')}>
              {t('step', { number: index + 1, name: t(`steps.${step}`) })}
              {isCurrent && here && ` · ${t('here')}`}
            </span>
            <span className="text-sm font-semibold">{cell.value ?? t('none')}</span>
            {cell.progress && cell.progress.total > 0 && (
              <span className="block h-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <span
                  className="block h-1 bg-foreground"
                  style={{
                    width: `${Math.min(100, Math.round((cell.progress.current / cell.progress.total) * 100))}%`,
                  }}
                />
              </span>
            )}
            {cell.note && <span className="text-xs text-muted-foreground">{cell.note}</span>}
          </li>
        );
      })}
    </ol>
  );
}

/** What the AI answers cell says: a first run's progress, else when the last run came in. */
export function useAnswersCell(
  lastRunAt: string | null | undefined,
  zone: string,
  firstRun: FirstRun | null,
): LoopCell {
  const t = useTranslations('actionCenter.today.loop');
  const format = useFormatter();
  if (firstRun?.progress) {
    return {
      value: t('answersIn', firstRun.progress),
      progress: firstRun.progress,
    };
  }
  if (firstRun) return { value: t('starting') };
  if (lastRunAt === undefined) return { value: null };
  if (lastRunAt === null) return { value: t('notYet') };
  const now = new Date();
  return {
    value:
      dayIn(lastRunAt, zone) === dayIn(now.getTime(), zone)
        ? t('updatedToday')
        : t('updatedAgo', { ago: format.relativeTime(new Date(lastRunAt), now) }),
  };
}

/**
 * The Results cell: the score and its change since the run before; no
 * change for a brand whose figures are old (lib/brand-freshness).
 */
export function ResultsValue({ standing }: { standing: TodayStanding }) {
  const t = useTranslations('actionCenter.today.loop');
  const tStand = useTranslations('actionCenter.today.stand');
  const { score, change } = useScore();
  const { stale } = useBrandFreshness();
  return (
    <>
      {score(standing.score)}
      <span className="text-xs font-normal text-muted-foreground">{tStand('outOf')}</span>{' '}
      {standing.change !== null && !stale && (
        <span className={cn('text-[13px] font-semibold', changeTone(standing.change))}>
          {standing.change === 0 ? t('noChange') : change(standing.change)}
        </span>
      )}
    </>
  );
}

/**
 * Where you stand: the score, its change since yesterday, the brand's rank
 * among the brands its answers name, and the gap to the next one. Without
 * a score yet it says so, keeping its place in the summary row; away when
 * the read failed. For a brand whose figures are old (lib/brand-freshness),
 * the day of its last run, in the change's place
 * ("tracking paused · last run Oct 8"), as in the owner's mockup of 11 Dec 2026.
 */
export function StandSection({ load }: { load: TodayLoad<TodayStanding | null> }) {
  const t = useTranslations('actionCenter.today.stand');
  const { score, change } = useScore();
  const format = useFormatter();
  const { stale, paused } = useBrandFreshness();
  const staleDay = useStaleDay();
  if (load.status === 'failed') return null;
  return (
    <TodaySection part="stand" title={t('title')}>
      {load.status === 'loading' ? (
        <StandSkeleton />
      ) : !load.data ? (
        <p className="text-sm text-muted-foreground">{t('none')}</p>
      ) : (
        load.data && (
          <div className="space-y-2">
            {/* The Visibility score, out of 100 (D2), from the latest run (D7). */}
            <p className="text-xs text-muted-foreground">{t('scoreLabel')}</p>
            <p className="text-3xl font-bold tracking-tight">
              {score(load.data.score)}
              <span className="text-base font-semibold text-muted-foreground">
                {t('outOf')}
              </span>{' '}
              {stale
                ? staleDay && (
                    <span data-stand="stale" className="text-sm font-medium text-muted-foreground">
                      {t(paused ? 'pausedLastRun' : 'noRunSince', { date: staleDay })}
                    </span>
                  )
                : load.data.change !== null && (
                    <span className={cn('text-sm font-semibold', changeTone(load.data.change))}>
                      {load.data.change === 0
                        ? t('noChange')
                        : t('change', { change: change(load.data.change) })}
                    </span>
                  )}
            </p>
            <p className="text-sm text-muted-foreground">
              {load.data.neighbour === null
                ? t('alone')
                : t(load.data.neighbour.ahead ? 'ahead' : 'behind', {
                    rank: load.data.rank,
                    count: load.data.of,
                    gap: format.number(load.data.neighbour.gap, { maximumFractionDigits: 1 }),
                    name: load.data.neighbour.name,
                    set: load.data.set,
                    min: RANK_MIN_PROMPTS,
                  })}
            </p>
            {load.data.runAt && !(stale && staleDay) && (
              <p className="text-xs text-muted-foreground">
                {t('run', {
                  date: format.dateTime(new Date(load.data.runAt), {
                    month: 'short',
                    day: 'numeric',
                  }),
                })}
              </p>
            )}
          </div>
        )
      )}
    </TodaySection>
  );
}

/** Where you stand reading: the score's line and the rank's, at their heights. */
export function StandSkeleton() {
  return (
    <div aria-hidden="true" data-skeleton="stand" className="space-y-2">
      <Skeleton className="h-9 w-32" />
      <Skeleton className="h-5 w-3/4" />
    </div>
  );
}
