'use client';

import { useMemo, useState } from 'react';
import { Combobox as ComboboxPrimitive } from '@base-ui/react/combobox';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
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
import { platformLabel } from '@/config/platform-labels';
import { regionLabel } from '@/lib/region';
import type { TriedPrompt } from '@/lib/simulation/results';
import { orderPlatforms } from '@/lib/simulation/setup';
import { Choice } from './_choice';
import { PromptScope } from './_result-parts';

/** Prompts shown at once: typing finds the rest. */
const SHOWN = 100;

/** A prompt to pick; its stage where it is known. */
export type PickedPrompt = Omit<TriedPrompt, 'stage'> & { stage?: TriedPrompt['stage'] };

/** Any of the prompts, by topic and searchable, on any platform it has a result on. */
export function PromptPicker({
  prompts,
  id,
  onPick,
  platforms = true,
  scope = true,
}: {
  prompts: PickedPrompt[];
  /** The result picked: one prompt on one platform. */
  id: string;
  onPick: (id: string) => void;
  /** Off where the platforms are read together. */
  platforms?: boolean;
  /** Off where the topic is only the list's own heading. */
  scope?: boolean;
}) {
  const t = useTranslations('simulation.results');
  const tAll = useTranslations('simulation');
  const tPath = useTranslations('simulation.path');
  const format = useFormatter();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const at = prompts.findIndex((p) => Object.values(p.platforms).includes(id));
  const prompt = prompts[at];
  const platform = Object.keys(prompt.platforms).find((key) => prompt.platforms[key] === id)!;
  // The platform stays where the next prompt has it too.
  const go = ({ platforms: on }: PickedPrompt) =>
    onPick(on[platform] ?? on[orderPlatforms(Object.keys(on))[0]]);

  const groups = useMemo(() => {
    const byTopic = new Map<string, { value: string; items: PickedPrompt[] }>();
    for (const one of prompts) {
      const key = one.topic?.id ?? '';
      const group = byTopic.get(key) ?? { value: one.topic?.name ?? t('noTopic'), items: [] };
      group.items.push(one);
      byTopic.set(key, group);
    }
    return [...byTopic.values()];
  }, [prompts, t]);

  const fold = (text: string) => text.toLocaleLowerCase(locale);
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
            onClick={() => go(prompts[at - 1])}
          >
            <ChevronLeft className="rtl:rotate-180" aria-hidden />
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            disabled={at === prompts.length - 1}
            aria-label={tPath('following')}
            onClick={() => go(prompts[at + 1])}
          >
            <ChevronRight className="rtl:rotate-180" aria-hidden />
          </Button>
        </div>
      </div>
      <Combobox
        items={groups}
        value={prompt}
        open={open}
        onOpenChange={setOpen}
        limit={SHOWN}
        itemToStringLabel={(one: PickedPrompt) => one.text}
        isItemEqualToValue={(a: PickedPrompt, b: PickedPrompt) => a === b}
        filter={(one: PickedPrompt, query: string) =>
          fold(`${one.text} ${one.topic?.name ?? ''}`).includes(fold(query))
        }
        onValueChange={(one: PickedPrompt | null) => one && one !== prompt && go(one)}
      >
        <ComboboxTrigger
          aria-label={`${position}: ${prompt.text}`}
          className="min-h-9 w-full pe-3 text-start font-medium whitespace-normal data-[size=default]:h-auto"
        >
          <span className="min-w-0 flex-1 break-words">
            <bdi>{prompt.text}</bdi>
          </span>
        </ComboboxTrigger>
        <ComboboxContent className="w-(--anchor-width)">
          <ComboboxInput placeholder={tAll('filters.search')} aria-label={tAll('filters.search')} />
          <ComboboxList>
            {(group: { value: string; items: PickedPrompt[] }) => (
              <ComboboxPrimitive.Group key={group.value} items={group.items}>
                <ComboboxPrimitive.GroupLabel className="px-2 pt-2 pb-1 text-[13px] text-muted-foreground">
                  {group.value}
                </ComboboxPrimitive.GroupLabel>
                <ComboboxCollection>
                  {(one: PickedPrompt) => (
                    <ComboboxItem key={`${one.key}:${one.stage}`} value={one}>
                      <span className="min-w-0 flex-1">
                        <span className="block break-words whitespace-normal">
                          <bdi>{one.text}</bdi>
                        </span>
                        <span className="block text-[13px] text-muted-foreground">
                          {[
                            ...one.regions.map((region) => regionLabel(region, locale)),
                            ...(one.stage ? [t(`stages.${one.stage}`)] : []),
                          ].join(' · ')}
                        </span>
                      </span>
                    </ComboboxItem>
                  )}
                </ComboboxCollection>
              </ComboboxPrimitive.Group>
            )}
          </ComboboxList>
          <ComboboxEmpty>{tAll('prompts.none')}</ComboboxEmpty>
        </ComboboxContent>
      </Combobox>
      {scope && (
        <PromptScope
          topic={prompt.topic}
          regions={prompt.regions}
          more={prompt.stage ? [t(`stages.${prompt.stage}`)] : []}
        />
      )}
      {platforms && (
        <div className="flex flex-wrap gap-2">
          {orderPlatforms(Object.keys(prompt.platforms)).map((key) => (
            <Choice key={key} on={key === platform} onClick={() => onPick(prompt.platforms[key])}>
              {platformLabel(key)}
            </Choice>
          ))}
        </div>
      )}
    </div>
  );
}
