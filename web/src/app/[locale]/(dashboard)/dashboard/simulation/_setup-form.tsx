'use client';

import { useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from 'react';
import { Lock } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { AIProviderAvatar, resolveAIProvider } from '@/components/ai-provider-avatar';
import { useEarlyAccess } from '@/components/early-access/context';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { InfoTip } from '@/components/settings/info-tip';
import { Button, buttonVariants } from '@/components/ui/button';
import { GOLD_SELECTED } from '@/components/ui/selected';
import { platformLabel } from '@/config/platform-labels';
import { isCloud } from '@/config/plans';
import { regionLabel } from '@/lib/region';
import { Link } from '@/i18n/navigation';
import { startSimulation, type StartFailure } from '@/lib/actions/simulation';
import {
  canPick,
  CUSTOMERS,
  defaultPlatforms,
  emptyGroup,
  firstPick,
  LOCKED_CUSTOMERS,
  orderPlatforms,
  readablePlatforms,
  readersOf,
  isMonthly,
  roomOf,
  type PromptSource,
  type SimulationChoice,
  type SimulationSetup,
} from '@/lib/simulation/setup';
import { estimateOf, isBroken, promptToTry, startOf } from '@/lib/simulation/reader';
import { countPrompts, countriesOf } from '@/lib/simulation/unit';
import { cn } from '@/lib/utils';
import { isStopped } from '@/lib/simulation/access';
import { AllowanceLine, useShortText } from './_allowance';
import { AskForMore } from './_ask-for-more';
import { Choice } from './_choice';
import type { Buying } from './_packs';
import { forgetPlace, placeOf } from './_resume';
import { ReaderTry } from './_reader-try';
import { CheckRow, StepNav } from './_setup-parts';
import { PersonaStep } from './_setup-personas';
import { PromptStep } from './_setup-prompts';
import { TargetPageSetup } from './_target-page';

const STEPS = ['prompts', 'platforms', 'personas', 'start'] as const;
type StepId = (typeof STEPS)[number];
/** Names shown of the personas picked, before "and 3 more". */
const NAMES = 3;

/** What it keeps of itself while packs are bought (_resume.ts). */
interface KeptForm {
  step: StepId;
  source: PromptSource;
  picked: string[];
  platforms: string[];
  off: string[];
}

/**
 * The set-up, one step at a time: which prompts, whose answers, which personas
 * read them, and a last look before the start. It opens ready to start: with
 * what was chosen before, or with the prompts closest to buying.
 */
export function SetupForm({
  brandId,
  setup,
  again,
  redo,
  onStarted,
  onNewPersona,
  onSee,
  onReader,
  onAdded,
  onAgents,
}: {
  brandId: string;
  setup: SimulationSetup;
  /** The last run didn't finish: only its start is left to press. */
  again: boolean;
  /** Prompts to run again: only the start is left to press. */
  redo: string[] | null;
  /** `byTopic`: its prompts were last picked by topic; `trial`: one of them alone runs. */
  onStarted: (
    runId: string,
    choice: SimulationChoice,
    how: { byTopic: boolean; trial: boolean },
  ) => void;
  /** Opens the personas on a new one. */
  onNewPersona: () => void;
  /** Opens the results. */
  onSee: () => void;
  /** Opens the choice of the AI model that reads. */
  onReader: () => void;
  /** Prompts were added: the set-up is read again. */
  onAdded: () => void;
  /** On to the AI agents with these prompts; absent where there are none. */
  onAgents?: (ids: string[]) => void;
}) {
  const t = useTranslations('simulation');
  const tFailure = useTranslations('apiFailure');
  const tReadOnly = useTranslations('readOnly.actions');
  const format = useFormatter();
  const locale = useLocale();
  const { guard } = useUpgradeGate();
  const early = useEarlyAccess();
  const { prompts, chosen, personas, allowance, reader } = setup;
  const limit = roomOf(setup);
  const shortText = useShortText(allowance);

  /** Back from buying packs: as it was left. */
  const [place] = useState(() => (redo ? null : placeOf(brandId, 'people')));
  const was = place?.form as KeptForm | undefined;
  useEffect(forgetPlace, []);

  const [platforms, setPlatforms] = useState(() => {
    if (was) return was.platforms;
    const readable = readablePlatforms(setup.platforms, prompts);
    const kept = chosen?.platforms.filter((id) => readable.includes(id)) ?? [];
    return kept.length ? kept : defaultPlatforms(readable);
  });
  const [source, setSource] = useState<PromptSource>(
    was?.source ?? (redo || chosen?.prompts.length ? 'own' : 'suggested'),
  );
  const [picked, setPicked] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        was
          ? prompts.filter((p) => was.picked.includes(p.id)).map((p) => p.id)
          : (redo ?? firstPick({ ...setup, limit }, platforms, again)),
      ),
  );
  const [step, setStep] = useState<StepId>(
    was?.step ?? (redo || (again && chosen && picked.size) ? 'start' : 'prompts'),
  );
  const [off, setOff] = useState<ReadonlySet<string>>(
    () => new Set(was?.off ?? chosen?.personasOff),
  );
  const [failure, setFailure] = useState<StartFailure | null>(null);
  /** The start from a page is open, in place of the steps. */
  const [fromPage, setFromPage] = useState(Boolean(place?.target));
  const [fresh, setFresh] = useState<string[]>([]);
  const [starting, start] = useTransition();
  const heading = useRef<HTMLHeadingElement>(null);

  const tried = useMemo(() => prompts.filter((p) => picked.has(p.id)), [prompts, picked]);
  const readers = useMemo(() => readersOf(personas, tried), [personas, tried]);
  /** Those with answers to the prompts picked: another one has nothing to read. */
  const readable = readablePlatforms(setup.platforms, tried);
  const asked = platforms.filter((id) => readable.includes(id));
  const reading = readers.filter((p) => !off.has(p.key));
  const empty = emptyGroup(readers, off);
  const { kind, count } = startOf(reader, picked);
  const estimate = reader?.own ? estimateOf(reader, tried, asked, personas) : null;
  /** What a step still needs; null when it is done. */
  const missing: Record<StepId, string | null> = {
    prompts: picked.size ? shortText(picked.size) : t('pickPrompt'),
    platforms: asked.length ? null : t('pickPlatform'),
    personas: !empty
      ? null
      : empty.topic
        ? t('personas.needTopic', { topic: empty.topic.name })
        : t('personas.needOne'),
    start: null,
  };
  // The rest of a try holds one prompt less than was picked.
  if (kind === 'rest') missing.prompts = shortText(count);
  const blocked = STEPS.map((id) => missing[id]).find(Boolean) ?? null;
  /** What keeps this step from going on. */
  const blocking = step === 'start' ? blocked : missing[step];
  const at = STEPS.indexOf(step);

  /** The step's heading takes the focus, which also brings a long step's end back to its top. */
  const open = (id: StepId) => {
    setStep(id);
    requestAnimationFrame(() => heading.current?.focus());
  };

  const buying: Buying = {
    brandId,
    from: 'people',
    keep: () => ({
      page: 'new',
      form: {
        step,
        source,
        picked: [...picked],
        platforms,
        off: [...off],
      } satisfies KeptForm,
    }),
  };

  const go = guard(
    () => {
      const choice: SimulationChoice = {
        prompts: [...picked],
        platforms: asked,
        customers: CUSTOMERS,
        personasOff: [...off],
      };
      setFailure(null);
      start(async () => {
        const only = kind === 'try' ? promptToTry(tried, asked)?.id : undefined;
        const result = await startSimulation(brandId, choice, ...(only ? [only] : [])).catch(
          () => ({ ok: false, failure: 'failed' }) as const,
        );
        if (result.ok)
          onStarted(result.runId, choice, { byTopic: source === 'topic', trial: Boolean(only) });
        else setFailure(result.failure);
      });
    },
    { action: tReadOnly('startSimulation') },
  );

  if (fromPage)
    return (
      <TargetPageSetup
        brandId={brandId}
        side="people"
        allowance={allowance}
        kept={place?.target}
        onBack={() => setFromPage(false)}
        onTracked={(ids) => {
          setFresh(ids);
          setSource('own');
          onAdded();
        }}
        onAgents={onAgents}
      />
    );
  const pageButton = (
    <Button variant="outline" onClick={() => setFromPage(true)}>
      {t('targetPage.card')}
    </Button>
  );
  if (!prompts.length || !setup.platforms.length) {
    return (
      <div className="space-y-3 rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10">
        <p>{t('noPrompts')}</p>
        <div className="flex flex-wrap gap-2">
          {pageButton}
          <Link
            href="/dashboard/prompts/tracked"
            className={buttonVariants({ variant: 'outline' })}
          >
            {t('addPrompts')}
          </Link>
        </div>
      </div>
    );
  }
  // Nothing to read on any of them: no step could be finished.
  if (!prompts.some(canPick)) {
    return (
      <div className="space-y-3 rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10">
        <p>{t('noAnswers')}</p>
        {pageButton}
      </div>
    );
  }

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
      ? t(`startFailed.${failure}`)
      : failure && tFailure(failure);
  // In one country, as most are, none is named.
  const several = new Set(prompts.map((p) => p.region)).size > 1;
  const distinct = countPrompts(picked);
  const countries = several
    ? countriesOf(tried).map((region) =>
        t('check.countryCount', {
          country: region ? regionLabel(region, locale) : t('results.noCountry'),
          count: format.number(tried.filter((p) => p.region === region).length),
        }),
      )
    : [];
  const counts: Record<StepId, string> = {
    prompts:
      distinct < picked.size
        ? t('steps.promptsCounted', { prompts: distinct, count: picked.size })
        : t('steps.promptCount', { count: distinct }),
    platforms: t('steps.platformCount', { count: asked.length }),
    personas: personas.length
      ? t('steps.personaCount', { count: reading.length })
      : t('steps.made'),
    start: t('steps.check'),
  };
  const topics = [
    ...new Set(prompts.flatMap((p) => (picked.has(p.id) && p.topic ? [p.topic.name] : []))),
  ];
  const short = (names: string[]) =>
    names.length > NAMES
      ? t('check.andMore', {
          names: names.slice(0, NAMES).join(', '),
          count: names.length - NAMES,
        })
      : names.join(', ');
  const details: [Exclude<StepId, 'start'>, string][] = [
    ['prompts', [short(topics), countries.join(', ')].filter(Boolean).join(' · ')],
    ['platforms', short(orderPlatforms(asked).map((id) => platformLabel(id)))],
    ['personas', personas.length ? short(reading.map((p) => p.name)) : ''],
  ];
  const names = {
    prompts: t('results.views.prompts'),
    platforms: t('results.platforms'),
    personas: t('tabs.customers'),
  };
  const strong = (chunks: ReactNode) => <b className="font-semibold">{chunks}</b>;

  return (
    <>
      <StepNav
        steps={STEPS.map((id, i) => ({
          id,
          name: t(`steps.${id}`),
          note: counts[id],
          done: i < at && !missing[id],
        }))}
        current={step}
        onOpen={open}
      />

      <section className="flex min-h-[26rem] flex-col rounded-xl bg-card text-sm text-card-foreground ring-1 ring-foreground/10">
        <div className="flex-1 space-y-4 p-5">
          <div>
            <h2
              ref={heading}
              tabIndex={-1}
              className="scroll-mt-32 text-base font-medium outline-none"
            >
              {t(step === 'start' ? 'check.title' : `${step}.title`)}
            </h2>
            <p className="text-muted-foreground">
              {t(step === 'start' ? 'check.help' : `${step}.help`)}
            </p>
          </div>

          {step === 'prompts' && (
            <PromptStep
              brandId={brandId}
              prompts={prompts}
              country={setup.country ?? null}
              platforms={platforms}
              limit={limit}
              monthly={isMonthly(setup)}
              picked={picked}
              onPick={(ids) => setPicked(new Set(ids))}
              source={source}
              onSource={setSource}
              onAdded={onAdded}
              onPage={() => setFromPage(true)}
              fresh={fresh}
            />
          )}
          {step === 'platforms' && (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-2">
              {orderPlatforms(setup.platforms).map((id) => (
                <Choice
                  key={id}
                  on={asked.includes(id)}
                  disabled={!readable.includes(id)}
                  onClick={() =>
                    setPlatforms((was) =>
                      was.includes(id) ? was.filter((p) => p !== id) : [...was, id],
                    )
                  }
                >
                  <span aria-hidden className="flex">
                    <AIProviderAvatar
                      provider={resolveAIProvider('', id)}
                      plain
                      className="size-4"
                    />
                  </span>
                  <span>
                    {platformLabel(id)}
                    {!readable.includes(id) && (
                      <span className="block text-xs">{t('standing.none')}</span>
                    )}
                  </span>
                </Choice>
              ))}
            </div>
          )}
          {step === 'personas' && (
            <PersonaStep personas={readers} off={off} onOff={setOff} onNew={onNewPersona} />
          )}
          {step === 'start' && (
            <>
              <dl className="divide-y">
                {details.map(([id, picked]) => (
                  <CheckRow
                    key={id}
                    name={names[id]}
                    value={counts[id]}
                    details={picked}
                    onChange={() => open(id)}
                  />
                ))}
              </dl>
              <div className="space-y-2">
                <p className="flex items-center gap-1.5 font-medium">
                  {t('check.agents')}
                  <InfoTip label={t('check.agentsLabel')} text={t('check.agentsHelp')} />
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className={cn('rounded-lg px-3 py-2', GOLD_SELECTED)}>
                    <span className="block font-medium">
                      {t('check.agentCount', { count: CUSTOMERS })}
                    </span>
                    <span className="block text-xs text-muted-foreground">{t('check.usual')}</span>
                  </div>
                  <div className="rounded-lg border border-dashed px-3 py-2 text-muted-foreground">
                    <span className="flex items-center gap-1.5 font-medium">
                      <Lock className="size-3.5 shrink-0" aria-hidden />
                      {t('check.agentCount', { count: LOCKED_CUSTOMERS })}
                    </span>
                    <span className="block text-xs">{t('check.locked')}</span>
                  </div>
                </div>
              </div>
              {!blocked && (
                <p className="text-base">
                  {t.rich('summary', { customers: CUSTOMERS, prompts: distinct, b: strong })}
                  {distinct < picked.size && (
                    <span className="block text-sm text-muted-foreground">
                      {t('prompts.countries.uses', { prompts: distinct, count: picked.size })}
                    </span>
                  )}
                </p>
              )}
              {reader?.own && (
                <ReaderTry
                  reader={reader}
                  kind={kind}
                  count={count}
                  estimate={estimate}
                  onSee={onSee}
                  onReader={onReader}
                />
              )}
            </>
          )}
        </div>

        <footer className="sticky -bottom-6 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-b-xl border-t bg-card px-5 py-3">
          {(failureText || blocking) && (
            <p
              role={failureText ? 'alert' : undefined}
              className={cn('w-full text-[13px]', failureText && 'text-destructive')}
            >
              {failureText || blocking}
            </p>
          )}
          {(step === 'prompts' || step === 'start') && (
            <AllowanceLine
              allowance={allowance}
              count={kind === 'all' ? picked.size : count}
              buying={buying}
              className="w-full"
            />
          )}
          {step === 'start' && kind !== 'all' && !blocked && (
            <p className="w-full text-[13px]">
              {t(kind === 'try' ? 'reader.try.uses' : 'reader.try.usesRest', {
                count: kind === 'try' ? picked.size : count,
              })}
            </p>
          )}
          {at > 0 && (
            <Button variant="outline" onClick={() => open(STEPS[at - 1])}>
              {t('steps.back')}
            </Button>
          )}
          {step === 'start' ? (
            <Button
              className="ms-auto"
              disabled={Boolean(blocked) || starting || Boolean(reader && isBroken(reader))}
              onClick={() => go()}
            >
              {starting
                ? t('starting')
                : kind === 'try'
                  ? t('reader.try.start')
                  : kind === 'rest'
                    ? t('reader.try.startRest', { count })
                    : t('start')}
            </Button>
          ) : (
            <Button
              className="ms-auto"
              disabled={Boolean(blocking)}
              onClick={() => open(STEPS[at + 1])}
            >
              {t('steps.next')}
            </Button>
          )}
        </footer>
      </section>

      {/* Only Ansvisor's own cloud has something to sell. */}
      {isCloud() && !early && <AskForMore brandId={brandId} />}
    </>
  );
}
