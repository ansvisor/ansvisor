'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTranslations } from 'next-intl';
import { useCaughtErrorText } from '@/hooks/use-server-error';
import { useSearchParams } from 'next/navigation';
import { FileChartColumn, FlaskConical, Loader2, Play } from 'lucide-react';
import { toast } from 'sonner';
import { HeaderWithAiUsage } from '@/components/ai-usage/ai-usage-meter';
import { HeaderIconAction } from '@/components/layout/header-icon-action';
import { usePlanContext } from '@/components/providers/plan-provider';
import {
  useBrandFreshness,
  useReportFreshness,
} from '@/components/providers/brand-freshness-provider';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { useUserRole } from '@/hooks/use-user-role';
import { Link, usePathname } from '@/i18n/navigation';
import {
  cancelTrackingJob,
  getJobStatus,
  triggerTrackingCheck,
  type TrackingJobStatus,
  type TrackingWindow,
} from '@/lib/actions/tracking';
import { brandVisibilityTabOf } from '@/lib/brand-visibility';
import {
  clearTrackingJob,
  doneMessage,
  loadTrackingJob,
  saveTrackingJob,
} from '@/lib/tracking-job-store';
import type { ArrivingRun } from '@/components/first-run/first-run-empty-state';
import { etaParts, minutesLeft, withSample, type ProgressSample } from '@/lib/tracking-eta';
import { URL_PARAMS_EVENT, writeUrlParams } from '@/lib/url-state';
import { cn } from '@/lib/utils';
import { rememberVisibilityAddress, visibilityTabOfLocation } from '@/lib/visibility-address';
import { getTrackingWindow } from '@/lib/visibility-reads';
import { useBrandStore } from '@/stores/use-brand-store';
import { pageReadCache } from './read-cache';
import { RunAllDialog } from './run-all-dialog';
import { RunLine } from './run-line';
import { RunSinglePromptDialog, ServerRunBanner, TrackingProgressBanner } from './run-controls';
import {
  AnswersArrivingContext,
  BrandVisibilityShellContext,
  type BrandVisibilityShell,
} from './shell-context';
import { BrandVisibilityTabs } from './tabs';

/** How often the run ledger is read for the run line and a run going on. */
export const RUN_LINE_POLL_MS = 60_000;

/** A read every ~10 s while a run this browser started brings answers in. */
const RUNNING_REFRESH_MS = 10_000;

type RunTimes = Pick<TrackingWindow, 'lastRunAt' | 'nextRunAt'>;

/**
 * Brand Visibility's shared layout (the owner's mockup): the title, the run
 * line ("Acme · Last run 11h ago · next run in 13h") and the actions, then
 * the tabs, then the band of a run going on, then the tab. It needs no data
 * of its own to draw, so it shows at once; the run line's times arrive by
 * themselves. It stays mounted while the tab under it changes, and so do
 * the runs it starts and watches (they were the Insights page's), and what
 * the tabs last read (`cache`), so a tab opened again shows at once.
 */
