'use client';

import { useState } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { FileText, ListChecks, Tags, UsersRound } from 'lucide-react';
import { CardImageScope } from '@/components/card-image';
import { InfoTip } from '@/components/settings/info-tip';
import { Button } from '@/components/ui/button';
import { GOLD_SELECTED } from '@/components/ui/selected';
import { getSimulationComparison } from '@/lib/actions/simulation';
import { regionLabel } from '@/lib/region';
import {
  groupResults,
  inCountry,
  RESULT_STAGES,
  RESULT_VIEWS,
  type Comparison,
  type ResultPlace,
  type ResultView,
  type SimulationResults,
  type StageSummary,
  triedIn,
} from '@/lib/simulation/results';
import { orderPlatforms } from '@/lib/simulation/setup';
import { countriesOf } from '@/lib/simulation/unit';
import { headlineDetail, headlineText, readByText } from '@/lib/simulation/words';
import { cn } from '@/lib/utils';
import {
  AnswerPathView,
  pathAsk,
  UnnamedPrompts,
  useAnswerPath,
  useMissedText,
} from './_answer-path';
import { hasPath, missedOn } from '@/lib/simulation/answer-path';
import { PromptPicker } from './_prompt-picker';
import { Choice } from './_choice';
import { DownloadAll } from './_download';
import { CompareSummary, useChanges } from './_compare';
import { JobsCard } from './_jobs';
import { PredictionView } from './_prediction';
import { Untested } from './_result-parts';
import { PagesView } from './_results-pages';
import { PersonasView } from './_results-personas';
import { PromptsView } from './_results-prompts';
import { TopicsView, TopicView } from './_results-topics';

const ICONS: Record<ResultView, typeof FileText> = {
  prompts: ListChecks,
  topics: Tags,
  personas: UsersRound,
  pages: FileText,
};

