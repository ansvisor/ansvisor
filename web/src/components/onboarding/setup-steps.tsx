'use client';

import { useTranslations } from 'next-intl';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export type SetupStepName = 'brand' | 'market' | 'topics' | 'prompts' | 'competitors' | 'plan';

/**
 * Setup's steps, named, across the top of the card as one white box split
 * into equal segments (owner's option B, 23 Dec 2026): the current one filled
 * light amber, done ones ticked green, the rest grey. People see where they
 * are and what is left. Labels truncate rather than wrap, so long names in
 * any locale fit at 1024px; below sm, only the current step keeps its name.
 */
export function SetupSteps({ current, steps }: { current: number; steps: SetupStepName[] }) {
  const t = useTranslations('onboarding.steps');
  return (
    <ol
      data-slot="setup-steps"
      aria-label={t('label', { current, total: steps.length })}
      className="grid w-full gap-1 rounded-xl border bg-card p-1"
      style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
    >
      {steps.map((name, i) => {
        const n = i + 1;
        const done = n < current;
        const on = n === current;
        return (
          <li
            key={name}
            aria-current={on ? 'step' : undefined}
            className={cn(
              'flex min-w-0 items-center justify-center gap-1.5 rounded-[9px] px-2 py-1.5 text-xs whitespace-nowrap',
              on
                ? 'bg-amber-50 font-medium text-amber-900 dark:bg-amber-950/30 dark:text-amber-200'
                : done
                  ? 'text-foreground'
                  : 'text-muted-foreground',
            )}
          >
            <span
              aria-hidden
              className={cn(
                'flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold',
                done
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                  : on
                    ? 'bg-amber-500 text-white dark:bg-amber-400 dark:text-black'
                    : 'bg-muted text-muted-foreground',
              )}
            >
              {done ? <Check className="size-2.5" strokeWidth={3} /> : n}
            </span>
            <span className={cn('min-w-0 truncate', !on && 'hidden sm:inline')}>{t(name)}</span>
          </li>
        );
      })}
    </ol>
  );
}