export function BrandVisibilityShellView({ children }: { children: ReactNode }) {
  const t = useTranslations('brandVisibility');
  const tInsights = useTranslations('insights');
  const tActions = useTranslations('readOnly.actions');
  const caughtError = useCaughtErrorText();
  const pathname = usePathname();
  const tab = brandVisibilityTabOf(pathname);
  const brandId = useBrandStore((s) => s.activeBrandId);
  const brand = useBrandStore((s) => s.brands.find((b) => b.id === s.activeBrandId) ?? null);
  const { isCloud } = usePlanContext();
  // A read-only workspace (plan not active): Run All and Test Single Prompt
  // open the upgrade dialog instead.
  const { guard } = useUpgradeGate();
  // Running tracking now (or stopping it) spends the plan's checks: admins and managers.
  const { canManage } = useUserRole();
  // The job poll's toasts read it: the loop outlives a render.
  const tRef = useRef(tInsights);
  useLayoutEffect(() => {
    tRef.current = tInsights;
  }, [tInsights]);

  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);
  const [dateRangeSlot, setDateRangeSlot] = useState<HTMLElement | null>(null);
  const [refreshes, setRefreshes] = useState(0);
  const refresh = useCallback(() => setRefreshes((n) => n + 1), []);

  // ── The run line, from the ledger ─────────────────────────────────────────
  // Null until read for this brand: the line shows a placeholder, never
  // another brand's times.
  const [runTimes, setRunTimes] = useState<(RunTimes & { brandId: string }) | null>(null);
  const [cronRun, setCronRun] = useState<TrackingWindow['activeRun']>(null);
  const cronRunRef = useRef<TrackingWindow['activeRun']>(null);
  const [facts, setFacts] = useState<{
    brandId: string;
    hasData: boolean;
    lastCheckedAt: string | null;
  } | null>(null);
  // The brand a read was for is checked against the one shown when it lands.
  const brandRef = useRef(brandId);
  useLayoutEffect(() => {
    brandRef.current = brandId;
  }, [brandId]);
  // Whether the brand's figures are old: the run line then says the day of its last data.
  const freshness = useBrandFreshness();
  const reportFreshness = useReportFreshness();

  const applyWindow = useCallback(
    (win: TrackingWindow, forBrand: string | null) => {
      if (!forBrand || forBrand !== brandRef.current) return;
      // Every page's freshness follows the minute's read here.
      reportFreshness(forBrand, win);
      const wasRunning = cronRunRef.current !== null;
      cronRunRef.current = win.activeRun;
      setCronRun(win.activeRun);
      // Kept as is when unchanged, so the minute's read doesn't re-render the page.
      setRunTimes((prev) =>
        prev &&
        prev.brandId === forBrand &&
        prev.lastRunAt === win.lastRunAt &&
        prev.nextRunAt === win.nextRunAt
          ? prev
          : { brandId: forBrand, lastRunAt: win.lastRunAt, nextRunAt: win.nextRunAt },
      );
      // A run seen going has finished: the tab reads its data again.
      if (wasRunning && !win.activeRun) refresh();
    },
    [refresh, reportFreshness],
  );

  useEffect(() => {
    cronRunRef.current = null;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- another brand's run isn't this one's
    setCronRun(null);
  }, [brandId]);

  // Read beside the tab's own reads, not after them: they are fetches, which
  // the browser runs side by side.
  useEffect(() => {
    if (!brandId) return;
    let cancelled = false;
    const tick = async () => {
      const win = await getTrackingWindow(brandId).catch(() => null);
      if (!cancelled && win) applyWindow(win, brandId);
    };
    void tick();
    const id = setInterval(tick, RUN_LINE_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [brandId, applyWindow]);

  const reportRunWindow = useCallback(
    (win: TrackingWindow) => applyWindow(win, brandRef.current),
    [applyWindow],
  );
  const reportData = useCallback((next: { hasData: boolean; lastCheckedAt: string | null }) => {
    const id = brandRef.current;
    if (!id) return;
    setFacts((prev) =>
      prev &&
      prev.brandId === id &&
      prev.hasData === next.hasData &&
      prev.lastCheckedAt === next.lastCheckedAt
        ? prev
        : { brandId: id, ...next },
    );
  }, []);

  // ── What the tabs read, and the tabs ahead ────────────────────────────────
  // The page's one cache: Visibility left for another page and opened again
  // shows what it read at once too (pageReadCache).
  const [cache] = useState(pageReadCache);

  // The address of the tab open now, as its filters change, for the menu's
  // Visibility links on other pages (lib/visibility-address). Only once the
  // browser's address is this tab's: a tab change has moved it by then.
  useEffect(() => {
    if (!tab) return;
    const keep = () => {
      if (visibilityTabOfLocation() === tab) rememberVisibilityAddress(brandId);
    };
    keep();
    window.addEventListener(URL_PARAMS_EVENT, keep);
    return () => window.removeEventListener(URL_PARAMS_EVENT, keep);
  }, [tab, brandId]);
  // Once the open tab's figures are on screen, the other tabs are prefetched,
  // so a switch has nothing to wait for but its own reads.
  const [warm, setWarm] = useState(false);
  const shown = useCallback(() => setWarm(true), []);

  // ── Runs this browser starts ──────────────────────────────────────────────
  const [isRunning, setIsRunning] = useState(false);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [jobStatus, setJobStatus] = useState<TrackingJobStatus | null>(null);
  // The tracking job's pace while this page polls it ("about N min left").
  const [pace, setPace] = useState<ProgressSample[]>([]);
  const [showSinglePrompt, setShowSinglePrompt] = useState(false);

  // Restore the active job from localStorage or the address (post-payment redirect).
  const searchParams = useSearchParams();
  useEffect(() => {
    if (!brandId) return;
    const urlJobId = searchParams.get('jobId');
    if (urlJobId) {
      saveTrackingJob({ jobId: urlJobId, brandId, startedAt: Date.now() });
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the job the address hands over
      setActiveJobId(urlJobId);
      setIsRunning(true);
      writeUrlParams({ jobId: null });
      return;
    }
    const saved = loadTrackingJob();
    if (saved && saved.brandId === brandId) {
      setActiveJobId(saved.jobId);
      setIsRunning(true);
    }
  }, [brandId, searchParams]);

  // Poll the job's status while it is active.
  useEffect(() => {
    if (!activeJobId) return;
    let cancelled = false;
    let lastRefresh = 0;
    const poll = async () => {
      while (!cancelled) {
        try {
          const status = await getJobStatus(activeJobId);
          if (cancelled) break;
          setJobStatus(status);
          const current = status.progress?.current;
          if (current !== undefined) {
            setPace((prev) => withSample(prev, { at: Date.now(), current }));
          }
          // New results appear as they come in.
          const now = Date.now();
          if (status.status === 'active' && now - lastRefresh > RUNNING_REFRESH_MS) {
            lastRefresh = now;
            refresh();
          }
          if (status.status === 'completed') {
            clearTrackingJob();
            setActiveJobId(null);
            setIsRunning(false);
            setJobStatus(null);
            const done = doneMessage(status.result);
            toast.success(tRef.current(`tracking.${done.key}`, 'count' in done ? done : undefined));
            refresh();
            break;
          }
          if (status.status === 'failed' || status.status === 'not_found') {
            clearTrackingJob();
            setActiveJobId(null);
            setIsRunning(false);
            setJobStatus(null);
            if (status.status === 'failed') {
              toast.error(
                tRef.current('tracking.failed', {
                  reason: status.failedReason ?? tRef.current('tracking.unknownError'),
                }),
              );
            }
            break;
          }
        } catch {
          // A network error: keep polling.
        }
        await new Promise((r) => setTimeout(r, 3000));
      }
    };
    poll();
    return () => {
      cancelled = true;
    };
  }, [activeJobId, refresh]);

  const startJob = useCallback(
    (jobId: string) => {
      if (!brandId) return;
      setIsRunning(true);
      saveTrackingJob({ jobId, brandId, startedAt: Date.now() });
      setActiveJobId(jobId);
      setJobStatus({ status: 'waiting', progress: null, result: null, failedReason: null });
    },
    [brandId],
  );

  const handleRunPrompts = async () => {
    if (!brandId) return;
    setIsRunning(true);
    try {
      const { jobId } = await triggerTrackingCheck(brandId);
      startJob(jobId);
    } catch (err) {
      setIsRunning(false);
      toast.error(caughtError(err, tInsights('tracking.startFailed')));
    }
  };

  const handleStopTracking = async () => {
    if (!activeJobId) return;
    try {
      await cancelTrackingJob(activeJobId);
    } catch {}
    clearTrackingJob();
    setActiveJobId(null);
    setIsRunning(false);
    setJobStatus(null);
    toast.success(t('trackingStopped'));
    refresh();
  };

  const canRun = !isCloud && canManage;
  // Run All asks first, wherever it is clicked (UX-14).
  const [confirmRunAll, setConfirmRunAll] = useState(false);
  const runAll = guard(() => setConfirmRunAll(true), { action: tActions('runPrompts') });
  const openSinglePrompt = guard(() => setShowSinglePrompt(true), {
    action: tActions('testPrompt'),
  });
  // The tab gets steady handles that call this render's actions, so a run
  // poll's re-render doesn't re-render the tab.
  const actionsRef = useRef({ runAll, openSinglePrompt });
  useLayoutEffect(() => {
    actionsRef.current = { runAll, openSinglePrompt };
  });
  const stableRunAll = useCallback(() => actionsRef.current.runAll(), []);
  const stableOpenSinglePrompt = useCallback(() => actionsRef.current.openSinglePrompt(), []);

  // The band this browser's job draws (with progress and Stop) wins; the
  // ledger's covers every other run.
  const liveJob =
    jobStatus !== null && (jobStatus.status === 'active' || jobStatus.status === 'waiting')
      ? jobStatus
      : null;
  const localJobActive = liveJob !== null;
  const times = runTimes && runTimes.brandId === brandId ? runTimes : null;
  const known = facts && facts.brandId === brandId ? facts : null;
  // No completed run yet: the brand's first answers.
  const firstRun = !times?.lastRunAt;

  // Answers on their way, for the band and a tab with nothing to show yet:
  // this browser's job, with how many are in of those expected and the time
  // left at its pace; else the ledger's run, with neither.
  const jobProgress = liveJob?.progress ?? null;
  const arrivingCurrent = jobProgress && jobProgress.total > 0 ? jobProgress.current : null;
  const arrivingTotal = jobProgress && jobProgress.total > 0 ? jobProgress.total : null;
  const arrivingEta = arrivingTotal === null ? null : minutesLeft(pace, arrivingTotal);
  const arrivingQueued = liveJob?.status === 'waiting';
  const arrivingOn = localJobActive || cronRun !== null;
  const arrivingRun = useMemo<ArrivingRun | null>(
    () =>
      arrivingOn
        ? {
            first: firstRun,
            queued: arrivingQueued,
            progress:
              arrivingCurrent !== null && arrivingTotal !== null
                ? { current: arrivingCurrent, total: arrivingTotal }
                : null,
            left: arrivingEta === null ? null : etaParts(arrivingEta),
          }
        : null,
    [arrivingOn, firstRun, arrivingQueued, arrivingCurrent, arrivingTotal, arrivingEta],
  );

  const value = useMemo<BrandVisibilityShell>(
    () => ({
      actionsSlot,
      dateRangeSlot,
      refreshes,
      isRunning,
      arriving: arrivingOn,
      runAll: canRun ? stableRunAll : undefined,
      openSinglePrompt: canRun ? stableOpenSinglePrompt : undefined,
      reportRunWindow,
      reportData,
      cache,
      shown,
    }),
    [
      actionsSlot,
      dateRangeSlot,
      refreshes,
      isRunning,
      arrivingOn,
      canRun,
      stableRunAll,
      stableOpenSinglePrompt,
      reportRunWindow,
      reportData,
      cache,
      shown,
    ],
  );

  return (
    <BrandVisibilityShellContext.Provider value={value}>
      <div className="space-y-6">
        <HeaderWithAiUsage>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
            {brand && (
              // The brand's last full run from the ledger; before the ledger
              // has one, the newest answer the Overview read.
              <RunLine
                brandName={brand.name}
                loading={times === null}
                lastRunAt={times?.lastRunAt ?? known?.lastCheckedAt ?? null}
                nextRunAt={times?.nextRunAt ?? null}
                // Unknown off the Overview: say nothing rather than "No runs yet".
                hasData={known?.hasData ?? true}
                stale={
                  freshness.stale && freshness.lastDataAt
                    ? { lastDataAt: freshness.lastDataAt, paused: freshness.paused }
                    : null
                }
              />
            )}
          </div>
        </HeaderWithAiUsage>

        {canRun && brandId && (
          <RunAllDialog
            brandId={brandId}
            open={confirmRunAll}
            onCancel={() => setConfirmRunAll(false)}
            onConfirm={() => {
              setConfirmRunAll(false);
              void handleRunPrompts();
            }}
          />
        )}

        {/* The tabs, and on their row's right the tab's date range, a thin
            divider and the actions (the redesign's header): the tab's own and
            Reports as icons named on hover, then Run All, the one word button. */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="min-w-0 max-w-full">
            <BrandVisibilityTabs current={tab} prefetch={warm} />
          </div>
          <div
            data-slot="visibility-actions"
            // On a line of its own when the tabs leave no room, still at the right.
            className="ms-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1"
          >
            {/* The tab's date range lands here (TabDateRange), then its own
                actions (Formulas, Export CSV, Copy summary). */}
            <div ref={setDateRangeSlot} className="contents" data-testid="tab-date-range" />
            <div ref={setActionsSlot} className="contents" data-testid="tab-actions" />
            <HeaderIconAction label={t('actions.reports')}>
              <Link
                href="/dashboard/reports"
                aria-label={t('actions.reports')}
                className={cn(
                  buttonVariants({ variant: 'ghost', size: 'icon' }),
                  'text-muted-foreground',
                )}
              >
                <FileChartColumn className="h-4 w-4" />
              </Link>
            </HeaderIconAction>
            {/* Self-host only, for admins and managers. */}
            {canRun && (
              <>
                <HeaderIconAction label={t('actions.testSinglePrompt')}>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t('actions.testSinglePrompt')}
                    onClick={openSinglePrompt}
                    className="text-muted-foreground"
                  >
                    <FlaskConical className="h-4 w-4" />
                  </Button>
                </HeaderIconAction>
                <Button onClick={runAll} disabled={isRunning} className="ms-1 gap-2">
                  {isRunning ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                  {t('actions.runAll')}
                </Button>
              </>
            )}
          </div>
        </div>

        <TrackingProgressBanner
          jobStatus={jobStatus}
          pace={pace}
          firstRun={firstRun}
          onStop={canManage ? handleStopTracking : undefined}
        />
        {!localJobActive && <ServerRunBanner run={cronRun} firstRun={firstRun} />}

        {/* A tab with nothing to show yet says how far the run is (AnswersArrivingNote). */}
        <AnswersArrivingContext.Provider value={arrivingRun}>
          {children}
        </AnswersArrivingContext.Provider>
      </div>

      {brandId && (
        <RunSinglePromptDialog
          brandId={brandId}
          open={showSinglePrompt}
          onClose={() => setShowSinglePrompt(false)}
          onJobStarted={startJob}
        />
      )}
    </BrandVisibilityShellContext.Provider>
  );
}