/** The latest run's results, in four views: one stage at a time, then one topic or prompt in detail. */
export function ResultsView({
  brandId,
  results: all,
  place,
  onPlace,
  onTry,
  onMap,
}: {
  brandId: string;
  results: SimulationResults;
  place: ResultPlace;
  onPlace: (place: ResultPlace) => void;
  /** Goes on to "what if" for one result. */
  onTry: (id: string) => void;
  /** Opens a prompt's journey map. */
  onMap: (promptId: string) => void;
}) {
  const t = useTranslations('simulation.results');
  const format = useFormatter();
  const locale = useLocale();
  const tCompare = useTranslations('simulation.compare');
  const [compared, setCompared] = useState<Comparison | 'reading' | 'failed' | null>(null);
  const { run } = all;
  // One country at a time: their answers are never averaged together.
  const countries = countriesOf(all.rows);
  const region =
    place.region !== null && countries.includes(place.region) ? place.region : countries[0];
  const results = inCountry(all, region);
  const { rows } = results;
  const nameOf = (id: string) => (id ? regionLabel(id, locale) : t('noCountry'));
  const opened = all.rows.find((r) => r.id === place.open);
  // Read once for the prompt's result and for its way into the answers.
  const pathKey = place.path ?? opened?.promptKey;
  const pathRows = all.rows.filter((r) => r.promptKey === pathKey);
  const path = useAnswerPath(brandId, pathAsk(pathRows));
  const missedText = useMissedText();
  // A run finished since is not what was compared.
  const comparison =
    compared && typeof compared === 'object' && compared.runId === run?.id ? compared : null;
  const compare = async () => {
    if (comparison) return setCompared(null);
    setCompared('reading');
    onPlace({ ...place, view: 'prompts' });
    try {
      setCompared((await getSimulationComparison(brandId)) ?? 'failed');
    } catch {
      setCompared('failed');
    }
  };
  const stages = RESULT_STAGES.filter((stage) => rows.some((r) => r.stage === stage));
  // A newer run may have no row of the stage picked before.
  const stage = place.stage && stages.includes(place.stage) ? place.stage : stages[0];
  const shown = rows.filter((r) => r.stage === stage);
  const changes = useChanges(comparison, shown);
  const go = (next: Partial<ResultPlace>) => onPlace({ ...place, ...next });

  if (!run || !stage) return <p className="text-sm text-muted-foreground">{t('none')}</p>;

  const day = (value: string) =>
    format.dateTime(new Date(`${value}T00:00:00Z`), {
      day: 'numeric',
      // Not the short one: it ends in a dot in some languages, and so does the sentence.
      month: 'long',
      timeZone: 'UTC',
    });
  const days = t('days', { from: day(run.fromDay), to: day(run.toDay) });

  if (place.path && pathRows.length) {
    return (
      <AnswerPathView
        brandId={brandId}
        picker={
          <PromptPicker
            prompts={triedIn(all.rows)}
            id={pathRows[0].id}
            onPick={(id) => {
              const next = all.rows.find((r) => r.id === id)!;
              go({
                path: next.promptKey,
                region: next.region,
                stage: next.stage,
                open: place.open && id,
              });
            }}
            platforms={false}
          />
        }
        lead={hasPath(pathRows) ? missedText(missedOn(pathRows)) : null}
        read={path}
        onMap={() => onMap(place.path!)}
        onBack={() => go({ path: null })}
      />
    );
  }
  if (opened) {
    return (
      <PredictionView
        brandId={brandId}
        row={opened}
        rows={all.rows}
        onOpen={(open) => {
          const { stage, region } = all.rows.find((r) => r.id === open)!;
          go({ open, stage, region });
        }}
        onBack={() => go({ open: null })}
        onTry={() => onTry(opened.id)}
        path={path}
        onPath={() => go({ path: opened.promptKey })}
      />
    );
  }

  const platforms = orderPlatforms([...new Set(shown.map((r) => r.platform))]);
  const topics = groupResults(shown);
  const topicOf = (id: string) =>
    results.topics.find((topic) => topic.stage === stage && (topic.topicId ?? '') === id);
  const topic = topics.find((g) => (g.topic?.id ?? '') === place.topic);
  const summary = topic && topicOf(place.topic!);
  const open = (id: string) => go({ open: id });
  const headline = results.stages.find((one) => one.stage === stage);
  const count = (id: (typeof stages)[number]) =>
    new Set(rows.filter((r) => r.stage === id).map((r) => r.promptKey)).size;

  return (
    // A picture leaves the page, so it says what it is too.
    <CardImageScope
      range={[countries.length > 1 && nameOf(region), `${days} ${t('notForecast')}`]
        .filter(Boolean)
        .join(' · ')}
    >
      <div className="space-y-4">
        {topic && summary ? (
          <TopicView
            stage={stage}
            topic={topic}
            summary={summary}
            platforms={platforms}
            onOpen={open}
            onBack={() => go({ topic: null })}
          />
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Untested text={days} />
              <div className="flex flex-wrap gap-2">
                {run.before && (
                  <Button
                    variant="outline"
                    disabled={compared === 'reading'}
                    aria-pressed={Boolean(comparison)}
                    onClick={compare}
                  >
                    {tCompare(comparison ? 'stop' : 'start')}
                  </Button>
                )}
                <DownloadAll brandId={brandId} results={all} days={days} />
              </div>
            </div>
            {Boolean(run.empty?.length) && (
              <div className="rounded-xl bg-card px-4 py-3 text-sm ring-1 ring-foreground/10">
                <p className="font-medium">{t('empty', { count: run.empty!.length })}</p>
                <ul className="mt-1 space-y-0.5 text-muted-foreground">
                  {run.empty!.map(({ text, regions }) => (
                    <li key={`${text}@${regions}`} className="break-words">
                      <bdi>{text}</bdi>
                      {regions.map((id) => ` · ${nameOf(id)}`)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {countries.length > 1 && (
              <div
                role="group"
                aria-label={t('countryLabel')}
                className="flex flex-wrap items-center gap-2"
              >
                {countries.map((id) => (
                  <Choice
                    key={id}
                    on={id === region}
                    onClick={() => go({ region: id, topic: null })}
                    className={cn('py-1.5', id !== region && 'bg-card')}
                  >
                    {nameOf(id)}
                    <span className="tabular-nums opacity-70">
                      {format.number(
                        new Set(all.rows.flatMap((r) => (r.region === id ? [r.promptKey] : [])))
                          .size,
                      )}
                    </span>
                  </Choice>
                ))}
                <InfoTip label={t('countryLabel')} text={t('countryHelp')} />
              </div>
            )}
            {compared === 'failed' && (
              <p role="alert" className="text-sm">
                {t('loadFailed')}
              </p>
            )}
            <div
              role="group"
              aria-label={t('views.label')}
              className="grid grid-cols-2 gap-2 lg:grid-cols-4"
            >
              {RESULT_VIEWS.map((id) => {
                const Icon = ICONS[id];
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={id === place.view}
                    onClick={() => go({ view: id })}
                    className={cn(
                      'flex min-w-0 cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5 text-start text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                      id === place.view
                        ? cn('border-transparent', GOLD_SELECTED)
                        : 'bg-card hover:bg-muted',
                    )}
                  >
                    <Icon className="mt-0.5 hidden size-4 shrink-0 sm:block" aria-hidden />
                    <span className="min-w-0">
                      <span className="block font-medium break-words">{t(`views.${id}`)}</span>
                      <span className="block text-[13px] break-words opacity-75">
                        {t(`views.${id}Hint`)}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {stages.map((id) => (
                <Choice
                  key={id}
                  on={id === stage}
                  onClick={() => go({ stage: id })}
                  className={cn('py-1.5', id !== stage && 'bg-card')}
                >
                  {t(`stages.${id}`)}
                  <span className="tabular-nums opacity-70">{format.number(count(id))}</span>
                </Choice>
              ))}
              <InfoTip label={t('stageHelpLabel')} text={t('stageHelp')} />
            </div>
            {headline && <Headline summary={headline} />}
            <JobsCard rows={shown} onOpen={open} />
            <UnnamedPrompts
              key={`unnamed-${region}-${stage}`}
              rows={shown}
              onOpen={(key) => go({ path: key })}
            />
            {place.view === 'prompts' && comparison && (
              <CompareSummary comparison={comparison} rows={shown} />
            )}
            {place.view === 'prompts' && (
              <PromptsView
                stage={stage}
                questions={topics.flatMap((g) => g.questions)}
                platforms={platforms}
                onOpen={open}
                changes={changes}
              />
            )}
            {place.view === 'topics' && (
              <TopicsView
                stage={stage}
                topics={topics}
                summaryOf={topicOf}
                platforms={platforms}
                onOpen={(id) => go({ topic: id })}
              />
            )}
            {place.view === 'personas' && (
              <PersonasView
                stage={stage}
                personas={results.personas.filter((p) => p.stage === stage)}
                platforms={platforms}
              />
            )}
            {place.view === 'pages' && (
              <PagesView
                key={`${region}-${stage}`}
                questions={topics.flatMap((g) => g.questions)}
                platforms={platforms}
                onOpen={open}
              />
            )}
          </>
        )}
      </div>
    </CardImageScope>
  );
}

/** What the stage comes to, in counts: percentages stay in the tables. */
function Headline({ summary }: { summary: StageSummary }) {
  const t = useTranslations('simulation');
  const format = useFormatter();
  const number = (n: number) => format.number(n);
  return (
    <div className="space-y-0.5 text-sm">
      <p className="text-muted-foreground">{readByText(t, summary)}</p>
      <p className="flex items-center gap-1.5 text-base font-medium">
        <span>{headlineText(t, summary, number)}</span>
        <InfoTip label={t(`results.${summary.stage}.question`)} text={t('results.headlineHelp')} />
      </p>
      <p className="break-words text-muted-foreground">{headlineDetail(t, summary, number)}</p>
    </div>
  );
}
