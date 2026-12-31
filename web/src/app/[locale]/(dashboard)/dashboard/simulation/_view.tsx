'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { HeaderWithAiUsage } from '@/components/ai-usage/ai-usage-meter';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useUserRole } from '@/hooks/use-user-role';
import { AREA_TABS, areaTabClass } from '@/components/layout/area-tabs';
import {
  getSimulationResults,
  getSimulationRun,
  getSimulationSetup,
  type SetupRead,
} from '@/lib/actions/simulation';
import {
  FIRST_PLACE,
  type ResultPlace,
  type ResultView,
  type SimulationResults,
} from '@/lib/simulation/results';
import {
  hasCustomers,
  isLive,
  roomOf,
  type SimulationChoice,
  type SimulationRun,
} from '@/lib/simulation/setup';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';
import { CustomersView } from './_customers';
import { HistoryView } from './_history';
import { JourneyView } from './_journey';
import { ResultsView } from './_results';
import { RunCard } from './_run-card';
import { SetupForm } from './_setup-form';
import { WhatIfTab } from './_what-if-tab';

/** How often a run under way is looked at. */
const POLL_MS = 4000;

type Tab = 'results' | 'map' | 'setup' | 'history' | 'customers' | 'whatIf';

interface Loaded {
  brandId: string;
  setup: SetupRead | null;
  run: SimulationRun | null;
  results: SimulationResults | null;
  failed: boolean;
}

/**
 * Customer simulation's page: the set-up in four steps, the latest
 * results, the personas, and the run under way. Admins and managers set it up;
 * everyone sees how the run stands and what came out of it.
 */
