'use client';

import { useTranslations } from 'next-intl';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

/** A filter's "all" choice, for the selects. */
const ALL = '__all__';

export interface FilterOption {
  value: string;
  label: string;
}

/**
 * One of a Visibility tab's filters as a compact button with its name inside
 * ("Topic: All", the redesign): the name is also the button's accessible
 * name. With `allLabel` the list starts with that choice ("All topics"), the
 * empty value, which the button shows as `allShown` ("All" unless given);
 * without it the value is always one of `options` (a sort). `display` names
 * the value chosen, as the address may hold one the list doesn't (yet); by
 * default its option's label.
 */
export function FilterSelect({
  label,
  value,
  options,
  allLabel,
  allShown,
  display,
  onChange,
  className,
}: {
  label: string;
  /** The value chosen; empty for all. */
  value: string;
  options: FilterOption[];
  allLabel?: string;
  allShown?: string;
  display?: (value: string) => string;
  /** The value picked; empty for all. */
  onChange: (value: string) => void;
  className?: string;
}) {
  const t = useTranslations('common');
  const hasAll = allLabel !== undefined;
  const items = hasAll ? [{ value: ALL, label: allLabel }, ...options] : options;
  const name = display ?? ((v: string) => options.find((o) => o.value === v)?.label ?? v);
  return (
    <Select
      value={hasAll ? value || ALL : value}
      onValueChange={(v) => onChange(!v || v === ALL ? '' : String(v))}
      items={items}
    >
      <SelectTrigger aria-label={label} className={cn('h-8 max-w-64 bg-card text-xs', className)}>
        <span className="text-muted-foreground">{label}:</span>
        <SelectValue>
          {(v) => (hasAll && (!v || v === ALL) ? (allShown ?? t('all')) : name(String(v)))}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
