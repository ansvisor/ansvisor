'use client';

import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { cn } from '@/lib/utils';

export interface AnswerFilterGroup {
  key: string;
  label: string;
  /** The choice made; empty for all. */
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}

/**
 * The answers lists' one filter on how an answer names you ("In the answer:
 * At the beginning"): a button that opens its groups of choices, so a new
 * question about the answer adds a group, not another button. A choice picked
 * again is taken back.
 */
export function AnswerFilter({
  groups,
  className,
}: {
  groups: AnswerFilterGroup[];
  className?: string;
}) {
  const t = useTranslations('mentions.inAnswer');
  const tCommon = useTranslations('common');
  const chosen = groups.flatMap((g) => g.options.filter((o) => g.value && o.value === g.value));
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            data-slot="answer-filter"
            className={cn('h-8 max-w-64 rounded-lg bg-card text-xs font-normal', className)}
          />
        }
      >
        <span className="text-muted-foreground">{t('label')}:</span>
        <span className="truncate">
          {chosen.length > 0 ? chosen.map((o) => o.label).join(' · ') : tCommon('all')}
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
      </PopoverTrigger>
      <PopoverContent className="flex w-72 max-w-[calc(100vw-2rem)] flex-col gap-3">
        {groups.map((g) => (
          <div key={g.key} role="group" aria-label={g.label} className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">{g.label}</span>
            <div className="flex flex-wrap gap-1.5">
              {g.options.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  aria-pressed={g.value === o.value}
                  onClick={() => g.onChange(g.value === o.value ? '' : o.value)}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    g.value === o.value ? SEGMENT_ON : cn('bg-muted/50', SEGMENT_OFF),
                  )}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        ))}
        <Button
          variant="ghost"
          size="sm"
          className="h-7 self-end text-xs"
          disabled={chosen.length === 0}
          onClick={() => groups.forEach((g) => g.value && g.onChange(''))}
        >
          {t('clear')}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
