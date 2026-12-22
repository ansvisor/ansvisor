'use client';

import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';

export interface FilterChip {
  key: string;
  /** The filter's name, such as "Status". */
  name: string;
  /** Its choice, such as "Active + New". */
  value: string;
  onRemove: () => void;
}

/**
 * The filters on now, beside the table's count, each with × to take it off,
 * then Clear filters (owner, 22 Dec 2026). Nothing shows with no filter on.
 */
export function FilterChips({ chips, onClear }: { chips: FilterChip[]; onClear: () => void }) {
  const t = useTranslations('prompts.filterChips');
  if (chips.length === 0) return null;
  return (
    <div data-filter-chips className="flex flex-wrap items-center gap-1.5">
      <ul className="flex flex-wrap items-center gap-1.5" aria-label={t('label')}>
        {chips.map((chip) => {
          const text = t('chip', { name: chip.name, value: chip.value });
          return (
            <li
              key={chip.key}
              data-filter-chip={chip.key}
              className="inline-flex h-6 max-w-72 items-center gap-1 rounded-full border bg-muted ps-2.5 pe-1 text-xs text-foreground"
            >
              <span className="truncate" title={text}>
                {text}
              </span>
              <button
                type="button"
                onClick={chip.onRemove}
                aria-label={t('remove', { name: chip.name })}
                title={t('remove', { name: chip.name })}
                className="inline-flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <X className="size-3" aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        data-clear-filters
        onClick={onClear}
        className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
      >
        {t('clear')}
      </button>
    </div>
  );
}
