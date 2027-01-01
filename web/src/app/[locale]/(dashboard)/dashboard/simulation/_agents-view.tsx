'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { HeaderWithAiUsage } from '@/components/ai-usage/ai-usage-meter';
import { Skeleton } from '@/components/ui/skeleton';
import { AREA_TABS, areaTabClass } from '@/components/layout/area-tabs';
import { useUserRole } from '@/hooks/use-user-role';
import { getAgentResults, getAgentRun, getAgentSetup } from '@/lib/actions/simulation-agents';
import { isClosed, needsPlan } from '@/lib/simulation/access';
import type { AgentResults } from '@/lib/simulation/agent-results';
import type { AgentRun, AgentSetup } from '@/lib/simulation/agents';
import { isUsedUp } from '@/lib/simulation/allowance';
import { NO_ANSWER } from '@/lib/api-failure';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';
import { AgentResultsView } from './_agents-results';
import { AgentRunCard } from './_agents-run-card';
import { AgentSetupForm } from './_agents-setup';
import { ClosedView, LoadFailedCard, NoPlanCard, UsedUpCard } from './_closed';
import { placeOf } from './_resume';

/** How often a run under way is looked at. */
const POLL_MS = 4000;

const TABS = ['setup', 'results', 'map'] as const;
type Tab = (typeof TABS)[number];

interface Loaded {
  brandId: string;
  /** Null for who can't set it up. */
  setup: AgentSetup | null;
  run: AgentRun | null;
  /** Null before the first finished run. */
  results: AgentResults | null;
  /** Why the set-up couldn't be read. */
  failure: string | null;
  /** The results couldn't be read. */
  failed: boolean;
}

const isLive = (run: AgentRun | null | undefined) =>
  run?.status === 'waiting' || run?.status === 'running';

/**
 * The AI agents' side: their set-up, the run under way and what came out of
 * it. `onPeople`: to the customers' side. `handed`: prompts its start opens
 * with, tracked there for a page.
 */
