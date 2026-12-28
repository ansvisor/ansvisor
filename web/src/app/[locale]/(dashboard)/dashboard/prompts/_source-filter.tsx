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
import { PROMPT_ORIGIN_IDS, type PromptOriginId } from '@/lib/prompt-origin';
import { FilterText, filterTriggerClass } from './_filter-trigger';
import { PromptOriginIcon, usePromptOriginText } from './_source-cell';

/** The menu's "every source" choice. */
const ALL = 'all';

/**
 * Tracked Prompts' source filter (owner, 2026-12-28): the prompts added from
 * one source. The menu lists only the sources the brand's prompts have, each
 * with how many. They are read when the menu first opens (`onOpen`), so a
 * table nobody filters by source never waits for them.
 */
export function SourceFilter({
  value,
  counts,
  loading,
  onOpen,
  onChange,
}: {
  /** The source picked; null for all. */
  value: PromptOriginId | null;
  /** The prompts of each source the brand has; null until read, or when they can't be. */
  counts: Partial<Record<PromptOriginId, number>> | null;
  loading: boolean;
  onOpen: () => void;
  onChange: (source: PromptOriginId | null) => void;
}) {
  const t = useTranslations('prompts.origin');
  const tFilters = useTranslations('prompts.suggestions.filters');
  const tLabels = useTranslations('prompts.columns.labels');
  const format = useFormatter();
  const text = usePromptOriginText();
  // The one picked stays listed, so it can be seen and left.
  const options = PROMPT_ORIGIN_IDS.filter((id) => counts?.[id] !== undefined || id === value);
  return (
    <Select
      value={value ?? ALL}
      onValueChange={(v) => onChange(!v || v === ALL ? null : (v as PromptOriginId))}
      onOpenChange={(open) => {
        if (open) onOpen();
      }}
    >
      <SelectTrigger
        className={filterTriggerClass(value !== null)}
        aria-label={tLabels('source')}
        title={t('filterTitle')}
        data-source-filter
      >
        <SelectValue>
          {(v) =>
            !v || v === ALL ? (
              <FilterText name={tLabels('source')} />
            ) : (
              <FilterText
                name={tLabels('source')}
                value={
                  <>
                    <PromptOriginIcon source={v as PromptOriginId} className="h-3 w-3" />
                    <span className="max-w-40 truncate">{text.name(v as PromptOriginId)}</span>
                  </>
                }
              />
            )
          }
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{tFilters('all')}</SelectItem>
        <SelectSeparator />
        {!counts && (
          <p className="px-2 py-1.5 text-xs text-muted-foreground" role="status">
            {loading ? t('loading') : t('unavailable')}
          </p>
        )}
        {options.map((id) => (
          <SelectItem key={id} value={id} data-source-option={id}>
            <PromptOriginIcon source={id} className="h-3.5 w-3.5" />
            <span>{text.name(id)}</span>
            {counts?.[id] !== undefined && (
              <span className="ms-auto ps-4 text-xs text-muted-foreground tabular-nums">
                {format.number(counts[id])}
              </span>
            )}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
