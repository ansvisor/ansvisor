'use client';

import { useTranslations } from 'next-intl';
import { ArrowRight, Check } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { buttonVariants } from '@/components/ui/button';
import { VALUE_CARDS_EARLY_DAYS } from '@/lib/insights-value-cards';
import { cn } from '@/lib/utils';

const ACTION_CENTER_HREF = '/dashboard/action-center';
const RING = 46;
const RING_STROKE = 5;
const RING_RADIUS = (RING - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/**
 * A new brand's progress strip on Visibility › Overview, where the two value
 * cards stand once there is something in them (lib/insights-value-cards.ts):
 * the brand's day out of VALUE_CARDS_EARLY_DAYS in a ring, what the cards
 * will show and when, the steps so far, and the way to the first completed
 * action, which brings the cards up at once.
 */
export function NewBrandStrip({ day, className }: { day: number; className?: string }) {
  const t = useTranslations('insights.newBrand');
  const shown = Math.min(Math.max(day, 1), VALUE_CARDS_EARLY_DAYS);
  const filled = (shown / VALUE_CARDS_EARLY_DAYS) * RING_CIRCUMFERENCE;
  const center = RING / 2;
  const steps: { key: 'answers' | 'task' | 'report'; done: boolean }[] = [
    { key: 'answers', done: true },
    { key: 'task', done: false },
    { key: 'report', done: false },
  ];
  return (
    <div
      data-testid="new-brand-strip"
      className={cn(
        'flex flex-wrap items-center gap-4 rounded-xl border bg-card px-4 py-3 sm:flex-nowrap',
        className,
      )}
    >
      <div className="relative h-[46px] w-[46px] shrink-0">
        <svg
          width={RING}
          height={RING}
          viewBox={`0 0 ${RING} ${RING}`}
          className="-rotate-90"
          aria-hidden
        >
          <circle
            cx={center}
            cy={center}
            r={RING_RADIUS}
            fill="none"
            strokeWidth={RING_STROKE}
            className="stroke-muted"
          />
          <circle
            cx={center}
            cy={center}
            r={RING_RADIUS}
            fill="none"
            strokeWidth={RING_STROKE}
            strokeLinecap="round"
            strokeDasharray={`${filled} ${RING_CIRCUMFERENCE}`}
            className="stroke-amber-500 dark:stroke-amber-400"
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-[11px] font-semibold tabular-nums">
          {t('ring', { day: shown, days: VALUE_CARDS_EARLY_DAYS })}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">
          {t('title', { day: shown, days: VALUE_CARDS_EARLY_DAYS })}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {t('body', { days: VALUE_CARDS_EARLY_DAYS })}
        </p>
        <ul className="mt-2 flex flex-wrap gap-2">
          {steps.map(({ key, done }) => (
            <li
              key={key}
              data-done={done}
              className={cn(
                'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs',
                done
                  ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'bg-muted text-muted-foreground',
              )}
            >
              {done && <Check className="h-3 w-3" aria-hidden />}
              {t(`steps.${key}`, { days: VALUE_CARDS_EARLY_DAYS })}
            </li>
          ))}
        </ul>
      </div>
      <Link
        href={ACTION_CENTER_HREF}
        className={cn(buttonVariants({ size: 'sm' }), 'shrink-0 gap-1 rounded-full')}
      >
        {t('cta')}
        <ArrowRight className="h-3.5 w-3.5" aria-hidden />
      </Link>
    </div>
  );
}
