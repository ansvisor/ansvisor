'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';

export type SetupStepName = 'brand' | 'topics' | 'prompts' | 'competitors' | 'feed' | 'plan';

/**
 * Where setup is, in one small block at the start of the card's header: the
 * step's name, "Step 1 of 2 · next: Competitors", and a thin line with one
 * part per step, filled up to the current one (owner's option A, 29 Dec 2026).
 * The boxed segments before it looked like two huge tabs once setup had only
 * two steps. The parts keep every step's name for screen readers.
 */
export function SetupSteps({ current, steps }: { current: number; steps: SetupStepName[] }) {
  const t = useTranslations('onboarding.steps');
  const name = steps[current - 1];
  const next = steps[current];
  return (
    <div className="min-w-0 flex-1">
      <p
        data-slot="setup-step-line"
        aria-hidden
        className="flex flex-wrap items-baseline gap-x-2 text-sm"
      >
        <span className="font-semibold">{name && t(name)}</span>
        <span className="text-xs text-muted-foreground">
          <span className="whitespace-nowrap">{t('label', { current, total: steps.length })}</span>
          {/* On a phone the plan beside it needs the room. */}
          <span className="max-sm:hidden">
            {' · '}
            {next ? t('next', { step: t(next) }) : t('last')}
          </span>
        </span>
      </p>
      <ol
        data-slot="setup-steps"
        aria-label={t('label', { current, total: steps.length })}
        className="mt-2 flex max-w-60 gap-1.5"
      >
        {steps.map((step, i) => (
          <li
            key={step}
            aria-current={i + 1 === current ? 'step' : undefined}
            data-done={i + 1 < current || undefined}
            className={cn(
              'h-1 flex-1 rounded-full',
              i < current ? 'bg-amber-500 dark:bg-amber-400' : 'bg-foreground/10',
            )}
          >
            <span className="sr-only">{t(step)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
