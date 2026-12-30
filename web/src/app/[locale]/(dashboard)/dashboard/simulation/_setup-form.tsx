'use client';

import { useMemo, useState, useTransition, type ReactNode } from 'react';
import { Lock } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { AIProviderAvatar, resolveAIProvider } from '@/components/ai-provider-avatar';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { Button, buttonVariants } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { GOLD_SELECTED } from '@/components/ui/selected';
import { platformLabel } from '@/config/platform-labels';
import { Link } from '@/i18n/navigation';
import { startSimulation, type StartFailure } from '@/lib/actions/simulation';
import {
  CUSTOMERS,
  defaultPlatforms,
  filterPrompts,
  LOCKED_CUSTOMERS,
  NO_FILTERS,
  orderPlatforms,
  readyPick,
  standingLine,
  type PickMode,
  type SimulationChoice,
  type SimulationSetup,
} from '@/lib/simulation/setup';
import { cn } from '@/lib/utils';
import { PromptFilterBar } from './_prompt-filters';

const MODES: PickMode[] = ['suggested', 'missed', 'own'];
/** Rows shown before Show more. */
const ROWS = 50;

/** One of a few choices, as a button that stays pressed. */
function Choice({
  on,
  onClick,
  className,
  children,
}: {
  on: boolean;
  onClick: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-start text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        on ? cn('border-transparent', GOLD_SELECTED) : 'hover:bg-muted',
        className,
      )}
    >
      {children}
    </button>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 border-b p-5 last:border-b-0">
      <h2 className="flex items-center gap-2.5 text-base font-medium">
        <span
          aria-hidden
          className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-sm tabular-nums"
        >
          {n}
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

/**
 * The set-up, in three steps: which questions, on which AI platforms, and who
 * reads the answers. It opens ready to start: with what was chosen before, or
 * with the questions closest to buying.
 */