export function AgentsView({
  switcher,
  handed = [],
  onPeople,
}: {
  switcher: ReactNode;
  handed?: string[];
  onPeople: () => void;
}) {
  const t = useTranslations('simulation');
  const brandId = useBrandStore((s) => s.activeBrandId);
  const { canManage } = useUserRole();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [tab, setTab] = useState<Tab | null>(handed.length ? 'setup' : null);
  const [waiting, setWaiting] = useState(handed);
  /** Back from buying packs: where that was left. */
  const kept = useMemo(() => placeOf(brandId, 'agents'), [brandId]);
  const [runFailed, setRunFailed] = useState(false);
  /** The task another run opens with. */
  const [task, setTask] = useState<string | null>(null);

  useEffect(() => {
    if (!brandId) return;
    let current = true;
    const read = async (): Promise<Omit<Loaded, 'brandId'>> => {
      // Each by itself: what one can't read hides nothing of the others.
      const [got, read] = await Promise.all([
        canManage ? getAgentSetup(brandId).catch(() => NO_ANSWER) : null,
        getAgentResults(brandId).then(
          (results) => ({ results, failed: false }),
          () => ({ results: null, failed: true }),
        ),
      ]);
      if (got?.ok) return { setup: got.setup, run: got.setup.run, failure: null, ...read };
      const run = await getAgentRun(brandId).catch(() => null);
      return { setup: null, run, failure: got?.failure ?? null, ...read };
    };
    read().then((got) => {
      if (current) setLoaded({ brandId, ...got });
    });
    return () => {
      current = false;
    };
  }, [brandId, canManage, attempt]);

  const setRun = useCallback(
    (forBrand: string, run: AgentRun) =>
      setLoaded((was) => (was?.brandId === forBrand ? { ...was, run } : was)),
    [],
  );

  // Another brand's answer is not this one's.
  const shown = loaded?.brandId === brandId ? loaded : null;
  const live = isLive(shown?.run);
  useEffect(() => {
    if (!live || !brandId) return;
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    // One look at a time: the next waits for the one before it.
    const look = () => {
      timer = setTimeout(async () => {
        // A look that failed changes nothing: the next one may answer.
        const run = await getAgentRun(brandId).catch(() => null);
        if (!current) return;
        if (run) setRun(brandId, run);
        // It ended: what is left and what was done is read again.
        if (run && !isLive(run)) {
          if (run.status === 'done') {
            setTask(null);
            setTab('results');
          }
          setAttempt((n) => n + 1);
        } else look();
      }, POLL_MS);
    };
    look();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [live, brandId, setRun]);

  if (shown?.failure && isClosed(shown.failure)) return <ClosedView why={shown.failure} />;
  const setup = shown?.setup ?? null;
  const usedUp = !live && isUsedUp(setup?.allowance);
  const results = shown?.results ?? null;
  const first = canManage && (!results || (shown && kept)) ? 'setup' : 'results';
  const open = tab && (canManage || tab !== 'setup') ? tab : first;
  const noPlan = needsPlan(shown?.failure);
  /** What this tab is made of couldn't be read. */
  const failed = open === 'setup' ? Boolean(shown?.failure) && !noPlan : Boolean(shown?.failed);
  // Who can't set it up sees no tabs before there is a result.
  const tabs = canManage ? TABS : results ? TABS.filter((id) => id !== 'setup') : [];

  const openRun = (forBrand: string, runId: string, first: string | null = null) => {
    setRunFailed(false);
    getAgentResults(forBrand, runId).then(
      (next) => {
        setTask(first);
        setLoaded((was) => (was?.brandId === forBrand ? { ...was, results: next } : was));
      },
      () => setRunFailed(true),
    );
  };

  return (
    <div className="space-y-6">
      <HeaderWithAiUsage>
        <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('aiAgents.subtitle')}</p>
      </HeaderWithAiUsage>
      {switcher}
      {tabs.length > 0 && (
        <nav className={AREA_TABS} aria-label={t('title')}>
          {tabs.map((id) => (
            <button
              key={id}
              type="button"
              aria-current={shown && open === id ? 'page' : undefined}
              onClick={() => setTab(id)}
              className={areaTabClass(Boolean(shown) && open === id, 'cursor-pointer')}
            >
              {t(`tabs.${id}`)}
            </button>
          ))}
        </nav>
      )}
      <div className={cn('space-y-4', open === 'setup' && 'max-w-3xl')}>
        {!shown ? (
          <Skeleton className="h-96 w-full rounded-xl" />
        ) : failed ? (
          <LoadFailedCard
            onRetry={() => {
              setLoaded(null);
              setAttempt((n) => n + 1);
            }}
          />
        ) : (
          <>
            {/* A finished run speaks through its results. */}
            {shown.run && (open === 'setup' || shown.run.status !== 'done') && (
              <AgentRunCard run={shown.run} />
            )}
            {open !== 'setup' && results && (
              <>
                {runFailed && (
                  <p role="alert" className="text-sm text-destructive">
                    {t('results.loadFailed')}
                  </p>
                )}
                <AgentResultsView
                  key={`${shown.brandId}:${results.run.id}`}
                  brandId={shown.brandId}
                  results={results}
                  first={task}
                  map={open === 'map'}
                  onTab={setTab}
                  onRun={(id, first) => openRun(shown.brandId, id, first)}
                  onPeople={onPeople}
                />
              </>
            )}
            {open !== 'setup' && !results && canManage && (
              <p className="text-sm text-muted-foreground">{t('aiAgents.results.empty')}</p>
            )}
            {open === 'setup' && noPlan && <NoPlanCard />}
            {open === 'setup' && usedUp && (
              <UsedUpCard brandId={shown.brandId} limit={setup!.allowance!.limit} />
            )}
            {!canManage && !live && !results && (
              <p className="text-sm text-muted-foreground">{t('managersOnly')}</p>
            )}
            {/* It keeps what was picked while the results are open. */}
            {setup && !live && !usedUp && (
              <div hidden={open !== 'setup'} className="space-y-4">
                <AgentSetupForm
                  // A new one after each run: what was done is no longer picked.
                  key={`${shown.brandId}:${shown.run?.id}:${shown.run?.status}`}
                  brandId={shown.brandId}
                  setup={setup}
                  handed={waiting}
                  onAdded={() => setAttempt((n) => n + 1)}
                  onStarted={(runId, tasks) => {
                    setWaiting([]);
                    setRun(shown.brandId, {
                      id: runId,
                      status: 'waiting',
                      error: null,
                      tasks_total: tasks,
                      tasks_done: 0,
                      finished_at: null,
                    });
                  }}
                />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
