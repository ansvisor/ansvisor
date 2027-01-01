'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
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
import { isClosed } from '@/lib/simulation/access';
import { isUsedUp } from '@/lib/simulation/allowance';
import { ClosedView, UsedUpCard } from './_closed';
import { CustomersView } from './_customers';
import { HistoryView } from './_history';
import { JourneyView } from './_journey';
import { ResultsView } from './_results';
import { ReaderView } from './_reader';
import { RunCard } from './_run-card';
import { SetupForm } from './_setup-form';
import { WhatIfTab } from './_what-if-tab';

/** How often a run under way is looked at. */
const POLL_MS = 4000;

type Tab = 'setup' | 'results' | 'map';
/** What a tab holds, in order; the first is what it opens on. */
const PAGES = {
  setup: ['new', 'customers', 'reader'],
  results: ['summary', 'suggestions', 'whatIf', 'history'],
  map: ['map'],
} as const satisfies Record<Tab, readonly string[]>;
type Page = (typeof PAGES)[Tab][number];
const TABS: Tab[] = ['setup', 'results', 'map'];
const tabOf = (page: Page) => TABS.find((tab) => (PAGES[tab] as readonly string[]).includes(page))!;

interface Loaded {
  brandId: string;
  setup: SetupRead | null;
  run: SimulationRun | null;
  results: SimulationResults | null;
  failed: boolean;
}

/**
 * Customer simulation's page: the set-up with its personas, the latest results
 * with what to do about them, the journey map, and the run under way. Admins and managers set it up;
 * everyone sees how the run stands and what came out of it. `switcher`: to the
 * AI agents' side, where that is on.
 */