export function SimulationView() {
  const t = useTranslations('simulation');
  const brandId = useBrandStore((s) => s.activeBrandId);
  const { canManage } = useUserRole();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [tab, setTab] = useState<Tab | null>(null);
  // Kept here, so another tab and back finds the results as they were left.
  const [place, setPlace] = useState<ResultPlace>(FIRST_PLACE);
  /** Prompts to run again: the set-up opens on its last step with them. */
  const [redo, setRedo] = useState<string[] | null>(null);
  const [trying, setTrying] = useState<string | null>(null);
  /** The prompt whose journey is on the map. */
  const [mapped, setMapped] = useState<string | null>(null);

  useEffect(() => {
    if (!brandId) return;
    let current = true;
    Promise.all([
      canManage ? getSimulationSetup(brandId) : null,
      getSimulationRun(brandId),
      getSimulationResults(brandId),
    ]).then(
      ([setup, run, results]) => {
        if (current) setLoaded({ brandId, setup, run, results, failed: setup?.ok === false });
      },
      () => {
        if (current) setLoaded({ brandId, setup: null, run: null, results: null, failed: true });
      },
    );
    return () => {
      current = false;
    };
  }, [brandId, canManage, attempt]);

  const setRun = useCallback(
    (forBrand: string, run: SimulationRun | null) =>
      setLoaded((was) => (was?.brandId === forBrand ? { ...was, run } : was)),
    [],
  );

  // Another brand's answer is not this one's.
  const shown = loaded?.brandId === brandId ? loaded : null;
  const live = isLive(shown?.run ?? null);
  useEffect(() => {
    if (!live || !brandId) return;
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    // One look at a time: the next waits for the one before it.
    const look = () => {
      timer = setTimeout(async () => {
        const run = await getSimulationRun(brandId).catch(() => null);
        if (!current) return;
        // A look that failed changes nothing: the next one may answer.
        if (run && !isLive(run)) {
          // It ended: everything is read again, its results among them.
          // A run started from the map shows there what came out of it.
          setTab((was) => (was === 'map' ? was : 'results'));
          setPlace((was) => ({ ...FIRST_PLACE, view: was.view }));
          setAttempt((n) => n + 1);
          return;
        }
        if (run) setRun(brandId, run);
        look();
      }, POLL_MS);
    };
    look();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [live, brandId, setRun]);

  const hasPersonas = Boolean(shown?.setup?.ok && hasCustomers(shown.setup.setup));
  const hasResults = Boolean(shown?.results?.run);
  const notDone = shown?.setup?.ok ? shown.setup.setup.prompts.filter((p) => !p.done).length : null;
  // Always the same tabs in the same place, whatever there is to show yet.
  const tabs: Tab[] = canManage
    ? ['setup', 'results', 'map', 'history', 'customers', 'whatIf']
    : ['results', 'map', 'history', 'whatIf'];
  const open = tab ?? (hasResults || !canManage ? 'results' : 'setup');

  /** A run just started; `choice` is what the set-up now keeps, null when that stayed as it was. */
  const started = (
    forBrand: string,
    runId: string,
    choice: SimulationChoice | null,
    view: ResultView,
  ) => {
    setRedo(null);
    setPlace({ ...FIRST_PLACE, view });
    setLoaded(
      (was) =>
        was && {
          ...was,
          setup:
            choice && was.setup?.ok
              ? { ok: true, setup: { ...was.setup.setup, chosen: choice } }
              : was.setup,
        },
    );
    setRun(forBrand, {
      id: runId,
      status: 'waiting',
      error: null,
      answersTotal: 0,
      answersRead: 0,
      finishedAt: null,
    });
  };

  return (
    <div className="space-y-6">
      <HeaderWithAiUsage>
        <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
      </HeaderWithAiUsage>
      {(canManage || hasResults) && (
        <nav className={AREA_TABS} aria-label={t('title')}>
          {tabs.map((id) => (
            <button
              key={id}
              type="button"
              aria-current={shown && open === id ? 'page' : undefined}
              onClick={() => {
                setTab(id);
                setRedo(null);
              }}
              className={areaTabClass(Boolean(shown) && open === id, 'cursor-pointer')}
            >
              {t(`tabs.${id}`)}
            </button>
          ))}
        </nav>
      )}
      <div className={cn('space-y-4', (open === 'setup' || open === 'customers') && 'max-w-3xl')}>
        {!shown ? (
          <Skeleton className="h-96 w-full rounded-xl" />
        ) : shown.failed ? (
          <div
            role="alert"
            className="space-y-3 rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10"
          >
            <p>{t('loadFailed')}</p>
            <Button
              variant="outline"
              onClick={() => {
                setLoaded(null);
                setAttempt((n) => n + 1);
              }}
            >
              {t('retry')}
            </Button>
          </div>
        ) : (
          <>
            {/* A finished run speaks through its results. */}
            {shown.run && shown.run.status !== 'done' && <RunCard run={shown.run} />}
            {open === 'results' && shown.results && (canManage || hasResults) && (
              <ResultsView
                key={shown.brandId}
                brandId={shown.brandId}
                results={shown.results}
                place={place}
                onPlace={setPlace}
                onTry={(id) => {
                  setTrying(id);
                  setTab('whatIf');
                }}
                onMap={(id) => {
                  setMapped(id);
                  setTab('map');
                }}
              />
            )}
            {open === 'map' && (canManage || hasResults) && (
              <JourneyView
                key={`${shown.brandId}:${shown.results?.run?.id}`}
                brandId={shown.brandId}
                picked={mapped}
                onPick={setMapped}
                setup={shown.setup?.ok ? shown.setup.setup : null}
                live={live}
                onStarted={(runId) => started(shown.brandId, runId, null, 'prompts')}
              />
            )}
            {open === 'history' && (canManage || hasResults) && (
              <HistoryView
                key={`${shown.brandId}:${shown.results?.run?.id}`}
                brandId={shown.brandId}
                limit={shown.setup?.ok ? roomOf(shown.setup.setup) : 0}
                notDone={notDone}
                onRest={() => {
                  setRedo(null);
                  setTab('setup');
                }}
                onAgain={
                  shown.setup?.ok && !live
                    ? (ids) => {
                        setRedo(ids);
                        setTab('setup');
                      }
                    : null
                }
              />
            )}
            {open === 'whatIf' && shown.results && (
              <WhatIfTab
                key={`${shown.brandId}:${shown.results.run?.id}`}
                brandId={shown.brandId}
                picked={trying}
                onPick={setTrying}
                notDone={notDone}
                onRest={
                  canManage
                    ? () => {
                        setRedo(null);
                        setTab('setup');
                      }
                    : null
                }
              />
            )}
            {!canManage && !live && !hasResults && (
              <p className="text-sm text-muted-foreground">{t('managersOnly')}</p>
            )}
            {open === 'customers' && !hasPersonas && (
              <p className="text-sm text-muted-foreground">{t('personas.first')}</p>
            )}
            {open === 'customers' && hasPersonas && (
              <CustomersView
                key={shown.brandId}
                brandId={shown.brandId}
                onChange={() => setAttempt((n) => n + 1)}
              />
            )}
            {open === 'setup' && shown.setup?.ok && !live && (
              <SetupForm
                key={shown.brandId}
                brandId={shown.brandId}
                setup={shown.setup.setup}
                again={shown.run?.status === 'failed'}
                redo={redo}
                onCustomers={() => setTab('customers')}
                onStarted={(runId, choice, byTopic) =>
                  // Picked by topic, read by topic.
                  started(shown.brandId, runId, choice, byTopic ? 'topics' : 'prompts')
                }
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}
