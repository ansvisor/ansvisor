'use client';

import { useFormatter, useTranslations } from 'next-intl';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { FilterText, filterTriggerClass } from './_filter-trigger';

/** The menu's "every prompt" choice. */
const ALL = 'all';

/** A competitor picked in the filter. */
export interface PickedRival {
  id: string;
  name: string;
}

/**
 * Tracked Prompts' competitor filter (owner, 29 Dec 2026): the prompts one
 * competitor is ahead of the brand on. The menu lists the competitors ahead
 * somewhere in the list, each with on how many prompts, most first. They are
 * read when the menu first opens (`onOpen`), as the sources are.
 */
export function RivalFilter({
  value,
  counts,
  loading,
  onOpen,
  onChange,
}: {
  /** The competitor picked; null for all. */
  value: PickedRival | null;
  /** The competitors ahead and on how many prompts; null until read, or when they can't be. */
  counts: { id: string; name: string; count: number }[] | null;
  loading: boolean;
  onOpen: () => void;
  onChange: (rival: PickedRival | null) => void;
}) {
  const t = useTranslations('prompts.rival');
  const format = useFormatter();
  // The one picked stays listed, so it can be seen and left.
  const options =
    value && !counts?.some((r) => r.id === value.id)
      ? [...(counts ?? []), { ...value, count: counts ? 0 : null }]
      : (counts ?? []);
  return (
    <Select
      value={value?.id ?? ALL}
      onValueChange={(v) => {
        const next = options.find((r) => r.id === v);
        onChange(next ? { id: next.id, name: next.name } : null);
      }}
      onOpenChange={(open) => {
        if (open) onOpen();
      }}
    >
      <SelectTrigger
        className={filterTriggerClass(value !== null)}
        aria-label={t('label')}
        title={t('title')}
        data-rival-filter
      >
        <SelectValue>
          {() => (
            <FilterText
              name={t('label')}
              value={value ? <span className="max-w-40 truncate">{value.name}</span> : undefined}
            />
          )}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{t('all')}</SelectItem>
        <SelectSeparator />
        {!counts && (
          <p className="px-2 py-1.5 text-xs text-muted-foreground" role="status">
            {loading ? t('loading') : t('unavailable')}
          </p>
        )}
        {counts?.length === 0 && !value && (
          <p className="max-w-60 px-2 py-1.5 text-xs text-muted-foreground" role="status">
            {t('empty')}
          </p>
        )}
        {options.map((r) => (
          <SelectItem key={r.id} value={r.id} data-rival-option={r.id}>
            <span className="max-w-60 truncate">{r.name}</span>
            {r.count !== null && (
              <span className="ms-auto ps-4 text-xs text-muted-foreground tabular-nums">
                {format.number(r.count)}
              </span>
            )}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