export function SimulationView({ switcher }: { switcher?: ReactNode } = {}) {
  const t = useTranslations('simulation');
  const brandId = useBrandStore((s) => s.activeBrandId);
  const { canManage } = useUserRole();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [page, setPage] = useState<Page | null>(null);
  /** The personas open on a new one. */
  const [creating, setCreating] = useState(false);
  // Kept here, so another tab and back finds the results as they were left.
  const [place, setPlace] = useState<ResultPlace>(FIRST_PLACE);
  /** Prompts to run again: the set-up opens on its last step with them. */
  const [redo, setRedo] = useState<string[] | null>(null);
  const [trying, setTrying] = useState<string | null>(null);
  /** What was picked when one of it went first, on an own AI key: its end leads back there. */
  const [trial, setTrial] = useState<string[] | null>(null);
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
          setPage((was) => (was === 'map' ? was : trial ? 'new' : 'summary'));
          if (trial) setRedo(trial);
          setTrial(null);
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
  }, [live, brandId, setRun, trial]);

  const hasPersonas = Boolean(shown?.setup?.ok && hasCustomers(shown.setup.setup));
  const hasResults = Boolean(shown?.results?.run);
  const read = shown?.setup?.ok ? shown.setup.setup : null;
  // A run under way holds its prompts: whether they are used shows once it ends.
  const usedUp = !live && isUsedUp(read?.allowance);
  /** What a start works with: none once nothing can start. */
  const startable = usedUp ? null : read;
  const notDone = startable ? startable.prompts.filter((p) => !p.done).length : null;
  // Always the same tabs in the same place, whatever there is to show yet.
  const tabs = canManage ? TABS : TABS.filter((id) => id !== 'setup');
  const open = page ?? (hasResults || !canManage ? 'summary' : 'new');
  const tab = tabOf(open);
  const reader = startable?.reader ?? null;
  const pages: readonly Page[] =
    usedUp && tab === 'setup' ? ['new'] : PAGES[tab].filter((id) => id !== 'reader' || reader);
  const goTo = (id: Page) => {
    setPage(id);
    setRedo(null);
    setCreating(false);
  };

  /** A run just started; `choice` is what the set-up now keeps, null when that stayed as it was. */
  const started = (
    forBrand: string,
    runId: string,
    choice: SimulationChoice | null,
    view: ResultView,
    all: string[] | null = null,
  ) => {
    setRedo(null);
    setTrial(all);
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

  // Its free days ended while the page was open.
  if (shown?.setup?.ok === false && isClosed(shown.setup.failure))
    return <ClosedView why={shown.setup.failure} />;

  return (
    <div className="space-y-6">
      <HeaderWithAiUsage>
        <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
      </HeaderWithAiUsage>
      {switcher}
      {(canManage || hasResults) && (
        <nav className={AREA_TABS} aria-label={t('title')}>
          {tabs.map((id) => (
            <button
              key={id}
              type="button"
              aria-current={shown && tab === id ? 'page' : undefined}
              onClick={() => goTo(PAGES[id][0])}
              className={areaTabClass(Boolean(shown) && tab === id, 'cursor-pointer')}
            >
              {t(`tabs.${id}`)}
            </button>
          ))}
        </nav>
      )}
      {shown && (canManage || hasResults) && pages.length > 1 && (
        <nav
          aria-label={t(`tabs.${tab}`)}
          className="flex flex-wrap gap-x-5 gap-y-1 border-b text-sm"
        >
          {pages.map((id) => (
            <button
              key={id}
              type="button"
              aria-current={open === id ? 'page' : undefined}
              onClick={() => {
                goTo(id);
                // Its own page, not what was opened over it.
                setPlace((was) => ({ ...was, topic: null, open: null, path: null, all: false }));
              }}
              className={cn(
                '-mb-px cursor-pointer border-b-2 pb-2 transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                open === id
                  ? 'border-gold font-medium text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {t(`tabs.${id}`)}
            </button>
          ))}
        </nav>
      )}
      <div className={cn('space-y-4', tab === 'setup' && 'max-w-3xl')}>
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
            {usedUp && <UsedUpCard brandId={shown.brandId} limit={read!.allowance!.limit} />}
            {(open === 'summary' || open === 'suggestions') &&
              shown.results &&
              (canManage || hasResults) && (
                <ResultsView
                  key={shown.brandId}
                  brandId={shown.brandId}
                  results={shown.results}
                  part={open}
                  place={place}
                  onPlace={setPlace}
                  onTry={(id) => {
                    setTrying(id);
                    setPage('whatIf');
                  }}
                  onMap={(id) => {
                    setMapped(id);
                    setPage('map');
                  }}
                  onSuggestions={() => goTo('suggestions')}
                />
              )}
            {open === 'map' && (canManage || hasResults) && (
              <JourneyView
                key={`${shown.brandId}:${shown.results?.run?.id}`}
                brandId={shown.brandId}
                picked={mapped}
                onPick={setMapped}
                setup={startable}
                live={live}
                onStarted={(runId) => started(shown.brandId, runId, null, 'prompts')}
              />
            )}
            {open === 'history' && (canManage || hasResults) && (
              <HistoryView
                key={`${shown.brandId}:${shown.results?.run?.id}`}
                brandId={shown.brandId}
                limit={startable ? roomOf(startable) : 0}
                notDone={notDone}
                onRest={() => goTo('new')}
                onAgain={
                  startable && !live
                    ? (ids) => {
                        setRedo(ids);
                        setPage('new');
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
                onRest={canManage && !usedUp ? () => goTo('new') : null}
              />
            )}
            {!canManage && !live && !hasResults && (
              <p className="text-sm text-muted-foreground">{t('managersOnly')}</p>
            )}
            {open === 'customers' && !usedUp && !hasPersonas && (
              <p className="text-sm text-muted-foreground">{t('personas.first')}</p>
            )}
            {open === 'customers' && !usedUp && hasPersonas && (
              <CustomersView
                key={shown.brandId}
                brandId={shown.brandId}
                create={creating}
                onChange={() => setAttempt((n) => n + 1)}
              />
            )}
            {open === 'reader' && reader && (
              <ReaderView
                key={shown.brandId}
                brandId={shown.brandId}
                reader={reader}
                onChange={() => setAttempt((n) => n + 1)}
                onBack={() => setPage('new')}
              />
            )}
            {/* It keeps what was picked while the personas are open. */}
            {tab === 'setup' && startable && !live && (
              <div hidden={open !== 'new'} className="space-y-4">
                <SetupForm
                  key={shown.brandId}
                  brandId={shown.brandId}
                  setup={startable}
                  again={shown.run?.status === 'failed'}
                  redo={redo}
                  onNewPersona={() => {
                    setCreating(true);
                    setPage('customers');
                  }}
                  onSee={() => goTo('summary')}
                  onReader={() => setPage('reader')}
                  onStarted={(runId, choice, { byTopic, trial: first }) =>
                    // Picked by topic, read by topic.
                    started(
                      shown.brandId,
                      runId,
                      choice,
                      byTopic ? 'topics' : 'prompts',
                      first ? choice.prompts : null,
                    )
                  }
                />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
