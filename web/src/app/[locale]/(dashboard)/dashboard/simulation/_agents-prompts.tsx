'use client';

import { useId, useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { FUNNEL_STAGES } from '@/lib/funnel-stages';
import {
  MAX_TASK,
  NO_AGENT_FILTERS,
  findPrompts,
  type AgentFilters,
  type AgentPrompt,
} from '@/lib/simulation/agents';
import { DONE_FILTERS, byDone, type DoneFilter } from '@/lib/simulation/setup';
import { cn } from '@/lib/utils';
import { Choice } from './_choice';
import { FilterSelect } from './_prompt-filters';
import { PickedBar } from './_setup-parts';

/** Where the tasks come from: the tracked prompts, or the person's own words. */
export const TASK_SOURCES = ['own', 'write'] as const;
export type TaskSource = (typeof TASK_SOURCES)[number];
/** Rows shown before Show more. */
const ROWS = 50;

/** The first step: tracked prompts to make tasks of, or one task written by hand. */
export function AgentPromptStep({
  prompts,
  limit,
  monthly,
  source,
  onSource,
  picked,
  onPick,
  written,
  onWrite,
}: {
  prompts: AgentPrompt[];
  limit: number;
  /** The limit is what is left of the month, not a simulation's. */
  monthly: boolean;
  source: TaskSource;
  onSource: (source: TaskSource) => void;
  picked: ReadonlySet<string>;
  onPick: (ids: Iterable<string>) => void;
  written: string;
  onWrite: (text: string) => void;
}) {
  const t = useTranslations('simulation');
  const format = useFormatter();
  const [filters, setFilters] = useState(NO_AGENT_FILTERS);
  const [doneFilter, setDoneFilter] = useState<DoneFilter>('all');
  const [rows, setRows] = useState(ROWS);
  const writeId = useId();
  const topics = useMemo(
    () =>
      [...new Map(prompts.flatMap((p) => (p.topic ? [[p.topic.id, p.topic.name]] : [])))]
        .map(([value, label]) => ({ value, label }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [prompts],
  );
  const found = findPrompts(prompts, filters);
  const listed = byDone(found, doneFilter);
  const full = picked.size >= limit;
  const set = (key: keyof AgentFilters) => (value: string) => {
    setFilters({ ...filters, [key]: value });
    setRows(ROWS);
  };
  const toggle = (id: string) => {
    const next = new Set(picked);
    if (!next.delete(id) && next.size < limit) next.add(id);
    onPick(next);
  };

  return (
    <>
      <div className="grid gap-2 sm:grid-cols-2">
        {TASK_SOURCES.map((id) => (
          <Choice
            key={id}
            on={source === id}
            onClick={() => onSource(id)}
            className="flex-col items-start justify-start gap-0.5"
          >
            <span className="font-medium">{t(`aiAgents.pick.${id}`)}</span>
            <span className="text-xs font-normal text-muted-foreground">
              {t(`aiAgents.pick.${id}Hint`)}
            </span>
          </Choice>
        ))}
      </div>
      {source === 'write' ? (
        <div className="space-y-1.5">
          <Label htmlFor={writeId}>{t('aiAgents.pick.task')}</Label>
          <Textarea
            id={writeId}
            value={written}
            maxLength={MAX_TASK}
            placeholder={t('aiAgents.pick.taskPlaceholder')}
            onChange={(e) => onWrite(e.target.value)}
          />
        </div>
      ) : (
        <>
          <Input
            type="search"
            value={filters.search}
            onChange={(e) => set('search')(e.target.value)}
            placeholder={t('filters.search')}
            aria-label={t('filters.search')}
          />
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,10rem),1fr))] gap-3">
            <FilterSelect
              label={t('filters.topic')}
              value={filters.topic}
              items={topics}
              onChange={set('topic')}
            />
            <FilterSelect
              label={t('filters.stage')}
              value={filters.stage}
              items={FUNNEL_STAGES.filter((stage) => prompts.some((p) => p.stage === stage)).map(
                (value) => ({ value, label: t(`filters.stages.${value}`) }),
              )}
              onChange={set('stage')}
            />
          </div>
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
            text={t(monthly ? 'prompts.pickedMonth' : 'prompts.picked', {
              count: picked.size,
              limit,
            })}
          >
            <Button variant="outline" size="sm" disabled={!picked.size} onClick={() => onPick([])}>
              {t('prompts.clear')}
            </Button>
          </PickedBar>
          {listed.length ? (
            <ul className="divide-y">
              {listed.slice(0, rows).map((p) => (
                <li key={p.id}>
                  <label className="flex cursor-pointer items-start gap-3 py-2.5">
                    <Checkbox
                      className="mt-0.5"
                      checked={picked.has(p.id)}
                      disabled={full && !picked.has(p.id)}
                      onCheckedChange={() => toggle(p.id)}
                    />
                    <span className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-3 gap-y-1">
                      <span className="min-w-0 flex-[1_1_14rem]">
                        <span className="block break-words">
                          <bdi>{p.text}</bdi>
                        </span>
                        {p.kind === 'inform' && (
                          <span className="block text-[13px] text-muted-foreground">
                            {t('aiAgents.pick.inform')}
                          </span>
                        )}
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
              ))}
            </ul>
          ) : (
            <p className="py-2 text-muted-foreground">{t('prompts.none')}</p>
          )}
          {listed.length > rows && (
            <Button variant="outline" size="sm" onClick={() => setRows((n) => n + ROWS)}>
              {t('prompts.more')}
            </Button>
          )}
        </>
      )}
    </>
  );
}
