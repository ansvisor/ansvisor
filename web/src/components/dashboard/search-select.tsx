'use client';

import type { ReactNode } from 'react';

import {
  Combobox,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from '@/components/ui/combobox';
import type { MarketOption } from '@/lib/market-options';

/** Case and marks aside: "turk" finds Türkiye, "sao" São Tomé. */
function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
}

/**
 * One pick from a long list, with a search box (a brand's market among every
 * country, its language among every language): typing beats scrolling 240
 * rows. Like TimeZonePicker, it saves the option's value.
 */
export function SearchSelect({
  id,
  options,
  value,
  onChange,
  searchPlaceholder,
  emptyText,
  className,
  disabled = false,
  slot,
  title,
  icon,
  'aria-label': ariaLabel,
}: {
  id?: string;
  options: MarketOption[];
  value: string;
  onChange: (value: string) => void;
  searchPlaceholder: string;
  emptyText: string;
  className?: string;
  disabled?: boolean;
  /** The trigger's data-slot, for tests and styles that look it up. */
  slot?: string;
  /** The trigger's tooltip; the picked label when not given. */
  title?: string;
  /** Shown before the picked label in the trigger. */
  icon?: ReactNode;
  'aria-label'?: string;
}) {
  const picked = options.find((option) => option.value === value) ?? null;

  return (
    <Combobox
      items={options}
      value={picked}
      disabled={disabled}
      filter={(option: MarketOption, query: string) => fold(option.search).includes(fold(query))}
      onValueChange={(option: MarketOption | null) => {
        if (option && option.value !== value) onChange(option.value);
      }}
    >
      <ComboboxTrigger
        id={id}
        data-slot={slot}
        aria-label={ariaLabel}
        className={className ?? 'w-full'}
        title={title ?? picked?.label}
      >
        {icon}
        <span className="min-w-0 flex-1 truncate text-start">{picked?.label ?? value}</span>
      </ComboboxTrigger>
      <ComboboxContent>
        <ComboboxInput placeholder={searchPlaceholder} aria-label={searchPlaceholder} />
        <ComboboxList>
          <ComboboxEmpty>{emptyText}</ComboboxEmpty>
          <ComboboxCollection>
            {(option: MarketOption) => (
              <ComboboxItem key={option.value} value={option} title={option.label}>
                <span className="min-w-0 flex-1 truncate">{option.label}</span>
              </ComboboxItem>
            )}
          </ComboboxCollection>
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
