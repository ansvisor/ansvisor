'use client';

import { useTranslations } from 'next-intl';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export type SetupStepName = 'brand' | 'market' | 'topics' | 'prompts' | 'competitors' | 'plan';

/**
 * Setup's steps, named, across the top of the card: done ones ticked, the
 * current one in gold and bold, the rest grey. People see where they are
 * and what is left. Below sm, only the current step keeps its name.
 */
export function SetupSteps({ current, steps }: { current: number; steps: SetupStepName[] }) {
  const t = useTranslations('onboarding.steps');
  return (
    <ol
      data-slot="setup-steps"
      aria-label={t('label', { current, total: steps.length })}
      className="grid w-full gap-2"
      style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
    >
      {steps.map((name, i) => {
        const n = i + 1;
        const done = n < current;
        const on = n === current;
        return (
          <li key={name} aria-current={on ? 'step' : undefined} className="min-w-0 space-y-1.5">
            <div
              className={cn(
                'h-1 rounded-full',
                done ? 'bg-foreground' : on ? 'bg-amber-500' : 'bg-muted',
              )}
            />
            <div
              className={cn(
                'flex min-w-0 items-center gap-1.5 text-xs',
                on
                  ? 'font-semibold text-foreground'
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
                    ? 'bg-foreground text-background'
                    : on
                      ? 'bg-amber-500 text-white dark:text-black'
                      : 'bg-muted text-muted-foreground',
                )}
              >
                {done ? <Check className="size-2.5" strokeWidth={3} /> : n}
              </span>
              <span className={cn('truncate', !on && 'hidden sm:inline')}>{t(name)}</span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
