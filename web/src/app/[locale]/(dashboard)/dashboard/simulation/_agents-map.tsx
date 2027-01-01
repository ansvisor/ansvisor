'use client';

import type { ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import {
  askedOf,
  comparedOn,
  mapOf,
  type AgentCompany,
  type AgentResult,
  type AgentStep,
  type FactKey,
} from '@/lib/simulation/agent-results';
import { conditionsText, factText, unmetText } from '@/lib/simulation/agent-words';
import { cn } from '@/lib/utils';
import { useBehaviourWords, useFactLabel, useName, useNumbers } from './_agents-result-cards';
import { Choice } from './_choice';
import { Chip, ResultCard } from './_result-parts';

type MapText = ReturnType<typeof useTranslations<'simulation.aiAgents.results'>>;

/** A step's words: the first two are the same for a task and a question. */
const worded = (kind: AgentResult['kind'], step: AgentStep) =>
  (step === 'search' || step === 'page' ? `both.${step}` : `${kind}.${step}`) as 'both.search';
const stepName = (t: MapText, { kind }: AgentResult, step: AgentStep) =>
  t(`map.steps.${worded(kind, step)}`);
const lostText = (t: MapText, { kind }: AgentResult, step: AgentStep, count: number) =>
  t(`way.lost.${worded(kind, step)}`, { count });

/**
 * The way from the task to the choice: who was left at each step, where the
 * brand lost the most, and one try of an agent from start to end.
 */
export function AgentMap({
  result,
  behaviour,
  onBehaviour,
  onSuggestions,
}: {
  result: AgentResult;
  /** '*' for every agent's tries. */
  behaviour: string;
  onBehaviour: (id: string) => void;
  onSuggestions: () => void;
}) {
  const t = useTranslations('simulation.aiAgents.results');
  const tAll = useTranslations('simulation');
  const format = useFormatter();
  const nameOf = useName();
  const words = useBehaviourWords(result);
  const { kind, task, behaviours } = result;
  // Another task may not have had this agent.
  const picked = behaviours.find((b) => b.id === behaviour) ?? null;
  const { tries, biggest, steps } = mapOf(result, picked?.id);
  const conditions = conditionsText(tAll, { number: (n) => format.number(n) }, task);

  return (
    <>
      <div className="space-y-1 rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10">
        <p className="text-base font-medium">
          {biggest
            ? t('map.headline', { step: stepName(t, result, biggest.step) })
            : t('map.noLoss')}
        </p>
        {biggest && <p>{lostText(t, result, biggest.step, biggest.lost)}</p>}
        <p className="break-words text-muted-foreground">
          <bdi>{[task.text, conditions].filter(Boolean).join(' · ')}</bdi>
        </p>
      </div>
      <ResultCard image="agents-map" title={t('map.title')} hint={t('map.help')}>
        <div className="@container space-y-4">
          <div role="group" aria-label={t('map.filter')} className="flex flex-wrap gap-2">
            <Choice on={!picked} onClick={() => onBehaviour('*')}>
              {t('map.all')}
            </Choice>
            {behaviours.map((b) => (
              <Choice key={b.id} on={picked?.id === b.id} onClick={() => onBehaviour(b.id)}>
                <bdi className="min-w-0 break-words">{words(b).name}</bdi>
              </Choice>
            ))}
          </div>
          <ol className="grid gap-3 @2xl:grid-cols-2 @5xl:grid-cols-4">
            {steps.map(({ step, lost, came, companies }, i) => {
              const most = biggest?.step === step;
              return (
                <li
                  key={step}
                  className={cn(
                    'flex min-w-0 flex-col gap-3 rounded-lg border p-3',
                    most &&
                      'border-red-600 ring-1 ring-red-600 dark:border-red-500 dark:ring-red-500',
                  )}
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-medium">
                        {format.number(i + 1)}. {stepName(t, result, step)}
                      </h3>
                      {most && <Chip tone="bad">{t('map.most')}</Chip>}
                    </div>
                    <p className="text-[13px] text-muted-foreground">
                      {t(`map.ask.${worded(kind, step)}`)}
                    </p>
                  </div>
                  <ul className="space-y-2">
                    {companies.map(({ company, times }) => (
                      <li
                        key={company.id}
                        className={cn(
                          'space-y-1',
                          company.own ? 'font-semibold' : !times && 'text-muted-foreground',
                        )}
                      >
                        <span className="flex items-baseline justify-between gap-3">
                          <bdi className="min-w-0 break-words">{nameOf(company)}</bdi>
                          <span className="tabular-nums">{format.number(times)}</span>
                        </span>
                        <span
                          aria-hidden
                          className="block h-1.5 overflow-hidden rounded-full bg-muted"
                        >
                          <span
                            className={cn(
                              'block h-full rounded-full',
                              company.own
                                ? 'bg-emerald-600 dark:bg-emerald-500'
                                : 'bg-foreground/30',
                            )}
                            style={{ width: `${tries ? (100 * times) / tries : 0}%` }}
                          />
                        </span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-auto space-y-2 border-t pt-2.5 text-[13px]">
                    {!came ? (
                      <p className="text-muted-foreground">{t('map.notHere')}</p>
                    ) : lost > 0 ? (
                      <>
                        <p>{lostText(t, result, step, lost)}</p>
                        {most && (
                          <Button
                            variant="outline"
                            size="sm"
                            data-card-image="skip"
                            className="h-auto min-h-8 whitespace-normal"
                            onClick={onSuggestions}
                          >
                            {t('suggestions.see')}
                          </Button>
                        )}
                      </>
                    ) : (
                      <p className="text-emerald-700 dark:text-emerald-400">{t('map.none')}</p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
          <p className="text-[13px] text-muted-foreground">{t(`map.end.${kind}`)}</p>
        </div>
      </ResultCard>
      {picked ? (
        <OneTry result={result} behaviour={picked} />
      ) : (
        result.examples && (
          <div className="rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10">
            <p className="font-medium">{t('map.try.title')}</p>
            <p className="text-muted-foreground">{t('map.try.pick')}</p>
          </div>
        )
      )}
      {kind === 'inform' && !picked && <AfterCard result={result} />}
    </>
  );
}

/** For a question: what can follow its answer, and where each can be seen. */
function AfterCard({ result: { own, outcome } }: { result: AgentResult }) {
  const t = useTranslations('simulation.aiAgents.results');
  const names = own ? outcome?.names?.[own] : null;
  const steps = [
    [
      t('map.after.sees'),
      t('by', { count: (names?.recommended ?? 0) + (names?.named ?? 0), tries: outcome!.tries }),
    ],
    [t('map.after.remembers'), t('map.after.remembersText')],
    [t('map.after.searches'), t('map.after.searchesText')],
    [t('map.after.visits'), t('map.after.visitsText')],
  ];
  return (
    <ResultCard image="agents-after" title={t('map.after.title')} hint={t('map.after.help')}>
      <div className="@container">
        <ol className="grid gap-3 @md:grid-cols-2 @3xl:grid-cols-4">
          {steps.map(([title, text]) => (
            <li key={title} className="rounded-lg border p-3">
              <p className="font-medium">{title}</p>
              <p className="text-[13px] text-muted-foreground">{text}</p>
            </li>
          ))}
        </ol>
      </div>
    </ResultCard>
  );
}

const DOTS = {
  plain: 'border-gold',
  bad: 'border-red-600 dark:border-red-500',
  good: 'border-emerald-600 dark:border-emerald-500',
};

/** One of the picked agent's tries, from the search to the choice. */
function OneTry({
  result,
  behaviour,
}: {
  result: AgentResult;
  behaviour: AgentResult['behaviours'][number];
}) {
  const t = useTranslations('simulation.aiAgents.results');
  const tAll = useTranslations('simulation');
  const numbers = useNumbers();
  const label = useFactLabel(result);
  const words = useBehaviourWords(result)(behaviour);
  const one = result.examples?.[behaviour.id];
  if (!one) return null;

  const { kind, companies, task } = result;
  const byId = new Map(companies.map((c) => [c.id, c]));
  const own = companies.find((c) => c.own);
  const facts = comparedOn(result);
  const said = (company: AgentCompany) =>
    facts.flatMap((fact: FactKey) => {
      const { text, missing } = factText(tAll, numbers, company, fact, task.currency);
      return missing ? [] : [`${label(fact)}: ${text}`];
    });
  /** Why a page it opened went no further. */
  const leftOut = (company: AgentCompany) => {
    if (kind === 'inform') return t('map.try.noAnswer');
    const unmet = company.own ? unmetText(tAll, numbers, result) : [];
    if (unmet.length) return [t('map.try.unfit'), ...unmet].join(' ');
    const silent = askedOf(result).filter((key) => (company.facts[key] ?? null) === null);
    return silent.length
      ? t('map.try.silent', { facts: silent.map(label).join(', ') })
      : t('map.try.unfit');
  };
  const chosen = one.chosen ? byId.get(one.chosen) : null;
  const ownName = own && one.names?.[own.id];

  const row = (key: string, tone: keyof typeof DOTS, title: string, ...texts: ReactNode[]) => (
    <li key={key} className="relative pb-4 ps-6 last:pb-0">
      <span
        aria-hidden
        className={cn(
          'absolute -start-[7px] top-1 size-3 rounded-full border-[3px] bg-card',
          DOTS[tone],
        )}
      />
      <p className="font-medium break-words">{title}</p>
      {texts.filter(Boolean).map((text, i) => (
        <p key={i} className="break-words text-muted-foreground">
          {text}
        </p>
      ))}
    </li>
  );

  return (
    <ResultCard image="agents-try" title={t('map.try.title')} hint={t('map.try.help')}>
      <p className="mb-4 break-words text-muted-foreground">
        <bdi className="font-medium text-foreground">{words.name}</bdi> · <bdi>{words.hint}</bdi>
      </p>
      <ol className="ms-1.5 border-s-2">
        {row(
          'search',
          'plain',
          t('map.try.searched'),
          <bdi>{result.queries.map((q) => `“${q}”`).join(' · ')}</bdi>,
        )}
        {one.opened.flatMap((id) => {
          const company = byId.get(id);
          if (!company) return [];
          const out = !one.passed.includes(id);
          return row(
            id,
            out && company.own ? 'bad' : 'plain',
            company.own ? t('map.try.openedOwn') : t('map.try.opened', { name: company.name }),
            said(company).join(' · '),
            out && leftOut(company),
          );
        })}
        {own &&
          !one.opened.includes(own.id) &&
          row(
            'own',
            'bad',
            t('map.try.notOpened'),
            own.state
              ? t(`state.${own.state}`)
              : t(one.found.includes(own.id) ? 'map.try.below' : 'map.try.notFound'),
          )}
        {chosen
          ? row(
              'choice',
              'good',
              chosen.own
                ? t(`map.try.${kind}.own`)
                : t(`map.try.${kind}.other`, { name: chosen.name }),
              t(behaviour.decides === 'first' ? 'map.try.first' : 'map.try.best'),
              ownName && t(`map.try.names.${ownName}`),
            )
          : row('choice', 'bad', t(`map.try.${kind}.nobody`), t(`map.try.${kind}.nobodyWhy`))}
      </ol>
      <p className="mt-4 text-[13px] text-muted-foreground">{t(`map.end.${kind}`)}</p>
    </ResultCard>
  );
}
