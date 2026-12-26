'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check, ChevronDown, Library } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from '@/components/ui/dropdown-menu';
import { LABEL_ICON, LABEL_TONE } from '@/lib/label-tones';
import type { PromptDataSets } from '@/lib/prompts/suggestion-source';
import { cn } from '@/lib/utils';

/**
 * Ansvisor Prompt Data Sets in Find New Prompts' source menu (owner,
 * 2026-12-27): an industry's prompts, written from Google searches. Once
 * picked, a line under it names the industry, the brand's own when it has a
 * set, with how many prompts it holds, and opens the others under it. Until a set is published it says Soon.
 */
export function DataSetsSource({
  dataSets,
  industry,
  picked,
  onPick,
  onIndustry,
}: {
  dataSets: PromptDataSets | null;
  industry: string | null;
  picked: boolean;
  onPick: () => void;
  onIndustry: (industry: string) => void;
}) {
  const t = useTranslations('prompts.suggestions.from');
  // Open from the start when there is no industry to begin with.
  const [opened, setOpened] = useState(false);
  const choosing = opened || !industry;

  if (!dataSets?.sets.length) {
    return (
      <div
        data-source="data_sets"
        aria-disabled="true"
        className="flex items-center gap-1.5 rounded-md px-1.5 py-1.5 text-sm"
      >
        <span className="flex min-w-0 flex-1 items-center gap-1.5 opacity-60">
          <Library className="h-3.5 w-3.5" />
          <span className="truncate text-[13px] font-medium">{t('dataSets')}</span>
        </span>
        <Badge variant="outline" className="h-4 px-1.5 text-[11px]">
          {t('soon')}
        </Badge>
      </div>
    );
  }

  const set = dataSets.sets.find((s) => s.industry === industry);
  return (
    <>
      <DropdownMenuItem
        data-source="data_sets"
        className="py-1.5"
        closeOnClick={false}
        onClick={onPick}
      >
        <Library className={cn('h-3.5 w-3.5', LABEL_ICON.dataSet)} />
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] font-medium">
          <span className="truncate">{t('dataSets')}</span>
          <Badge variant="outline" className={cn('h-4 px-1 text-[10.5px]', LABEL_TONE.dataSet)}>
            {t('new')}
          </Badge>
        </span>
        {picked && <Check className="h-3.5 w-3.5" />}
      </DropdownMenuItem>
      {picked && (
        <DropdownMenuItem
          data-slot="data-set-industry"
          aria-expanded={choosing}
          className="ms-5 py-1.5 text-[13px]"
          closeOnClick={false}
          onClick={() => setOpened(!opened)}
        >
          <span className="text-xs text-muted-foreground">{t('industry')}</span>
          <span className="min-w-0 flex-1 truncate text-start">
            {industry ?? t('pickIndustry')}
          </span>
          {set && (
            <span className="whitespace-nowrap ps-2 text-xs tabular-nums text-muted-foreground">
              {t('dataSetsCount', { count: set.prompts })}
            </span>
          )}
          <ChevronDown
            className={cn('h-3.5 w-3.5 transition-transform', choosing && 'rotate-180')}
          />
        </DropdownMenuItem>
      )}
      {picked && choosing && (
        <DropdownMenuRadioGroup
          aria-label={t('industry')}
          value={industry ?? ''}
          onValueChange={(value) => {
            onIndustry(String(value));
            setOpened(false);
          }}
          className="ms-5 max-h-40 overflow-y-auto"
        >
          {dataSets.sets.map((s) => (
            <DropdownMenuRadioItem
              key={s.industry}
              value={s.industry}
              closeOnClick={false}
              className="text-[13px]"
            >
              {s.industry}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      )}
    </>
  );
}
