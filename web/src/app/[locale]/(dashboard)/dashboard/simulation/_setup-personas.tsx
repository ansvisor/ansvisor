'use client';

import { useState } from 'react';
import { Check } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { SimulationPersona } from '@/lib/simulation/setup';
import { cn } from '@/lib/utils';
import { Choice } from './_choice';
import { PickedBar } from './_setup-parts';

/** The third step: which of the brand's personas read. Before the first run there are none yet. */
export function PersonaStep({
  personas,
  off,
  onOff,
  onNew,
}: {
  /** Those who read the prompts picked. */
  personas: SimulationPersona[];
  /** Keys of those left out. */
  off: ReadonlySet<string>;
  onOff: (off: Set<string>) => void;
  /** Opens the personas, to add or change one. */
  onNew: () => void;
}) {
  const t = useTranslations('simulation');
  const [search, setSearch] = useState('');
  /** A topic's id, `general`, or everyone. */
  const [group, setGroup] = useState('');
  if (!personas.length) return <p>{t('personas.first')}</p>;

  const groupOf = (p: SimulationPersona) => p.topic?.id ?? 'general';
  const groups = [
    ...new Map(personas.map((p) => [groupOf(p), p.topic?.name ?? t('people.general')])),
  ];
  // The group looked at may be gone: other prompts were picked since.
  const shown = groups.some(([id]) => id === group) ? group : '';
  const words = search.trim().toLocaleLowerCase();
  const listed = personas.filter(
    (p) =>
      (!shown || groupOf(p) === shown) &&
      (!words || `${p.name} ${p.description}`.toLocaleLowerCase().includes(words)),
  );
  const count = personas.filter((p) => !off.has(p.key)).length;

  return (
    <>
      <Input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder={t('personas.search')}
        aria-label={t('personas.search')}
      />
      {groups.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {[['', t('filters.all')], ...groups].map(([id, name]) => (
            <Choice
              key={id}
              on={shown === id}
              onClick={() => setGroup(id)}
              className="max-w-full py-1.5"
            >
              <bdi className="min-w-0 break-words">{name}</bdi>
            </Choice>
          ))}
        </div>
      )}
      <PickedBar text={t('personas.picked', { count, total: personas.length })}>
        <Button
          variant="outline"
          size="sm"
          disabled={listed.every((p) => !off.has(p.key))}
          onClick={() => {
            const next = new Set(off);
            for (const p of listed) next.delete(p.key);
            onOff(next);
          }}
        >
          {t('prompts.all')}
        </Button>
        <Button variant="outline" size="sm" onClick={onNew}>
          {t('personas.change')}
        </Button>
      </PickedBar>
      {listed.length ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,13rem),1fr))] gap-2">
          {listed.map((p) => {
            const on = !off.has(p.key);
            return (
              <Choice
                key={p.key}
                on={on}
                onClick={() => {
                  const next = new Set(off);
                  if (!next.delete(p.key)) next.add(p.key);
                  onOff(next);
                }}
                className="flex-col items-stretch justify-start gap-1"
              >
                <span className="flex items-start justify-between gap-2 font-medium">
                  <bdi className="min-w-0 break-words">{p.name}</bdi>
                  <span
                    aria-hidden
                    className={cn(
                      'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border',
                      on && 'border-primary bg-primary text-primary-foreground',
                    )}
                  >
                    {on && <Check className="size-3" />}
                  </span>
                </span>
                {p.description && (
                  <span className="text-[13px] font-normal break-words text-muted-foreground">
                    <bdi>{p.description}</bdi>
                  </span>
                )}
                <span className="mt-auto text-xs font-normal break-words text-muted-foreground">
                  {p.topic
                    ? t('personas.only', { topic: p.topic.name })
                    : t(groups.length > 1 ? 'personas.others' : 'personas.every')}
                </span>
              </Choice>
            );
          })}
        </div>
      ) : (
        <p className="py-2 text-muted-foreground">{t('personas.none')}</p>
      )}
    </>
  );
}
