'use client';

import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  RESULT_VIEWS,
  sortPersonas,
  sortPrompts,
  sortTopics,
  type PersonaSummary,
  type PromptSort,
  type ResultPlace,
  type ResultStage,
  type TopicResult,
  type TopicSummary,
} from '@/lib/simulation/results';
import type { BasisById } from '@/lib/simulation/basis';
import { Choice } from './_choice';
import type { Changes } from './_compare';
import { ResultCard } from './_result-parts';
import { PagesView } from './_results-pages';
import { PersonasView } from './_results-personas';
import { PromptsView } from './_results-prompts';
import { TopicsView } from './_results-topics';

const SORTS: PromptSort[] = ['weakest', 'strongest', 'name'];
const LAYOUTS = ['table', 'detailed'] as const;
/** Prompts up to this many open in detail. */
const FEW = 10;
/** Lines on the summary; the others are a press away. */
const LINES = { table: 5, detailed: 2, topics: 5, personas: 5, pages: 1 };
const SEARCH = {
  prompts: 'filters.search',
  pages: 'filters.search',
  topics: 'results.searchTopics',
  personas: 'personas.search',
} as const;

function Pick<T extends string>({
  label,
  value,
  items,
  onPick,
}: {
  label: string;
  value: T;
  items: { value: T; label: string }[];
  onPick: (value: T) => void;
}) {
  return (
    <Select items={items} value={value} onValueChange={(next) => next && onPick(next)}>
      <SelectTrigger className="pe-3" aria-label={label}>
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
  );
}

/**
 * How many agents came out with the brand, by prompt, topic, persona or page.
 * On the summary it is cut short; `place.all` is the same whole, with a search.
 */
export function ResultList({
  stage,
  place,
  onGo,
  topics,
  summaryOf,
  personas,
  platforms,
  changes,
  bases,
}: {
  stage: ResultStage;
  place: ResultPlace;
  onGo: (next: Partial<ResultPlace>) => void;
  topics: TopicResult[];
  summaryOf: (id: string) => TopicSummary | undefined;
  personas: PersonaSummary[];
  platforms: string[];
  /** Against each prompt's result before, while they are compared. */
  changes?: Changes;
  bases?: BasisById;
}) {
  const t = useTranslations('simulation');
  const [search, setSearch] = useState('');
  const { view, sort, all } = place;
  const questions = topics.flatMap((g) => g.questions);
  const layout = place.layout ?? (questions.length > FEW ? 'table' : 'detailed');

  const words = all ? search.trim().toLocaleLowerCase() : '';
  const found = <T,>(list: T[], nameOf: (one: T) => string) =>
    words ? list.filter((one) => nameOf(one).toLocaleLowerCase().includes(words)) : list;
  const lists = {
    prompts: found(sortPrompts(questions, sort), (q) => `${q.text} ${q.topic?.name ?? ''}`),
    topics: found(sortTopics(topics, sort), (g) => g.topic?.name ?? t('results.noTopic')),
    personas: found(sortPersonas(personas, sort), (p) => p.name),
  };
  const total = lists[view === 'pages' ? 'prompts' : view].length;
  const lines = all ? total : LINES[view === 'prompts' ? layout : view];
  const shown = Math.min(lines, total);
  const open = (id: string) => onGo({ open: id });
  const hint = {
    prompts: 'results.tableHelp',
    topics: undefined,
    personas: 'results.personaHelp',
    pages: 'results.page.help',
  } as const;
  const help = hint[view];

  return (
    <ResultCard
      image={`simulation-${view}`}
      title={t(`results.${stage}.question`)}
      hint={help && t(help)}
    >
      <div className="mb-4 space-y-2" data-card-image="skip">
        <div className="flex flex-wrap items-center gap-2">
          <Pick
            label={t('results.views.label')}
            value={view}
            items={RESULT_VIEWS.map((value) => ({ value, label: t(`results.views.${value}`) }))}
            onPick={(next) => {
              setSearch('');
              onGo({ view: next });
            }}
          />
          <Pick
            label={t('results.sort.label')}
            value={sort}
            items={SORTS.map((value) => ({ value, label: t(`results.sort.${value}`) }))}
            onPick={(next) => onGo({ sort: next })}
          />
          {view === 'prompts' && (
            <div
              role="group"
              aria-label={t('results.layout.label')}
              className="ms-auto flex gap-1.5"
            >
              {LAYOUTS.map((id) => (
                <Choice
                  key={id}
                  on={id === layout}
                  onClick={() => onGo({ layout: id })}
                  className="px-2.5 py-1"
                >
                  {t(`results.layout.${id}`)}
                </Choice>
              ))}
            </div>
          )}
        </div>
        {all && (
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t(SEARCH[view])}
            aria-label={t(SEARCH[view])}
          />
        )}
      </div>
      {!total && <p className="text-muted-foreground">{t('results.noMatch')}</p>}
      {total > 0 && view === 'prompts' && (
        <PromptsView
          questions={lists.prompts.slice(0, lines)}
          layout={layout}
          platforms={platforms}
          onOpen={open}
          changes={changes}
          bases={bases}
        />
      )}
      {total > 0 && view === 'topics' && (
        <TopicsView
          topics={lists.topics.slice(0, lines)}
          summaryOf={summaryOf}
          platforms={platforms}
          onOpen={(id) => onGo({ topic: id })}
        />
      )}
      {total > 0 && view === 'personas' && (
        <PersonasView personas={lists.personas.slice(0, lines)} platforms={platforms} />
      )}
      {total > 0 && view === 'pages' && (
        <PagesView questions={lists.prompts.slice(0, lines)} platforms={platforms} onOpen={open} />
      )}
      {shown < total && (
        <div
          className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t pt-4"
          data-card-image="skip"
        >
          <p className="text-muted-foreground">{t('results.showing', { count: shown, total })}</p>
          <Button variant="outline" size="sm" onClick={() => onGo({ all: true })}>
            {t('results.seeAll')}
          </Button>
        </div>
      )}
    </ResultCard>
  );
}

/** Where the whole list is, and the way back from it. */
export function AllHeading({ onBack }: { onBack: () => void }) {
  const t = useTranslations('simulation');
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="outline" size="sm" onClick={onBack}>
        <ArrowLeft className="rtl:rotate-180" aria-hidden />
        {t('steps.back')}
      </Button>
      <h2 className="text-base font-medium">{t('results.allOf')}</h2>
    </div>
  );
}
