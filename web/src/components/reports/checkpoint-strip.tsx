'use client';

import { useLocale, useTranslations } from 'next-intl';
import { intlLocaleOf } from '@/lib/format';
import { CHECKPOINT_DAYS, type CheckpointMark } from '@/lib/impact/report';
import { cn } from '@/lib/utils';
import { OUTCOME_PILL, signedIn } from './impact-parts';

/**
 * A shipped change's 7d · 14d · 30d · 90d strip, wherever the impact ledger
 * shows it: Reports › "What Ansvisor did for you" and an action's Proof card.
 */

/** "Dec 8", in the interface language (`locale` is an Intl locale: intlLocaleOf). */
const dayOf = (iso: string, locale: string) =>
  new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString(locale, {
    month: 'short',
    day: 'numeric',
  });

export const ARROW = { up: '▲', flat: '–', down: '▼' } as const;

/** One checkpoint's box, as wide as "Nov 30" (the mockup's 38px). */
const CHECKPOINT =
  'flex h-7 items-center justify-center rounded-md text-[10.5px] whitespace-nowrap tabular-nums';

/** The 7d · 14d · 30d · 90d strip: each checkpoint's effect, its due day, or none. */
export function CheckpointStrip({ marks }: { marks: readonly CheckpointMark[] }) {
  const t = useTranslations('reports.impact');
  const locale = intlLocaleOf(useLocale());
  return (
    <span
      role="group"
      aria-label={t('columns.checkpoints')}
      className="grid grid-cols-[repeat(4,38px)] gap-1"
    >
      {marks.map((mark) => {
        const day = CHECKPOINT_DAYS[mark.checkpoint];
        if (mark.state === 'due') {
          const label = t('checkpoint.due', { day, date: dayOf(mark.dueOn, locale) });
          return (
            <span
              key={mark.checkpoint}
              data-checkpoint={mark.checkpoint}
              data-state="due"
              title={label}
              role="img"
              aria-label={label}
              className={cn(CHECKPOINT, 'border border-dashed text-muted-foreground')}
            >
              {dayOf(mark.dueOn, locale)}
            </span>
          );
        }
        if (mark.state === 'none') {
          const label = t('checkpoint.none', { day });
          return (
            <span
              key={mark.checkpoint}
              data-checkpoint={mark.checkpoint}
              data-state="none"
              title={label}
              role="img"
              aria-label={label}
              className={cn(CHECKPOINT, 'text-muted-foreground')}
            >
              –
            </span>
          );
        }
        const label = mark.lasting
          ? t('checkpoint.measuredLasting', {
              day,
              outcome: t(`outcome.${mark.outcome}`),
              lasting: t(`lasting.${mark.lasting}`),
            })
          : t('checkpoint.measured', { day, outcome: t(`outcome.${mark.outcome}`) });
        return (
          <span
            key={mark.checkpoint}
            data-checkpoint={mark.checkpoint}
            data-state="measured"
            title={label}
            role="img"
            aria-label={label}
            className={cn(CHECKPOINT, 'border', OUTCOME_PILL[mark.outcome])}
          >
            {mark.checkpoint === 'd7' && mark.direction
              ? ARROW[mark.direction]
              : mark.effect !== null
                ? signedIn(mark.effect, locale)
                : '–'}
          </span>
        );
      })}
    </span>
  );
}
