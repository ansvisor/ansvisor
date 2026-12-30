'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  filterPrompts,
  hasAnswers,
  NO_FILTERS,
  pickFrom,
  sourcePrompts,
  standingLine,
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
  const [topics, setTopics] = useState<string[]>([]);
  const [filters, setFilters] = useState(NO_FILTERS);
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
  const listed = useMemo(
    () =>
      source === 'own'
        ? filterPrompts(prompts, filters, platforms).sort(
            (a, b) => Number(first.has(b.id)) - Number(first.has(a.id)),
          )
        : sourcePrompts(source, prompts, platforms, topics),
    [source, prompts, filters, platforms, topics, first],
  );

  const full = picked.size >= limit;
  const readable = listed.filter((p) => hasAnswers(p, platforms)).length;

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
  const pickAll = () => {
    const next = new Set(picked);
    for (const { id } of listed) if (next.size < limit) next.add(id);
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
      <PickedBar
        text={t('prompts.picked', { count: picked.size, limit })}
        note={
          source !== 'own' && full && readable > limit
            ? t('prompts.first', { count: limit, total: readable })
            : null
        }
      >
        <Button
          variant="outline"
          size="sm"
          disabled={full || listed.every((p) => picked.has(p.id))}
          onClick={pickAll}
        >
          {t('prompts.all')}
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
          {source === 'missed'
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
