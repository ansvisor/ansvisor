'use client';

import { ChevronDown } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { FilterText, filterTriggerClass } from './_filter-trigger';

export type TagMatch = 'all' | 'any';

/**
 * The Tags filter on Tracked Prompts (#2378): pick one or more of the brand's
 * tags; with several picked, Match all keeps the prompts carrying every one
 * and Match any those carrying at least one.
 */
export function TagFilter({
  tagOptions,
  tagFilter,
  tagMatch,
  onFilterChange,
  onMatchChange,
}: {
  tagOptions: string[];
  tagFilter: string[];
  tagMatch: TagMatch;
  onFilterChange: (tags: string[]) => void;
  onMatchChange: (match: TagMatch) => void;
}) {
  const tTags = useTranslations('prompts.tags');
  const format = useFormatter();
  if (tagOptions.length === 0) return null;
  const on = tagFilter.length > 0;
  return (
    <div className="flex w-full items-center gap-1">
      <Popover>
        <PopoverTrigger
          render={
            <Button
              variant="outline"
              size="sm"
              className={cn('min-w-0 flex-1 justify-between gap-1.5', filterTriggerClass(on))}
            />
          }
          aria-label={tTags('label')}
        >
          <FilterText
            name={tTags('label')}
            value={
              on ? (
                <span className="max-w-32 truncate">
                  {tagFilter.length === 1 ? tagFilter[0] : format.number(tagFilter.length)}
                </span>
              ) : undefined
            }
          />
          <ChevronDown className="size-4 text-muted-foreground" aria-hidden />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-56 space-y-2">
          <PopoverTitle className="text-sm font-semibold">{tTags('label')}</PopoverTitle>
          <ul className="max-h-64 space-y-0.5 overflow-y-auto" aria-label={tTags('label')}>
            {tagOptions.map((tag) => (
              <li key={tag}>
                <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                  <Checkbox
                    checked={tagFilter.includes(tag)}
                    onCheckedChange={(v) =>
                      onFilterChange(
                        v === true ? [...tagFilter, tag] : tagFilter.filter((x) => x !== tag),
                      )
                    }
                    aria-label={tag}
                  />
                  <span className="flex-1 truncate">{tag}</span>
                </label>
              </li>
            ))}
          </ul>
        </PopoverContent>
      </Popover>
      {tagFilter.length > 1 && (
        <Select
          value={tagMatch}
          onValueChange={(v) => onMatchChange((v as TagMatch) ?? 'all')}
          items={[
            { value: 'all', label: tTags('matchAll') },
            { value: 'any', label: tTags('matchAny') },
          ]}
        >
          <SelectTrigger className="h-8 w-28 bg-card text-xs" aria-label={tTags('match')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{tTags('matchAll')}</SelectItem>
            <SelectItem value="any">{tTags('matchAny')}</SelectItem>
          </SelectContent>
        </Select>
      )}
    </div>
  );
}
