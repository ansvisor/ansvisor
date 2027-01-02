'use client';

import { useMemo, useState } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { Check } from 'lucide-react';
import { InfoTip } from '@/components/settings/info-tip';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';
import { regionLabel } from '@/lib/region';
import {
  byDone,
  byPrompt,
  canPick,
  DONE_FILTERS,
  fillWith,
  filterPrompts,
  hasAnswers,
  NO_FILTERS,
  oncePerPrompt,
  pickFrom,
  sourcePrompts,
  standingLine,
  type DoneFilter,
  type PromptSource,
  type SimulationPrompt,
} from '@/lib/simulation/setup';
import { askedFirst } from '@/lib/simulation/basis';
import { countPrompts, isHome } from '@/lib/simulation/unit';
import { BasisLine } from './_basis';
import { Choice } from './_choice';
import { OwnQuestions } from './_own-questions';
import { PromptFilterBar } from './_prompt-filters';
import { PickedBar } from './_setup-parts';
import { StartFromPage } from './_target-page';

const SOURCES: PromptSource[] = ['topic', 'own', 'missed', 'suggested'];
/** Rows shown before Show more. */
const ROWS = 50;

/** The first step: where the prompts come from, and which of them are tried. */
export function PromptStep({
  brandId,
  prompts,
  country,
  platforms,
  limit,
  monthly,
  picked,
  onPick,
  source,
  onSource,
  onAdded,
  onPage,
  fresh,
}: {
  brandId: string;
  prompts: SimulationPrompt[];
  /** The brand's own country; null when it isn't known. */
  country: string | null;
  platforms: string[];
  limit: number;
  /** The limit is what is left of the month, not a simulation's. */
  monthly: boolean;
  picked: ReadonlySet<string>;
  onPick: (ids: Iterable<string>) => void;
  source: PromptSource;
  onSource: (source: PromptSource) => void;
  /** Prompts were added: the set-up is read again. */
  onAdded: () => void;
  /** Starts from a page instead. */
  onPage: () => void;
  /** Prompts just tracked for a page, first of all. */
  fresh: readonly string[];
}) {
  const t = useTranslations('simulation');
  const format = useFormatter();
  const locale = useLocale();
  const [topics, setTopics] = useState<string[]>([]);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [doneFilter, setDoneFilter] = useState<DoneFilter>('all');
  const [rows, setRows] = useState(ROWS);
  // What is ticked on opening the whole list comes first, so it isn't lost in it.
  const [first, setFirst] = useState(picked);
  /** The prompts just added, first of all. */
  const [added, setAdded] = useState<ReadonlySet<string>>(() => new Set(fresh));

  const choices = useMemo(() => {
    const byId = new Map<string, { id: string; name: string; count: number }>();
    for (const { topic, main } of prompts) {
      if (!topic || !main) continue;
      const known = byId.get(topic.id);
      if (known) known.count += 1;
      else byId.set(topic.id, { ...topic, count: 1 });
    }
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [prompts]);
  /** The prompts tracked in more than one country, and whether the list has more than one. */
  const several = useMemo(
    () => new Set(prompts.flatMap((p) => (p.main ? [] : [p.promptId]))),
    [prompts],
  );
  const mixed = useMemo(() => new Set(prompts.map((p) => p.region)).size > 1, [prompts]);
  const nameOf = (region: string) =>
    region ? regionLabel(region, locale) : t('results.noCountry');
  const texts = useMemo(() => prompts.map((p) => p.text), [prompts]);
  const found = useMemo(
    () =>
      source === 'own'
        ? filterPrompts(prompts, filters, platforms).sort(
            (a, b) =>
              Number(added.has(b.promptId)) - Number(added.has(a.promptId)) ||
              Number(first.has(b.id)) - Number(first.has(a.id)) ||
              askedFirst(a, b),
          )
        : sourcePrompts(source, prompts, platforms, topics),
    [source, prompts, filters, platforms, topics, first, added],
  );

  const listed = byDone(found, doneFilter);
  const once = oncePerPrompt(listed).filter((p) => hasAnswers(p, platforms));
  const groups = byPrompt(listed);
  const twice = found.filter((p) => p.main && several.has(p.promptId));
  const full = picked.size >= limit;
  const distinct = countPrompts(picked);
  const before = prompts.filter((p) => p.done && picked.has(p.id)).length;
  // Those a ready list ticks.
  const readable = found.filter((p) => p.main && !p.done && hasAnswers(p, platforms)).length;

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
      <OwnQuestions
        brandId={brandId}
        tracked={texts}
        note={t('questions.noteAnswers')}
        done={(ids) => t('questions.added', { count: ids.length })}
        onAdded={({ ids }) => {
          if (ids.length) {
            setAdded((was) => new Set([...was, ...ids]));
            // What is picked stays; the whole list shows them.
            setFirst(picked);
            setFilters(NO_FILTERS);
            setDoneFilter('all');
            setRows(ROWS);
            onSource('own');
          }
          onAdded();
        }}
      />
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
        <StartFromPage onOpen={onPage} />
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
        text={t(monthly ? 'prompts.pickedMonth' : 'prompts.picked', { count: picked.size, limit })}
        note={
          [
            source !== 'own' &&
              full &&
              readable > limit &&
              t('prompts.first', { count: limit, total: readable }),
            before > 0 && t('prompts.again', { count: before }),
            distinct < picked.size &&
              t('prompts.countries.uses', { prompts: distinct, count: picked.size }),
          ]
            .filter(Boolean)
            .join(' ') || null
        }
      >
        <Button
          variant="outline"
          size="sm"
          disabled={full || once.every((p) => picked.has(p.id))}
          onClick={() => onPick(fillWith(picked, listed, platforms, limit))}
        >
          {once.length > limit ? t('prompts.fill', { limit }) : t('prompts.all')}
        </Button>
        <Button variant="outline" size="sm" disabled={!picked.size} onClick={() => onPick([])}>
          {t('prompts.clear')}
        </Button>
      </PickedBar>
      {twice.length > 0 && (
        <p className="text-[13px] text-muted-foreground">
          {country && twice.every((p) => p.region === country)
            ? t('prompts.countries.home', { country: nameOf(country) })
            : t('prompts.countries.first')}{' '}
          {t('prompts.countries.counts')}
        </p>
      )}
      {prompts.some((p) => p.basis) && (
        <p className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
          {t('basis.first')}
          <InfoTip label={t('basis.filter')} text={t('basis.about')} />
        </p>
      )}
      {listed.length ? (
        <ul className="@container divide-y">
          {groups.slice(0, rows).map((of) => {
            const [p] = of;
            const own = several.has(p.promptId);
            const topic = p.topic && (
              <span className="max-w-full rounded-full border px-2 py-0.5 text-xs break-words">
                <bdi>{p.topic.name}</bdi>
              </span>
            );
            const box = (one: SimulationPrompt) => (
              <Checkbox
                className="mt-0.5"
                checked={picked.has(one.id)}
                disabled={!picked.has(one.id) && (full || !canPick(one))}
                onCheckedChange={() => toggle(one.id)}
              />
            );
            if (own) {
              return (
                <li key={p.promptId} className="py-2.5">
                  <fieldset className="min-w-0">
                    <legend className="sr-only">
                      {t('prompts.countries.label', { prompt: p.text })}
                    </legend>
                    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                      <p className="min-w-0 flex-[1_1_14rem] break-words" aria-hidden>
                        <bdi>{p.text}</bdi>
                      </p>
                      {topic}
                    </div>
                    <BasisLine basis={p.basis} />
                    {of.map((one) => (
                      <label key={one.id} className="flex cursor-pointer items-start gap-3 pt-2">
                        {box(one)}
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-medium">
                            {nameOf(one.region)}
                            {one.main && isHome(one.region, country) && (
                              <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-normal text-muted-foreground">
                                {t('prompts.countries.main')}
                              </span>
                            )}
                          </span>
                          <State prompt={one} platforms={platforms} />
                        </span>
                      </label>
                    ))}
                  </fieldset>
                </li>
              );
            }
            return (
              <li key={p.promptId}>
                <label className="flex cursor-pointer items-start gap-3 py-2.5">
                  {box(p)}
                  {/* A wide list says how it stands in a column of its own. */}
                  <span className="grid min-w-0 flex-1 items-start gap-x-3 @md:grid-cols-[minmax(0,1fr)_auto] @3xl:grid-cols-[minmax(0,1fr)_15rem_11rem]">
                    <span className="min-w-0">
                      <span className="block break-words">
                        <bdi>{p.text}</bdi>
                      </span>
                      <BasisLine basis={p.basis} />
                      {mixed && (
                        <span className="block text-[13px] text-muted-foreground">
                          {nameOf(p.region)}
                        </span>
                      )}
                    </span>
                    <span className="min-w-0 @md:col-start-1 @3xl:col-start-2">
                      <State prompt={p} platforms={platforms} />
                    </span>
                    {topic && (
                      <span className="mt-1 flex min-w-0 @md:col-start-2 @md:row-start-1 @md:mt-0 @md:max-w-44 @md:justify-end @3xl:col-start-3">
                        {topic}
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
      {groups.length > rows && (
        <Button variant="outline" size="sm" onClick={() => setRows((n) => n + ROWS)}>
          {t('prompts.more')}
        </Button>
      )}
    </>
  );
}

/** How a prompt stands in one country, and whether it was simulated there. */
function State({ prompt, platforms }: { prompt: SimulationPrompt; platforms: string[] }) {
  const t = useTranslations('simulation');
  const format = useFormatter();
  const line = standingLine(prompt, platforms);
  if (!canPick(prompt))
    return (
      <span className="mt-1 inline-block rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
        {t('questions.waiting')}
      </span>
    );
  return (
    <>
      <span className="block text-[13px] text-muted-foreground">
        {line.key === 'missedSome'
          ? t('standing.missedSome', { count: line.count, total: line.total })
          : t(`standing.${line.key}`)}
      </span>
      <span
        className={cn(
          'flex items-center gap-1 text-[13px]',
          prompt.done ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground',
        )}
      >
        {prompt.done && <Check className="size-3.5 shrink-0" aria-hidden />}
        {prompt.done
          ? t('prompts.doneOn', {
              date: format.dateTime(new Date(prompt.done), {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              }),
            })
          : t('prompts.show.notDone')}
      </span>
    </>
  );
}
