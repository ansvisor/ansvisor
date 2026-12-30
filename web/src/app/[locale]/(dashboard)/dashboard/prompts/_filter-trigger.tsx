'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';

/**
 * How every filter on Tracked's toolbar looks (owner, 28 Dec 2026): all the
 * same on the card's own ground, and gold only for the one with a choice.
 */
export function filterTriggerClass(on: boolean): string {
  return cn(
    'h-8 text-xs font-normal',
    on
      ? 'border-gold bg-[color-mix(in_oklab,var(--gold)_12%,var(--card))] hover:bg-[color-mix(in_oklab,var(--gold)_20%,var(--card))] dark:border-gold dark:bg-[color-mix(in_oklab,var(--gold)_12%,var(--card))] dark:hover:bg-[color-mix(in_oklab,var(--gold)_20%,var(--card))]'
      : 'bg-card dark:bg-input/30',
  );
}

/** A filter's short name, such as "Source", then what is picked: "Source: By topic". */
export function FilterText({
  name,
  value,
  on = true,
}: {
  name: string;
  /** The choice; nothing while the filter lets everything through. */
  value?: React.ReactNode;
  /** Whether the choice narrows the table; a choice that is only the usual one stays light. */
  on?: boolean;
}) {
  const t = useTranslations('prompts.filterChips');
  if (value === undefined || value === null) return <span>{name}</span>;
  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      <span className="shrink-0">{t('chip', { name, value: '' }).trimEnd()}</span>{' '}
      <span className={cn('inline-flex min-w-0 items-center gap-1.5', on && 'font-semibold')}>
        {value}
      </span>
    </span>
  );
}
