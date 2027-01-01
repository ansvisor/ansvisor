'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { Button, buttonVariants } from '@/components/ui/button';
import { isCloud } from '@/config/plans';
import { Link } from '@/i18n/navigation';
import {
  getTaskKind,
  startAgents,
  wordAgentTasks,
  type AgentFailure,
} from '@/lib/actions/simulation-agents';
import { isStopped } from '@/lib/simulation/access';
import {
  TRIES,
  agentRoom,
  typedNumber,
  type AgentSetup,
  type AgentTask,
  type ChosenBehaviours,
  type WordedTask,
} from '@/lib/simulation/agents';
import { regionLabel } from '@/lib/region';
import { cn } from '@/lib/utils';
import { BehaviourStep } from './_agents-behaviours';
import { AgentPromptStep, type TaskSource } from './_agents-prompts';
import { AgentTaskStep, type Aim, type Conditions, type ShownTask } from './_agents-tasks';
import { AllowanceLine, useShortText } from './_allowance';
import { AskForMore } from './_ask-for-more';
import type { Buying } from './_packs';
import { forgetPlace, placeOf } from './_resume';
import { CheckRow, StepNav } from './_setup-parts';
import { TargetPageSetup } from './_target-page';

const STEPS = ['pick', 'tasks', 'behaviours', 'start'] as const;
type StepId = (typeof STEPS)[number];

/** What it keeps of itself while packs are bought (_resume.ts). */
interface KeptForm {
  step: StepId;
  source: TaskSource;
  picked: string[];
  ofPage: string[];
  written: string;
  edited: [string, string][];
  said: Aim | null;
  conditions: Conditions;
  chosen: ChosenBehaviours;
}

/**
 * The AI agents' set-up, one step at a time: which prompts, the tasks made of
 * them, which agents try, and a last look before the start. The prompts are
 * worded as tasks when the person moves on with them; where that fails, they
 * are used as they are.
 */
