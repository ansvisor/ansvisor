'use client';

import { useMemo } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { platformLabel } from '@/config/platform-labels';
import { promptsOf, type ResultRow } from '@/lib/simulation/results';
import { orderPlatforms } from '@/lib/simulation/setup';
import { Choice } from './_choice';
import { PromptScope } from './_result-parts';

/** Any prompt of the run, on any platform it has a result on. */
export function PromptPicker({
  rows,
  row,
  onPick,
}: {
  rows: ResultRow[];
  row: ResultRow;
  onPick: (id: string) => void;
}) {
  const t = useTranslations('simulation.results');
  const tPath = useTranslations('simulation.path');
  const format = useFormatter();
  const prompts = useMemo(() => promptsOf(rows), [rows]);
  const at = prompts.findIndex((p) => p.key === row.promptKey && p.stage === row.stage);
  const platforms = orderPlatforms([...prompts[at].byPlatform.keys()]);
  // The platform stays where the next prompt has it too.
  const go = (to: number) => {
    const { byPlatform } = prompts[to];
    const [first] = orderPlatforms([...byPlatform.keys()]);
    onPick((byPlatform.get(row.platform) ?? byPlatform.get(first)!).id);
  };
  const items = prompts.map((p, i) => ({ value: String(i), label: p.text }));
  const position = t('promptAt', {
    number: format.number(at + 1),
    total: format.number(prompts.length),
  });

  return (
    <div className="space-y-3 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13px] text-muted-foreground">{position}</p>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="icon-sm"
            disabled={at === 0}
            aria-label={tPath('previous')}
            onClick={() => go(at - 1)}
          >
            <ChevronLeft className="rtl:rotate-180" aria-hidden />
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            disabled={at === prompts.length - 1}
            aria-label={tPath('following')}
            onClick={() => go(at + 1)}
          >
            <ChevronRight className="rtl:rotate-180" aria-hidden />
          </Button>
        </div>
      </div>
      <Select items={items} value={String(at)} onValueChange={(next) => next && go(Number(next))}>
        <SelectTrigger
          aria-label={position}
          className="min-h-9 w-full pe-3 data-[size=default]:h-auto text-start font-medium whitespace-normal *:data-[slot=select-value]:line-clamp-none *:data-[slot=select-value]:block *:data-[slot=select-value]:break-words"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <PromptScope topic={row.topic} regions={row.regions} more={[t(`stages.${row.stage}`)]} />
      <div className="flex flex-wrap gap-2">
        {platforms.map((id) => (
          <Choice
            key={id}
            on={id === row.platform}
            onClick={() => onPick(prompts[at].byPlatform.get(id)!.id)}
          >
            {platformLabel(id)}
          </Choice>
        ))}
      </div>
    </div>
  );
}
