'use client';

import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { GOLD_SELECTED } from '@/components/ui/selected';
import { cn } from '@/lib/utils';

/** How many are picked, with what changes them all at once: always in the same place. */
export function PickedBar({
  text,
  note,
  children,
}: {
  text: string;
  note?: string | null;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg bg-muted px-3 py-2">
      <p className="min-w-0 flex-[1_1_12rem]" aria-live="polite">
        <span className="font-medium">{text}</span>
        {note && <span className="block text-[13px] text-muted-foreground">{note}</span>}
      </p>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

/** The steps of a set-up, each with what it holds so far; any of them opens. */
export function StepNav<Id extends string>({
  steps,
  current,
  onOpen,
}: {
  steps: { id: Id; name: string; note: string; done: boolean; disabled?: boolean }[];
  current: Id;
  onOpen: (id: Id) => void;
}) {
  const t = useTranslations('simulation.steps');
  return (
    <nav aria-label={t('label')}>
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {steps.map(({ id, name, note, done, disabled }) => {
          const on = id === current;
          return (
            <li key={id} className="flex">
              <button
                type="button"
                aria-current={on ? 'step' : undefined}
                disabled={disabled}
                onClick={() => onOpen(id)}
                className={cn(
                  'flex w-full min-w-0 cursor-pointer disabled:cursor-default disabled:opacity-60 items-start gap-2 rounded-xl border bg-card p-3 text-start text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                  on ? cn('border-transparent', GOLD_SELECTED) : !disabled && 'hover:bg-muted',
                )}
              >
                <span aria-hidden className="flex h-5 w-4 shrink-0 items-center justify-center">
                  {done && !on ? (
                    <Check className="size-4 text-emerald-700 dark:text-emerald-400" />
                  ) : (
                    <span
                      className={cn(
                        'size-2.5 rounded-full',
                        on ? 'bg-gold' : 'bg-muted-foreground/30',
                      )}
                    />
                  )}
                </span>
                <span className="min-w-0">
                  <span className="block font-medium break-words">{name}</span>
                  <span className="block text-xs break-words text-muted-foreground">{note}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** One line of the last look before a start, inside a dl: what was picked, and a way back to it. */
export function CheckRow({
  name,
  value,
  details,
  onChange,
}: {
  name: string;
  value: string;
  details?: string;
  onChange: () => void;
}) {
  const t = useTranslations('simulation.check');
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 first:pt-0">
      <dt className="w-32 shrink-0 text-muted-foreground">{name}</dt>
      <dd className="min-w-0 flex-[1_1_10rem]">
        <span className="block font-medium">{value}</span>
        {details && (
          <span className="block text-[13px] break-words text-muted-foreground">
            <bdi>{details}</bdi>
          </span>
        )}
      </dd>
      <Button variant="outline" size="sm" aria-label={t('changeOne', { name })} onClick={onChange}>
        {t('change')}
      </Button>
    </div>
  );
}
