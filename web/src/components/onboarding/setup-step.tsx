'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowLeft, Check } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * The main button of a setup step: larger than the app's, with a gold ring
 * while it can be pressed, so the way on is the first thing seen.
 */
export const SETUP_ACTION_CLASS =
  'h-10 px-4 text-[15px] font-semibold ring-3 ring-ring/50 disabled:ring-0';

/** A field people fill in on a setup step: white on the card, with a clear edge. */
export const SETUP_FIELD_CLASS = 'h-10 border-foreground/20 bg-card dark:bg-card';

/**
 * One of setup's steps 1-5 inside the onboarding card. Its content scrolls
 * inside the card and the bar under it stays in place: Back on the left, what
 * the step adds up to in the middle, the step's main button on the right.
 * Before, the card grew with its step and the button fell below the screen,
 * so people didn't find their way on (PostHog replays, owner 14 Dec 2026).
 * Below md the page itself scrolls, and the bar sticks to the screen's bottom.
 */
export function SetupStep({
  children,
  onBack,
  summary,
  action,
}: {
  children: ReactNode;
  /** Back to the previous step; none on the first. */
  onBack?: () => void;
  /** The middle of the bar: the step's count, or why its button waits. */
  summary?: ReactNode;
  /** The step's main button. */
  action: ReactNode;
}) {
  const t = useTranslations('onboarding.setup');
  return (
    <div data-slot="setup-step" className="flex flex-1 flex-col md:min-h-0">
      <div
        data-slot="setup-body"
        className="flex-1 px-6 py-6 md:min-h-0 md:overflow-y-auto md:px-10"
      >
        {children}
      </div>
      <div
        data-slot="setup-footer"
        className="sticky bottom-0 z-10 flex items-center gap-3 border-t bg-background px-6 py-3 md:static md:rounded-b-2xl md:bg-card/50 md:px-10"
      >
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="flex shrink-0 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t('back')}
          </button>
        )}
        <div
          data-slot="setup-summary"
          className="flex min-w-0 flex-1 items-center justify-end gap-1.5 text-sm text-muted-foreground max-sm:hidden"
        >
          {summary}
        </div>
        {action}
      </div>
    </div>
  );
}

/**
 * A numbered field on the Brand step. The first one still empty says "Start
 * here", so people see where to type first; a filled one is ticked.
 */
export function SetupField({
  number,
  label,
  htmlFor,
  state,
  children,
}: {
  number: number;
  label: ReactNode;
  htmlFor: string;
  /** current: the first required field still empty. */
  state: 'current' | 'done' | 'todo';
  children: ReactNode;
}) {
  const t = useTranslations('onboarding.setupBar');
  return (
    <div data-slot="setup-field" data-state={state} className="space-y-2">
      <label htmlFor={htmlFor} className="flex items-center gap-2 text-sm font-semibold">
        <span
          aria-hidden
          className={cn(
            'flex size-[22px] shrink-0 items-center justify-center rounded-full text-xs font-bold',
            state === 'done'
              ? 'bg-primary text-primary-foreground'
              : state === 'current'
                ? 'bg-amber-500 text-white'
                : 'bg-foreground/10 text-muted-foreground',
          )}
        >
          {state === 'done' ? <Check className="size-3" strokeWidth={3} /> : number}
        </span>
        {label}
        {state === 'current' && (
          <span className="ms-auto rounded-full bg-amber-100 px-2 py-px text-xs font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
            {t('startHere')}
          </span>
        )}
      </label>
      {children}
    </div>
  );
}
