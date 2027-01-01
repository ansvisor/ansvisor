'use client';

import { useEffect, useState, useTransition, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { InfoTip } from '@/components/settings/info-tip';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { platformLabel } from '@/config/platform-labels';
import { useUserRole } from '@/hooks/use-user-role';
import { startQuickSimulation, type StartFailure } from '@/lib/actions/simulation';
import {
  getJourney,
  getJourneyPrompts,
  type JourneyPrompt,
} from '@/lib/actions/simulation-journey';
import { sourcesText } from '@/lib/simulation/answer-path-file';
import {
  countOf,
  FILTERS,
  isKnown,
  passes,
  STAGE_OF,
  stateOf,
  STEPS,
  type Journey,
  type JourneyFilter,
  type JourneyQuestion,
} from '@/lib/simulation/journey';
import { journeyWorkbook, stateText } from '@/lib/simulation/journey-file';
import {
  CUSTOMERS,
  defaultPlatforms,
  hasAnswers,
  orderPlatforms,
  type SimulationChoice,
  type SimulationSetup,
} from '@/lib/simulation/setup';
import { unitId } from '@/lib/simulation/unit';
import { cn } from '@/lib/utils';
import { isStopped } from '@/lib/simulation/access';
import {
  AnswerPathView,
  STATE_TONES,
  useAnswerPath,
  useMissedText,
  type PathAsk,
} from './_answer-path';
import { AllowanceLine, useShortText } from './_allowance';
import { AskForMoreButton } from './_ask-for-more';
import { BuyPacks, usePackOffer, type Buying } from './_packs';
import { forgetPlace, placeOf } from './_resume';
import { Choice } from './_choice';
import { FileMenu, useSimulationFiles } from './_files';
import { JourneyPanel } from './_journey-panel';
import { PromptPicker } from './_prompt-picker';
import { Chip, ResultCard, shortName } from './_result-parts';
import { useTrackQuestions } from './_track-questions';

/** The part of the map's question the path screen asks about. */
const askOf = ({ prompt, platforms }: JourneyQuestion, region: string): PathAsk => ({
  promptId: prompt!.id,
  region,
  platforms: platforms.map((p) => p.id),
  gone: [],
  read: [],
});

/**
 * A tracked prompt and what people ask after it, in three steps: where the
 * brand is in the answers, and where the agents would choose it.
 */
export function JourneyView({
  brandId,
  picked,
  onPick,
  setup,
  live,
  onStarted,
}: {
  brandId: string;
  /** The prompt, in a country, it starts from; null for the first. */
  picked: string | null;
  onPick: (promptId: string) => void;
  /** Null for whoever can't start a run. */
  setup: SimulationSetup | null;
  /** A run is under way. */
  live: boolean;
  onStarted: (runId: string) => void;
}) {
  const t = useTranslations('simulation.journey');
  const tPage = useTranslations('simulation');
  const [prompts, setPrompts] = useState<JourneyPrompt[] | 'failed' | null>(null);
  const [read, setRead] = useState<{ id: string; journey: Journey | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const list = Array.isArray(prompts) ? prompts : [];
  const id = (list.find((p) => p.id === picked) ?? list[0])?.id ?? null;

  useEffect(() => {
    let current = true;
    getJourneyPrompts(brandId)
      .catch(() => 'failed' as const)
      .then((all) => {
        if (current) setPrompts(all);
      });
    return () => {
      current = false;
    };
  }, [brandId, attempt]);
  useEffect(() => {
    if (!id) return;
    let current = true;
    getJourney(brandId, id)
      .catch(() => null)
      .then((journey) => {
        if (current) setRead({ id, journey });
      });
    return () => {
      current = false;
    };
  }, [brandId, id, attempt]);

  if (prompts === null) return <Skeleton className="h-96 w-full rounded-xl" />;
  if (prompts !== 'failed' && !id) {
    return <p className="text-sm text-muted-foreground">{tPage('noPrompts')}</p>;
  }
  const journey = read?.id === id ? read?.journey : undefined;
  const picker = id && (
    <PromptPicker
      prompts={list.map((p) => ({
        key: p.id,
        promptId: p.promptId,
        region: p.region,
        text: p.text,
        topic: p.topic,
        regions: p.regions,
        tags: [],
        platforms: { any: p.id },
      }))}
      id={id}
      onPick={onPick}
      platforms={false}
    />
  );
  if (prompts === 'failed' || journey === null) {
    return (
      <div className="space-y-4">
        {picker}
        <div
          role="alert"
          className="space-y-3 rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10"
        >
          <p>{t('failed')}</p>
          <Button
            variant="outline"
            onClick={() => {
              setPrompts(null);
              setRead(null);
              setAttempt((n) => n + 1);
            }}
          >
            {tPage('retry')}
          </Button>
        </div>
      </div>
    );
  }
  if (!journey) {
    return (
      <div className="space-y-4">
        {picker}
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    );
  }
  return (
    <JourneyMap
      key={id}
      promptId={id}
      brandId={brandId}
      journey={journey}
      picker={picker}
      setup={setup}
      live={live}
      onStarted={onStarted}
      onTracked={(text, how) =>
        setRead((was) => {
          if (!was?.journey) return was;
          const questions = was.journey.questions.map((q) =>
            q.text === text
              ? { ...q, standing: { answers: 0, present: 0, rival: null, fresh: how } }
              : q,
          );
          return { ...was, journey: { ...was.journey, questions } };
        })
      }
    />
  );
}

function JourneyMap({
  promptId,
  brandId,
  journey,
  picker,
  setup,
  live,
  onStarted,
  onTracked,
}: {
  promptId: string | null;
  brandId: string;
  journey: Journey;
  picker: ReactNode;
  setup: SimulationSetup | null;
  live: boolean;
  onStarted: (runId: string) => void;
  onTracked: (text: string, how: 'tracked' | 'waiting') => void;
}) {
  const t = useTranslations('simulation.journey');
  const tPage = useTranslations('simulation');
  const tPath = useTranslations('simulation.answerPath');
  const tFailure = useTranslations('apiFailure');
  const tActions = useTranslations('readOnly.actions');
  const format = useFormatter();
  const { guard } = useUpgradeGate();
  const { canManage } = useUserRole();
  const files = useSimulationFiles(brandId);
  const missedText = useMissedText();
  const shortText = useShortText(setup?.allowance);
  const { questions, standing, behind } = journey;

  const [filter, setFilter] = useState<JourneyFilter>('all');
  const [ticked, setTicked] = useState<ReadonlySet<string>>(
    // Back from buying packs: what was ticked still is.
    () => new Set(placeOf(brandId, 'people')?.ticked),
  );
  useEffect(forgetPlace, []);
  const offer = usePackOffer();
  const [opened, setOpened] = useState<number | null>(null);
  /** The questions to confirm before a run. */
  const [asking, setAsking] = useState<JourneyQuestion[] | null>(null);
  const [planned, setPlanned] = useState<JourneyQuestion | null>(null);
  const [failure, setFailure] = useState<StartFailure | null>(null);
  const [starting, start] = useTransition();
  const path = useAnswerPath(brandId, planned && askOf(planned, journey.region));
  const { track, adding, dialog } = useTrackQuestions(
    brandId,
    journey.topic?.name,
    journey.region,
    onTracked,
  );

  const kept = setup?.chosen?.platforms.filter((p) => setup.platforms.includes(p)) ?? [];
  const platforms = kept.length ? kept : defaultPlatforms(setup?.platforms ?? []);
  /** The question in the map's own country. */
  const unitOf = (promptId = '') => unitId(promptId, journey.region);
  /** Tracked there, with answers on the platforms a run reads. */
  const canRun = ({ prompt }: JourneyQuestion) => {
    const tracked = setup?.prompts.find((p) => p.id === unitOf(prompt?.id));
    return Boolean(tracked && hasAnswers(tracked, platforms));
  };
  const canTrack = (q: JourneyQuestion) => canManage && stateOf(q) === 'untracked';
  const chosen = questions.filter((q) => ticked.has(q.text));
  const toRun = chosen.filter(canRun);
  const toTrack = chosen.filter(canTrack);
  const pickable = questions.filter((q) => passes(q, filter) && (canRun(q) || canTrack(q)));
  const allTicked = pickable.length > 0 && pickable.every((q) => ticked.has(q.text));

  const run = guard(
    (list: JourneyQuestion[]) => {
      const choice: SimulationChoice = {
        prompts: list.map((q) => unitOf(q.prompt!.id)),
        platforms,
        customers: CUSTOMERS,
        personasOff: setup?.chosen?.personasOff ?? [],
      };
      setFailure(null);
      start(async () => {
        const result = await startQuickSimulation(brandId, choice).catch(
          () => ({ ok: false, failure: 'failed' }) as const,
        );
        if (!result.ok) return setFailure(result.failure);
        setAsking(null);
        setTicked(new Set());
        onStarted(result.runId);
      });
    },
    { action: tActions('startSimulation') },
  );
  const ask = (list: JourneyQuestion[]) => {
    setFailure(null);
    setOpened(null);
    setAsking(list);
  };

  if (planned) {
    const absent = orderPlatforms(planned.platforms.filter((p) => !p.named).map((p) => p.id));
    return (
      <AnswerPathView
        brandId={brandId}
        picker={
          <p className="rounded-xl bg-card p-4 text-sm font-medium break-words ring-1 ring-foreground/10">
            <bdi>{planned.text}</bdi>
          </p>
        }
        lead={
          absent.length
            ? missedText({ absent, passing: [] })
            : t('planFew', { present: planned.standing!.present, total: planned.standing!.answers })
        }
        read={path}
        onBack={() => setPlanned(null)}
      />
    );
  }

  /** Why what is to be confirmed can't start; null when it can. */
  const short = asking && shortText(asking.length);
  const buying: Buying = {
    brandId,
    from: 'people',
    keep: () => ({ page: 'map', mapped: promptId, ticked: [...ticked] }),
  };
  const count = countOf(questions);
  const known = count.strong + count.few + count.absent;
  const untracked = questions.filter((q) => stateOf(q) === 'untracked').length;
  const countsText = (of: ReturnType<typeof countOf>) =>
    (['strong', 'few', 'absent', 'unknown'] as const)
      .flatMap((key) => (of[key] ? [t(`counts.${key}`, { count: of[key] })] : []))
      .join(' · ');
  const failureText =
    failure === 'running' ||
    failure === 'invalid' ||
    failure === 'not_set_up' ||
    failure === 'limit' ||
    failure === 'no_model' ||
    failure === 'own_key' ||
    failure === 'spending_limit' ||
    failure === 'try_first' ||
    isStopped(failure)
      ? tPage(`startFailed.${failure}`)
      : failure && tFailure(failure);

  return (
    <div className="space-y-4">
      {picker}
      {questions.length === 0 ? (
        <p className="rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10">{t('none')}</p>
      ) : (
        <>
          <div className="space-y-1 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">
            <p className="text-base font-medium">
              {known
                ? t(count.strong ? 'lead.strong' : 'lead.noneStrong', {
                    count: known,
                    strong: count.strong,
                  })
                : t('lead.unknown')}{' '}
              <InfoTip label={t('lead.label')} text={t('lead.help')} />
            </p>
            <p className="text-muted-foreground">
              {[
                ...(count.few ? [t('lead.few', { count: count.few })] : []),
                ...(count.absent ? [t('lead.absent', { count: count.absent })] : []),
                ...(behind
                  ? [t('lead.behind', { step: t(`steps.${behind.step}`), rival: behind.rival })]
                  : known
                    ? [t(journey.tooFew ? 'lead.tooFew' : 'lead.notBehind')]
                    : []),
                ...(untracked ? [t('lead.untracked', { count: untracked })] : []),
              ].join(' ')}
            </p>
          </div>

          <ResultCard image="simulation-journey" title={t('title')} hint={t('help')}>
            <div className="@container space-y-4">
              <div className="flex flex-wrap gap-2" data-card-image="skip">
                {FILTERS.map((key) => (
                  <Choice
                    key={key}
                    on={filter === key}
                    onClick={() => setFilter(key)}
                    className="py-1.5"
                  >
                    {t(`filters.${key}`)}
                  </Choice>
                ))}
                <span className="ms-auto flex flex-wrap gap-2">
                  {pickable.length > 0 && (
                    <Button
                      variant="outline"
                      onClick={() => {
                        setAsking(null);
                        setTicked(allTicked ? new Set() : new Set(pickable.map((q) => q.text)));
                      }}
                    >
                      {t(allTicked ? 'clear' : 'all')}
                    </Button>
                  )}
                  <FileMenu
                    label={tPath('file.button')}
                    choices={[
                      {
                        kind: 'xlsx',
                        title: tPath('file.table'),
                        hint: t('file.hint'),
                        make: async () => {
                          const { sheets, rows } = journeyWorkbook(journey, t, {
                            rightToLeft: files.rightToLeft,
                          });
                          await files.saveExcel('journey-map', sheets, rows);
                        },
                      },
                    ]}
                  />
                </span>
              </div>

              <div className="rounded-lg border-s-4 border-gold bg-muted px-3 py-2">
                <p className="text-[13px] text-muted-foreground">{t('main')}</p>
                <p className="font-medium break-words">
                  <bdi>{journey.prompt.text}</bdi>
                </p>
                <p className="text-[13px] text-muted-foreground">
                  {standing.answers
                    ? t('present', { count: standing.present, total: standing.answers })
                    : tPath('questions.noAnswers')}
                </p>
              </div>

              <div className="grid items-start gap-3 @3xl:grid-cols-3">
                {STEPS.map((step, i) => {
                  const own = questions.filter((q) => q.step === step);
                  const shown = own.filter((q) => passes(q, filter));
                  return (
                    <section
                      key={step}
                      aria-label={t(`steps.${step}`)}
                      className={cn(
                        'min-w-0 space-y-3 rounded-xl border p-3',
                        behind?.step === step && 'border-red-500 dark:border-red-400',
                      )}
                    >
                      <div>
                        <h3 className="font-medium">
                          {format.number(i + 1)}. {t(`steps.${step}`)}
                        </h3>
                        <p className="text-[13px] text-muted-foreground">
                          {t(`stepHints.${step}`)}
                        </p>
                        <p className="mt-1 text-[13px]">
                          {!own.length
                            ? t('stepEmpty')
                            : own.some(isKnown)
                              ? countsText(countOf(own))
                              : t('stepUnknown')}
                        </p>
                        {behind?.step === step && (
                          <p className="text-[13px] font-medium text-red-700 dark:text-red-300">
                            {t('behindHere')}
                          </p>
                        )}
                      </div>
                      {own.length > 0 && !shown.length && (
                        <p className="text-[13px] text-muted-foreground">{t('filteredOut')}</p>
                      )}
                      <ul className="space-y-2">
                        {shown.map((question) => (
                          <li key={question.text} className="flex gap-2.5 rounded-lg border p-2.5">
                            {(canRun(question) || canTrack(question)) && (
                              <Checkbox
                                className="mt-0.5"
                                data-card-image="skip"
                                aria-label={t('pick', { question: question.text })}
                                checked={ticked.has(question.text)}
                                onCheckedChange={() => {
                                  setAsking(null);
                                  setTicked((was) => {
                                    const next = new Set(was);
                                    if (!next.delete(question.text)) next.add(question.text);
                                    return next;
                                  });
                                }}
                              />
                            )}
                            <button
                              type="button"
                              data-card-image="keep"
                              aria-haspopup="dialog"
                              onClick={() => setOpened(questions.indexOf(question))}
                              className="min-w-0 flex-1 cursor-pointer space-y-1.5 rounded-md text-start focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                            >
                              <span className="block font-medium break-words underline-offset-4 hover:underline">
                                <bdi>{question.text}</bdi>
                              </span>
                              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                <Chip tone={STATE_TONES[stateOf(question)]}>
                                  {stateText(t, question)}
                                </Chip>
                                <span className="text-[13px] text-muted-foreground">
                                  {sourcesText(question.sources)}
                                </span>
                              </span>
                              {question.result && (
                                <span className="block text-[13px] text-muted-foreground">
                                  {t(`agents.${question.result.stage}`, {
                                    count: Math.round(question.result.share),
                                  })}
                                </span>
                              )}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                })}
              </div>

              {canManage && (
                <div
                  data-card-image="skip"
                  className="space-y-3 rounded-lg bg-muted px-3 py-2"
                  aria-live="polite"
                >
                  {asking ? (
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                      <div className="min-w-0 flex-[1_1_16rem]">
                        <p className="font-medium">{t('confirm', { count: asking.length })}</p>
                        <p className={short ? undefined : 'text-muted-foreground'}>
                          {short ??
                            t('confirmHelp', {
                              agents: CUSTOMERS,
                              platforms: format.list(orderPlatforms(platforms).map(platformLabel)),
                              count: asking.length,
                            })}
                        </p>
                        {failureText && (
                          <p role="alert" className="text-destructive">
                            {failureText}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="outline"
                          disabled={starting}
                          onClick={() => setAsking(null)}
                        >
                          {t('cancel')}
                        </Button>
                        {short ? (
                          offer ? (
                            <BuyPacks {...buying} need={asking.length - setup!.allowance!.left} />
                          ) : (
                            <AskForMoreButton brandId={brandId} />
                          )
                        ) : (
                          <Button autoFocus disabled={starting} onClick={() => run(asking)}>
                            {tPage(starting ? 'starting' : 'start')}
                          </Button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                      <p className="min-w-0 flex-[1_1_16rem]">
                        {live
                          ? t('bar.live')
                          : chosen.length
                            ? [
                                t('bar.picked', { count: chosen.length }),
                                ...(toRun.length ? [t('bar.uses', { count: toRun.length })] : []),
                                ...(toTrack.length
                                  ? [t('bar.track', { count: toTrack.length })]
                                  : []),
                              ].join(' ')
                            : t('bar.empty')}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="outline"
                          disabled={!toTrack.length || adding.length > 0}
                          onClick={() => track(toTrack)}
                        >
                          {tPath('questions.track')}
                        </Button>
                        <Button disabled={!toRun.length || live} onClick={() => ask(toRun)}>
                          {t('simulate')}
                        </Button>
                      </div>
                    </div>
                  )}
                  {(asking || toRun.length > 0) && (
                    <AllowanceLine
                      allowance={setup?.allowance}
                      count={(asking ?? toRun).length}
                      // Short of them, the button is beside the question.
                      {...(!(asking && short) && { buying })}
                    />
                  )}
                </div>
              )}
            </div>
          </ResultCard>

          {journey.averages.length > 0 && (
            <ResultCard
              image="simulation-journey-agents"
              title={t('averages.title')}
              hint={t('averages.help')}
            >
              <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-4">
                {STEPS.map((step) => {
                  const average = journey.averages.find((a) => a.stage === STAGE_OF[step]);
                  return (
                    <div key={step}>
                      <dt className="text-[13px] text-muted-foreground">{t(`steps.${step}`)}</dt>
                      {average ? (
                        <>
                          <dd className="font-medium">
                            {t(`agents.${average.stage}`, { count: Math.round(average.share) })}
                          </dd>
                          <dd className="text-muted-foreground">
                            {[
                              ...(average.rival
                                ? [
                                    t('averages.rival', {
                                      name: shortName(average.rival.name),
                                      count: Math.round(average.rival.share),
                                    }),
                                  ]
                                : []),
                              t('averages.questions', { count: average.questions }),
                            ].join(' · ')}
                          </dd>
                        </>
                      ) : (
                        <dd className="text-muted-foreground">{t('averages.none')}</dd>
                      )}
                    </div>
                  );
                })}
              </dl>
            </ResultCard>
          )}
        </>
      )}
      <JourneyPanel
        questions={questions}
        at={opened}
        onAt={setOpened}
        onPlan={(question) => {
          setOpened(null);
          setPlanned(question);
        }}
        onTrack={(question) => (canTrack(question) ? () => track([question]) : null)}
        onSimulate={(question) => (canRun(question) && !live ? () => ask([question]) : null)}
        adding={adding.length > 0}
      />
      {dialog}
    </div>
  );
}
