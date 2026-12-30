'use client';

import { useMemo, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';
import {
  byDone,
  DONE_FILTERS,
  fillWith,
  filterPrompts,
  hasAnswers,
  NO_FILTERS,
  pickFrom,
  sourcePrompts,
  standingLine,
  type DoneFilter,
  type PromptSource,
  type SimulationPrompt,
} from '@/lib/simulation/setup';
import { Choice } from './_choice';
import { PromptFilterBar } from './_prompt-filters';
import { PickedBar } from './_setup-parts';

const SOURCES: PromptSource[] = ['topic', 'own', 'missed', 'suggested'];
/** Rows shown before Show more. */
const ROWS = 50;

/** The first step: where the prompts come from, and which of them are tried. */
export function PromptStep({
  prompts,
  platforms,
  limit,
  picked,
  onPick,
  source,
  onSource,
}: {
  prompts: SimulationPrompt[];
  platforms: string[];
  limit: number;
  picked: ReadonlySet<string>;
  onPick: (ids: Iterable<string>) => void;
  source: PromptSource;
  onSource: (source: PromptSource) => void;
}) {
  const t = useTranslations('simulation');
  const format = useFormatter();
  const [topics, setTopics] = useState<string[]>([]);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [doneFilter, setDoneFilter] = useState<DoneFilter>('all');
  const [rows, setRows] = useState(ROWS);
  // What is ticked on opening the whole list comes first, so it isn't lost in it.
  const [first, setFirst] = useState(picked);

  const choices = useMemo(() => {
    const byId = new Map<string, { id: string; name: string; count: number }>();
    for (const { topic } of prompts) {
      if (!topic) continue;
      const known = byId.get(topic.id);
      if (known) known.count += 1;
      else byId.set(topic.id, { ...topic, count: 1 });
    }
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [prompts]);
  const found = useMemo(
    () =>
      source === 'own'
        ? filterPrompts(prompts, filters, platforms).sort(
            (a, b) => Number(first.has(b.id)) - Number(first.has(a.id)),
          )
        : sourcePrompts(source, prompts, platforms, topics),
    [source, prompts, filters, platforms, topics, first],
  );

  const listed = byDone(found, doneFilter);
  const full = picked.size >= limit;
  const before = prompts.filter((p) => p.done && picked.has(p.id)).length;
  // Those a ready list ticks.
  const readable = found.filter((p) => !p.done && hasAnswers(p, platforms)).length;

  const open = (next: PromptSource) => {
    if (next === source) return;
    onSource(next);
    setRows(ROWS);
    if (next === 'own') setFirst(picked);
    // A ready list comes ticked; topics once one is picked.
    else if (next !== 'topic' || topics.length)
      onPick(pickFrom(sourcePrompts(next, prompts, platforms, topics), platforms, limit));
  };
  const toggleTopic = (id: string) => {
    const next = topics.includes(id) ? topics.filter((t) => t !== id) : [...topics, id];
    setTopics(next);
    setRows(ROWS);
    onPick(pickFrom(sourcePrompts('topic', prompts, platforms, next), platforms, limit));
  };
  const toggle = (id: string) => {
    const next = new Set(picked);
    if (!next.delete(id) && next.size < limit) next.add(id);
    onPick(next);
  };

  return (
    <>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-2">
        {SOURCES.map((id) => (
          <Choice
            key={id}
            on={source === id}
            onClick={() => open(id)}
            className="flex-col items-start justify-start gap-0.5"
          >
            <span className="font-medium">{t(`prompts.${id}`)}</span>
            <span className="text-xs font-normal text-muted-foreground">
              {t(`prompts.${id}Hint`)}
            </span>
          </Choice>
        ))}
      </div>
      {source === 'topic' && choices.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {choices.map((topic) => (
            <Choice
              key={topic.id}
              on={topics.includes(topic.id)}
              onClick={() => toggleTopic(topic.id)}
              className="max-w-full py-1.5"
            >
              <bdi className="min-w-0 break-words">{topic.name}</bdi>
              <span className="text-xs text-muted-foreground tabular-nums">{topic.count}</span>
            </Choice>
          ))}
        </div>
      )}
      {source === 'own' && (
        <PromptFilterBar
          prompts={prompts}
          filters={filters}
          onChange={(next) => {
            setFilters(next);
            setRows(ROWS);
          }}
        />
      )}
      <div role="group" aria-label={t('prompts.show.label')} className="flex flex-wrap gap-2">
        {DONE_FILTERS.map((id) => (
          <Choice
            key={id}
            on={id === doneFilter}
            onClick={() => {
              setDoneFilter(id);
              setRows(ROWS);
            }}
            className="px-2.5 py-1"
          >
            {t(`prompts.show.${id}`)}
            <span className="text-xs text-muted-foreground tabular-nums">
              {format.number(byDone(found, id).length)}
            </span>
          </Choice>
        ))}
      </div>
      <PickedBar
        text={t('prompts.picked', { count: picked.size, limit })}
        note={
          [
            source !== 'own' &&
              full &&
              readable > limit &&
              t('prompts.first', { count: limit, total: readable }),
            before > 0 && t('prompts.again', { count: before }),
          ]
            .filter(Boolean)
            .join(' ') || null
        }
      >
        <Button
          variant="outline"
          size="sm"
          disabled={full || listed.every((p) => picked.has(p.id))}
          onClick={() => onPick(fillWith(picked, listed, limit))}
        >
          {listed.length > limit ? t('prompts.fill', { limit }) : t('prompts.all')}
        </Button>
        <Button variant="outline" size="sm" disabled={!picked.size} onClick={() => onPick([])}>
          {t('prompts.clear')}
        </Button>
      </PickedBar>
      {listed.length ? (
        <ul className="divide-y">
          {listed.slice(0, rows).map((p) => {
            const line = standingLine(p, platforms);
            const on = picked.has(p.id);
            return (
              <li key={p.id}>
                <label className="flex cursor-pointer items-start gap-3 py-2.5">
                  <Checkbox
                    className="mt-0.5"
                    checked={on}
                    disabled={full && !on}
                    onCheckedChange={() => toggle(p.id)}
                  />
                  <span className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-3 gap-y-1">
                    <span className="min-w-0 flex-[1_1_14rem]">
                      <span className="block break-words">
                        <bdi>{p.text}</bdi>
                      </span>
                      <span className="block text-[13px] text-muted-foreground">
                        {line.key === 'missedSome'
                          ? t('standing.missedSome', { count: line.count, total: line.total })
                          : t(`standing.${line.key}`)}
                      </span>
                      <span
                        className={cn(
                          'flex items-center gap-1 text-[13px]',
                          p.done
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-muted-foreground',
                        )}
                      >
                        {p.done && <Check className="size-3.5 shrink-0" aria-hidden />}
                        {p.done
                          ? t('prompts.doneOn', {
                              date: format.dateTime(new Date(p.done), {
                                day: 'numeric',
                                month: 'short',
                                year: 'numeric',
                              }),
                            })
                          : t('prompts.show.notDone')}
                      </span>
                    </span>
                    {p.topic && (
                      <span className="max-w-full rounded-full border px-2 py-0.5 text-xs break-words">
                        <bdi>{p.topic.name}</bdi>
                      </span>
                    )}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="py-2 text-muted-foreground">
          {found.length
            ? t('prompts.none')
            : source === 'missed'
              ? t('prompts.noneMissed')
              : source === 'topic'
                ? t(choices.length ? 'prompts.pickTopic' : 'prompts.noTopics')
                : t('prompts.none')}
        </p>
      )}
      {listed.length > rows && (
        <Button variant="outline" size="sm" onClick={() => setRows((n) => n + ROWS)}>
          {t('prompts.more')}
        </Button>
      )}
    </>
  );
}