export function SetupForm({
  brandId,
  setup,
  onStarted,
}: {
  brandId: string;
  setup: SimulationSetup;
  onStarted: (runId: string, choice: SimulationChoice) => void;
}) {
  const t = useTranslations('simulation');
  const tFailure = useTranslations('apiFailure');
  const tReadOnly = useTranslations('readOnly.actions');
  const format = useFormatter();
  const { guard } = useUpgradeGate();
  const { prompts, limit, chosen } = setup;

  const [platforms, setPlatforms] = useState(() => {
    const kept = chosen?.platforms.filter((id) => setup.platforms.includes(id)) ?? [];
    return kept.length ? kept : defaultPlatforms(setup.platforms);
  });
  const [mode, setMode] = useState<PickMode>(chosen?.prompts.length ? 'own' : 'suggested');
  const [own, setOwn] = useState<ReadonlySet<string>>(() => new Set(chosen?.prompts));
  const [filters, setFilters] = useState(NO_FILTERS);
  const [rows, setRows] = useState(ROWS);
  const [more, setMore] = useState(false);
  const [failure, setFailure] = useState<StartFailure | null>(null);
  const [starting, start] = useTransition();

  const ready = useMemo(
    () => (mode === 'own' ? null : readyPick(mode, prompts, platforms, limit)),
    [mode, prompts, platforms, limit],
  );
  const picked: ReadonlySet<string> = useMemo(() => (ready ? new Set(ready) : own), [ready, own]);
  const listed = useMemo(() => {
    if (!ready) {
      const found = filterPrompts(prompts, filters, platforms);
      // What was chosen before comes first, so it isn't lost in a long list.
      const before = new Set(chosen?.prompts);
      return [...found].sort((a, b) => Number(before.has(b.id)) - Number(before.has(a.id)));
    }
    const byId = new Map(prompts.map((p) => [p.id, p]));
    return ready.flatMap((id) => byId.get(id) ?? []);
  }, [ready, prompts, filters, platforms, chosen]);

  const full = picked.size >= limit;
  const allListed = listed.length > 0 && listed.every((p) => picked.has(p.id));

  /** A change to a ready-made pick makes it the person's own. */
  const change = (next: Set<string>) => {
    setOwn(next);
    setMode('own');
  };
  const toggle = (id: string) => {
    const next = new Set(picked);
    if (!next.delete(id) && next.size < limit) next.add(id);
    change(next);
  };
  const toggleAll = () => {
    const next = new Set(picked);
    for (const { id } of listed) {
      if (allListed) next.delete(id);
      else if (next.size < limit) next.add(id);
    }
    change(next);
  };
  const togglePlatform = (id: string) =>
    setPlatforms((was) => (was.includes(id) ? was.filter((p) => p !== id) : [...was, id]));

  const go = guard(
    () => {
      const choice: SimulationChoice = { prompts: [...picked], platforms, customers: CUSTOMERS };
      setFailure(null);
      start(async () => {
        const result = await startSimulation(brandId, choice).catch(
          () => ({ ok: false, failure: 'failed' }) as const,
        );
        if (result.ok) onStarted(result.runId, choice);
        else setFailure(result.failure);
      });
    },
    { action: tReadOnly('startSimulation') },
  );

  if (!prompts.length || !setup.platforms.length) {
    return (
      <div className="space-y-3 rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10">
        <p>{t('noPrompts')}</p>
        <Link href="/dashboard/prompts/tracked" className={buttonVariants({ variant: 'outline' })}>
          {t('addPrompts')}
        </Link>
      </div>
    );
  }

  const failureText =
    failure === 'running' || failure === 'invalid' || failure === 'not_set_up'
      ? t(`startFailed.${failure}`)
      : failure && tFailure(failure);
  const strong = (chunks: ReactNode) => <b className="font-semibold">{chunks}</b>;

  return (
    <>
      <div className="rounded-xl bg-card text-sm text-card-foreground ring-1 ring-foreground/10">
        <Step n={1} title={t('questions.title')}>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-2">
            {MODES.map((id) => (
              <Choice
                key={id}
                on={mode === id}
                onClick={() => {
                  // Their own list starts from what is ticked now.
                  if (id === 'own') setOwn(picked);
                  setMode(id);
                  setRows(ROWS);
                }}
                className="flex-col items-start gap-0.5"
              >
                <span className="font-medium">{t(`questions.${id}`)}</span>
                <span className="text-xs font-normal text-muted-foreground">
                  {t(`questions.${id}Hint`)}
                </span>
              </Choice>
            ))}
          </div>
          {mode === 'own' && (
            <PromptFilterBar
              prompts={prompts}
              filters={filters}
              onChange={(next) => {
                setFilters(next);
                setRows(ROWS);
              }}
              action={
                listed.length > 0 && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={toggleAll}
                    disabled={full && !allListed}
                  >
                    {allListed ? t('questions.clearAll') : t('questions.selectAll')}
                  </Button>
                )
              }
            />
          )}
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
                      <span className="min-w-0">
                        <span className="block break-words">
                          <bdi>{p.text}</bdi>
                        </span>
                        <span className="block text-[13px] text-muted-foreground">
                          {line.key === 'missedSome'
                            ? t('standing.missedSome', { count: line.count, total: line.total })
                            : t(`standing.${line.key}`)}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="py-2 text-muted-foreground">
              {t(mode === 'missed' ? 'questions.noneMissed' : 'questions.none')}
            </p>
          )}
          {listed.length > rows && (
            <Button variant="outline" size="sm" onClick={() => setRows((n) => n + ROWS)}>
              {t('questions.more')}
            </Button>
          )}
        </Step>

        <Step n={2} title={t('platforms.title')}>
          <div className="flex flex-wrap gap-2">
            {orderPlatforms(setup.platforms).map((id) => (
              <Choice key={id} on={platforms.includes(id)} onClick={() => togglePlatform(id)}>
                <span aria-hidden className="flex">
                  <AIProviderAvatar provider={resolveAIProvider('', id)} plain className="size-4" />
                </span>
                {platformLabel(id)}
              </Choice>
            ))}
          </div>
        </Step>

        <Step n={3} title={t('customers.title')}>
          {setup.personas.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {setup.personas.map((name, i) => (
                <li key={i} className="rounded-full bg-muted px-2.5 py-1 text-[13px]">
                  {name}
                </li>
              ))}
            </ul>
          )}
          <p className="text-muted-foreground">
            {t(setup.personas.length ? 'customers.ready' : 'customers.first')}
          </p>
          {setup.ownTopics.length > 0 && (
            <p className="text-muted-foreground">
              {t('customers.ownTopics', { count: setup.ownTopics.length })}
            </p>
          )}
        </Step>

        <section className="space-y-3 p-5">
          {!platforms.length ? (
            <p className="text-base">{t('pickPlatform')}</p>
          ) : !picked.size ? (
            <p className="text-base">{t('pickQuestion')}</p>
          ) : (
            <p className="text-base">
              {t.rich('summary', { customers: CUSTOMERS, questions: picked.size, b: strong })}
            </p>
          )}
          <Button
            size="lg"
            className="px-5"
            disabled={!picked.size || !platforms.length || starting}
            onClick={() => go()}
          >
            {starting ? t('starting') : t('start')}
          </Button>
          {failureText && (
            <p role="alert" className="text-destructive">
              {failureText}
            </p>
          )}
          <p className="text-[13px] text-muted-foreground">
            {t('picked', { count: picked.size, limit })}
          </p>
        </section>
      </div>

      <Button variant="outline" aria-expanded={more} onClick={() => setMore((was) => !was)}>
        {t(more ? 'settings.hide' : 'settings.show')}
      </Button>
      {more && (
        <div className="space-y-3 rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10">
          <p className="font-medium">{t('settings.count')}</p>
          <div className="flex flex-wrap gap-2">
            <span className={cn('rounded-lg px-3 py-2', GOLD_SELECTED)}>
              {format.number(CUSTOMERS)}
            </span>
            <span className="inline-flex items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-muted-foreground">
              <Lock className="size-3.5" aria-hidden />
              {t('settings.locked', { count: format.number(LOCKED_CUSTOMERS) })}
            </span>
          </div>
          <p className="text-muted-foreground">{t('settings.lockedHelp')}</p>
        </div>
      )}
    </>
  );
}
