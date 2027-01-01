'use client';

import { useId, useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { InfoTip } from '@/components/settings/info-tip';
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
import { BasisLine } from './_basis';
import { Choice } from './_choice';
import { OwnQuestions } from './_own-questions';
import { FilterSelect } from './_prompt-filters';
import { PickedBar } from './_setup-parts';
import { StartFromPage } from './_target-page';

/** Where the tasks come from: the tracked prompts, or the person's own words. */
export const TASK_SOURCES = ['own', 'write'] as const;
export type TaskSource = (typeof TASK_SOURCES)[number];
/** Rows shown before Show more. */
const ROWS = 50;
const BASES = ['asked', 'guess'] as const;

/** The first step: tracked prompts to make tasks of, or one task written by hand. */
export function AgentPromptStep({
  brandId,
  prompts,
  limit,
  monthly,
  source,
  onSource,
  picked,
  onPick,
  written,
  onWrite,
  onAdded,
  onPage,
}: {
  brandId: string;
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
  /** Prompts were added: the set-up is read again. */
  onAdded: () => void;
  /** Starts from a page instead. */
  onPage: () => void;
}) {
  const t = useTranslations('simulation');
  const format = useFormatter();
  const [filters, setFilters] = useState(NO_AGENT_FILTERS);
  const [doneFilter, setDoneFilter] = useState<DoneFilter>('all');
  const [rows, setRows] = useState(ROWS);
  /** The prompts just added, first of all. */
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  const writeId = useId();
  const topics = useMemo(
    () =>
      [...new Map(prompts.flatMap((p) => (p.topic ? [[p.topic.id, p.topic.name]] : [])))]
        .map(([value, label]) => ({ value, label }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [prompts],
  );
  const texts = useMemo(() => prompts.map((p) => p.text), [prompts]);
  const found = findPrompts(prompts, filters).sort(
    (a, b) => Number(added.has(b.id)) - Number(added.has(a.id)),
  );
  const listed = byDone(found, doneFilter);
  const full = picked.size >= limit;
  const set = (key: keyof AgentFilters) => (value: string) => {
    setFilters({ ...filters, [key]: value });
    setRows(ROWS);
  };
  /** Agents need no AI answers: what was added is picked at once, as far as there is room. */
  const fitting = (ids: readonly string[]) => ids.slice(0, Math.max(0, limit - picked.size));
  const toggle = (id: string) => {
    const next = new Set(picked);
    if (!next.delete(id) && next.size < limit) next.add(id);
    onPick(next);
  };

  return (
    <>
      <OwnQuestions
        brandId={brandId}
        tracked={texts}
        note={t('questions.noteTasks')}
        done={(ids) => {
          const fit = fitting(ids).length;
          return fit === ids.length
            ? t('questions.addedPicked', { count: fit })
            : t('questions.addedSome', { count: ids.length, picked: fit });
        }}
        onAdded={({ ids }) => {
          if (ids.length) {
            setAdded((was) => new Set([...was, ...ids]));
            onPick([...picked, ...fitting(ids)]);
            setFilters(NO_AGENT_FILTERS);
            setDoneFilter('all');
            setRows(ROWS);
            onSource('own');
          }
          onAdded();
        }}
      />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-2">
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
        <StartFromPage onOpen={onPage} />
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
            <FilterSelect
              label={t('basis.filter')}
              value={filters.basis}
              items={BASES.filter((id) =>
                prompts.some((p) => p.basis?.asked === (id === 'asked')),
              ).map((value) => ({ value, label: t(`basis.${value}`) }))}
              onChange={set('basis')}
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
          {prompts.some((p) => p.basis) && (
            <p className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
              {t('basis.first')}
              <InfoTip label={t('basis.filter')} text={t('basis.about')} />
            </p>
          )}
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
                        <BasisLine basis={p.basis} />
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