export function AgentSetupForm({
  brandId,
  setup,
  handed,
  onStarted,
  onAdded,
}: {
  brandId: string;
  setup: AgentSetup;
  /** Prompts just tracked for a page: it opens on its start with them. */
  handed: string[];
  onStarted: (runId: string, tasks: number) => void;
  /** Prompts were added: the set-up is read again. */
  onAdded: () => void;
}) {
  const t = useTranslations('simulation.aiAgents');
  const tPeople = useTranslations('simulation');
  const tFailure = useTranslations('apiFailure');
  const tReadOnly = useTranslations('readOnly.actions');
  const format = useFormatter();
  const locale = useLocale();
  const { guard } = useUpgradeGate();
  const { prompts, allowance, countries } = setup;
  const limit = agentRoom(setup);
  const shortText = useShortText(allowance);

  /** Back from buying packs: as it was left. */
  const [place] = useState(() => (handed.length ? null : placeOf(brandId, 'agents')));
  const was = place?.form as KeptForm | undefined;
  useEffect(forgetPlace, []);

  /** Of a page's prompts: as many as there is room for now. */
  const [ofPage, setOfPage] = useState(was?.ofPage ?? handed);
  const [fromPage, setFromPage] = useState(Boolean(place?.target));
  const [step, setStep] = useState<StepId>(was?.step ?? (handed.length ? 'start' : 'pick'));
  const [source, setSource] = useState<TaskSource>(
    was?.source ?? (prompts.length ? 'own' : 'write'),
  );
  const [picked, setPicked] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        was
          ? prompts.filter((p) => was.picked.includes(p.id)).map((p) => p.id)
          : handed.slice(0, limit),
      ),
  );
  const [written, setWritten] = useState(was?.written ?? '');
  /** The prompts worded so far, and what the person made of them. */
  const [worded, setWorded] = useState<ReadonlyMap<string, WordedTask>>(() => new Map());
  /** Those sent to be worded: asked once, also while an answer is on its way. */
  const [sent, setSent] = useState<ReadonlySet<string>>(() =>
    step === 'pick' ? new Set() : picked,
  );
  const [edited, setEdited] = useState<ReadonlyMap<string, string>>(() => new Map(was?.edited));
  /** How far, once the person says it; until then a task written by hand has a guess. */
  const [said, setSaid] = useState<Aim | null>(was?.said ?? null);
  const [guess, setGuess] = useState<Aim>('find');
  const [conditions, setConditions] = useState<Conditions>(
    was?.conditions ?? {
      budget: '',
      days: '',
      place: '',
      country: countries[0]?.code ?? '',
    },
  );
  const [chosen, setChosen] = useState<ChosenBehaviours>(
    () => was?.chosen ?? { choose: setup.behaviours.choose, inform: setup.behaviours.inform },
  );
  const [own, setOwn] = useState(setup.behaviours.own);
  const [failure, setFailure] = useState<AgentFailure | null>(null);
  const [wording, word] = useTransition();
  const [starting, start] = useTransition();
  const heading = useRef<HTMLHeadingElement>(null);

  const byHand = source === 'write';
  const aim = said ?? (byHand ? guess : 'find');
  const tasks: ShownTask[] = byHand
    ? [{ id: null, kind: aim === 'answer' ? 'inform' : 'choose', text: written }]
    : prompts
        .filter((p) => picked.has(p.id))
        .map((p) => {
          const found = worded.get(p.id);
          return {
            id: p.id,
            kind: found?.kind ?? p.kind,
            text: edited.get(p.id) ?? found?.task ?? p.text,
            from: p.text,
          };
        });
  const choosing = tasks.some((task) => task.kind === 'choose');
  const asking = tasks.some((task) => task.kind === 'inform');
  // "Just find out" is only for a task written by hand.
  const goal = aim === 'answer' ? 'find' : aim;
  const { currency = null } = countries.find((c) => c.code === conditions.country) ?? {};
  const budget = currency ? typedNumber(conditions.budget) : null;
  const days = typedNumber(conditions.days, { whole: true });
  // One just added counts once the set-up has it.
  const count = byHand ? Number(Boolean(written.trim())) : tasks.length;
  const arriving = !byHand && picked.size > 0 && !tasks.length;

  const { pausedUntil } = setup;
  const paused =
    pausedUntil &&
    t('startFailed.paused', {
      date: format.dateTime(new Date(pausedUntil), { dateStyle: 'long' }),
    });
  /** What a step still needs; null when it is done. */
  const missing: Record<StepId, string | null> = {
    pick: paused
      ? paused
      : count
        ? shortText(count)
        : arriving
          ? t('tasks.writing')
          : byHand
            ? t('pick.writeFirst')
            : tPeople('pickPrompt'),
    tasks: wording
      ? t('tasks.writing')
      : tasks.some((task) => !task.text.trim())
        ? t('tasks.empty')
        : choosing && (Number.isNaN(budget) || Number.isNaN(days) || (days ?? 0) > 365)
          ? t('tasks.wrongNumber')
          : null,
    behaviours:
      (choosing && !chosen.choose.length) || (asking && !chosen.inform.length)
        ? t('behaviours.needOne')
        : null,
    start: null,
  };
  const blocked = STEPS.map((id) => missing[id]).find(Boolean) ?? null;
  const blocking = step === 'start' ? blocked : missing[step];
  const at = STEPS.indexOf(step);

  /** Words the prompts picked that aren't yet. Never in the way: without it they stay as they are. */
  const askWords = (ids: string[]) =>
    word(async () => {
      const got = await wordAgentTasks(brandId, ids).catch(() => null);
      if (got?.ok)
        setWorded((was) => new Map([...was, ...got.tasks.map((w) => [w.promptId, w] as const)]));
      // Asked again the next time the person moves on.
      else setSent((was) => new Set([...was].filter((id) => !ids.includes(id))));
    });
  const wordPicked = (from: Iterable<string> = picked) => {
    const ids = [...from].filter((id) => !sent.has(id));
    if (!ids.length) return;
    setSent((was) => new Set([...was, ...ids]));
    askWords(ids);
  };
  // Those handed over were never picked here: they are worded on arrival.
  const arrived = useRef(false);
  useEffect(() => {
    if (arrived.current || !sent.size) return;
    arrived.current = true;
    askWords([...sent]);
    // Once, with what it opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const guessAim = async () => {
    if (!byHand || said) return;
    const kind = await getTaskKind(brandId, written.trim()).catch(() => null);
    if (kind) setGuess(kind === 'inform' ? 'answer' : 'find');
  };
  // The step's heading takes the focus, which also brings a long step's end back to its top.
  const open = (id: StepId) => {
    if (step === 'pick' && id !== 'pick') {
      if (!byHand) wordPicked();
      void guessAim();
    }
    setStep(id);
    requestAnimationFrame(() => heading.current?.focus());
  };

  const buying: Buying = {
    brandId,
    from: 'agents',
    keep: () => ({
      page: 'setup',
      form: {
        step,
        source,
        picked: [...picked],
        ofPage,
        written,
        edited: [...edited],
        said,
        conditions,
        chosen,
      } satisfies KeptForm,
    }),
  };

  const go = guard(
    () => {
      const made = tasks.map(
        ({ id, kind, text }): AgentTask => ({
          promptId: id,
          kind,
          text: text.trim(),
          ...(conditions.country && { country: conditions.country }),
          ...(kind === 'choose' && { goal, budget, days, place: conditions.place.trim() }),
        }),
      );
      // A kind no task needs may have been left empty: that one stays as it was.
      const on: ChosenBehaviours = {
        choose: chosen.choose.length ? chosen.choose : setup.behaviours.choose,
        inform: chosen.inform.length ? chosen.inform : setup.behaviours.inform,
      };
      setFailure(null);
      start(async () => {
        const result = await startAgents(brandId, on, made).catch(
          () => ({ ok: false, failure: 'failed' }) as const,
        );
        if (result.ok) onStarted(result.runId, made.length);
        else setFailure(result.failure);
      });
    },
    { action: tReadOnly('startSimulation') },
  );

  const failureText =
    failure === 'search' ||
    failure === 'daily_limit' ||
    failure === 'monthly_limit' ||
    failure === 'invalid'
      ? t(`startFailed.${failure}`)
      : failure === 'running' ||
          failure === 'limit' ||
          failure === 'no_model' ||
          failure === 'own_key' ||
          failure === 'spending_limit' ||
          isStopped(failure)
        ? tPeople(`startFailed.${failure}`)
        : failure && failure !== 'full' && tFailure(failure);
  const on = (choosing ? chosen.choose.length : 0) + (asking ? chosen.inform.length : 0);
  const taskCount = t('tasks.count', { count });
  const notes: Record<StepId, string> = {
    pick: byHand ? t('pick.write') : tPeople('steps.promptCount', { count }),
    tasks: taskCount,
    behaviours: t('behaviours.count', { count: on }),
    start: tPeople('steps.check'),
  };
  const names = [
    ...(choosing
      ? chosen.choose.map(
          (id) => own.find((b) => b.id === id)?.name ?? t(`behaviours.ready.${id as 'first'}`),
        )
      : []),
    ...(asking ? chosen.inform.map((id) => t(`behaviours.ready.${id as 'short'}`)) : []),
  ];
  const asked = choosing
    ? [
        t(`tasks.aims.${goal}`),
        budget && t('check.budget', { amount: format.number(budget), currency: currency ?? '' }),
        days && t('check.days', { days }),
        conditions.place.trim(),
      ]
    : [];
  const country = conditions.country && regionLabel(conditions.country, locale);

  if (fromPage)
    return (
      <TargetPageSetup
        brandId={brandId}
        side="agents"
        allowance={allowance}
        kept={place?.target}
        onBack={() => setFromPage(false)}
        onTracked={(ids) => {
          const first = ids.slice(0, limit);
          setOfPage(ids);
          setPicked(new Set(first));
          setSource('own');
          wordPicked(first);
          setStep(ids.length ? 'start' : 'pick');
          setFromPage(false);
          onAdded();
        }}
      />
    );
  // Said only while it is a page's prompts that start.
  const rest = ofPage.length - limit;
  const pageFirst = rest > 0 && ofPage.slice(0, limit).every((id) => picked.has(id));

  return (
    <>
      <StepNav
        steps={STEPS.map((id, i) => ({
          id,
          name: id === 'start' ? tPeople('steps.start') : t(`steps.${id}`),
          note: notes[id],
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
              {step === 'start' ? tPeople('check.title') : t(`${step}.title`)}
            </h2>
            <p className="text-muted-foreground">
              {step === 'start'
                ? tPeople('check.help')
                : step === 'tasks' && byHand
                  ? t('tasks.helpWritten')
                  : t(`${step}.help`)}
            </p>
          </div>
          {step === 'pick' && (
            <>
              <AgentPromptStep
                brandId={brandId}
                prompts={prompts}
                limit={limit}
                monthly={Boolean(allowance?.left && allowance.left <= setup.limit)}
                source={source}
                onSource={setSource}
                picked={picked}
                onPick={(ids) => setPicked(new Set(ids))}
                written={written}
                onWrite={setWritten}
                onAdded={onAdded}
                onPage={() => setFromPage(true)}
              />
              {!prompts.length && source === 'own' && (
                <Link
                  href="/dashboard/prompts/tracked"
                  className={buttonVariants({ variant: 'outline' })}
                >
                  {tPeople('addPrompts')}
                </Link>
              )}
            </>
          )}
          {step === 'tasks' && (
            <AgentTaskStep
              tasks={tasks}
              waiting={wording}
              kept={!byHand && tasks.some(({ id }) => id && !worded.get(id)?.worded)}
              onText={(id, text) => setEdited((was) => new Map(was).set(id, text))}
              aim={byHand ? aim : goal}
              onAim={setSaid}
              conditions={conditions}
              onConditions={setConditions}
              countries={countries}
            />
          )}
          {step === 'behaviours' && (
            <BehaviourStep
              brandId={brandId}
              choosing={choosing}
              asking={asking}
              booking={goal === 'book'}
              chosen={chosen}
              onChosen={setChosen}
              own={own}
              most={setup.behaviours.most}
              onOwn={setOwn}
            />
          )}
          {step === 'start' && (
            <>
              <dl className="divide-y">
                <CheckRow
                  name={t('check.tasks')}
                  value={taskCount}
                  details={tasks.map((task) => task.text).join(' · ')}
                  onChange={() => open('tasks')}
                />
                {(choosing || country) && (
                  <CheckRow
                    name={t('tasks.conditions')}
                    value={[...asked, country].filter(Boolean).join(' · ')}
                    onChange={() => open('tasks')}
                  />
                )}
                <CheckRow
                  name={t('check.agents')}
                  value={t('behaviours.count', { count: on })}
                  details={names.join(', ')}
                  onChange={() => open('behaviours')}
                />
              </dl>
              {!blocked && (
                <p className="text-base">{t('check.summary', { count, tries: TRIES })}</p>
              )}
              {pageFirst && !byHand && (
                <p className="rounded-lg bg-muted px-3 py-2">
                  {tPeople('targetPage.first', { count: limit, total: ofPage.length, rest })}
                </p>
              )}
              <div className="rounded-lg border border-gold px-3 py-2">
                <p className="font-medium">{t('check.stops')}</p>
                <p className="text-[13px] text-muted-foreground">{t('check.stopsHelp')}</p>
              </div>
              <p className="text-[13px] text-muted-foreground">{t('check.honest')}</p>
            </>
          )}
        </div>

        <footer className="sticky -bottom-6 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-b-xl border-t bg-card px-5 py-3">
          {(failureText || (blocking && !wording)) && (
            <p
              role={failureText ? 'alert' : undefined}
              className={cn('w-full text-[13px]', failureText && 'text-destructive')}
            >
              {failureText || blocking}
            </p>
          )}
          {(step === 'pick' || step === 'start') && (
            <AllowanceLine
              allowance={allowance}
              more={t('allowance')}
              count={count}
              buying={buying}
              className="w-full"
            />
          )}
          {at > 0 && (
            <Button variant="outline" onClick={() => open(STEPS[at - 1])}>
              {tPeople('steps.back')}
            </Button>
          )}
          {step === 'start' ? (
            <Button
              className="ms-auto"
              disabled={Boolean(blocked) || starting}
              onClick={() => go()}
            >
              {starting ? tPeople('starting') : tPeople('start')}
            </Button>
          ) : (
            <Button
              className="ms-auto"
              disabled={Boolean(blocking)}
              onClick={() => open(STEPS[at + 1])}
            >
              {tPeople('steps.next')}
            </Button>
          )}
        </footer>
      </section>

      {/* Only Ansvisor's own cloud has something to sell. */}
      {isCloud() && <AskForMore brandId={brandId} />}
    </>
  );
}
