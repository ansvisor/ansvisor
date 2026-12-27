'use client';

import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { useBrandStore } from '@/stores/use-brand-store';
import { useUserRole } from '@/hooks/use-user-role';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { useChatAgentic } from '@/components/providers/chat-agentic-provider';
import { useHiddenMenuSections } from '@/components/providers/menu-access-provider';
import { AGENTS_SECTION } from '@/lib/action-center/tabs';
import {
  getPlaybook,
  markPlaybookStepOpened,
  recordPlaybookProgress,
  skipPlaybookStep,
  startPlaybook,
  type PlaybookResults,
  type PlaybookView,
} from '@/lib/actions/playbooks';
import { listBrandMembers, type TeamMember } from '@/lib/actions/team';
import { phaseMessages, playbookFor } from '@/lib/playbooks/definitions';
import { InfoTip } from '@/components/settings/info-tip';
import { playbookFactOf, rememberViewFacts } from '@/lib/action-center/view-facts';
import { numberedSteps, type NumberedStep } from '@/lib/playbooks/board';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ActionCenterHeader } from '../action-center-header';
import { ActionCenterTabs } from '../action-center-tabs';
import { ActionGroup } from '../action-rows';
import { ActionsCard, ActionsLine, BrandFacts, NewActionLink } from '../actions-card';
import { useFillViewFacts } from '../use-view-facts';
import { DoneSteps } from './done-steps';
import { PlaybookChooser } from './playbook-chooser';
import { PlaybookStepRow } from './playbook-step';
import { PlaybookTarget } from './playbook-target';
import { PlaybookBoardView } from './playbook-board';
import { BoardViewToggle } from '@/components/board/view-toggle';
import { readUrlChoice, writeUrlParams } from '@/lib/url-state';
import {
  DEFAULT_PLAYBOOK_VIEW,
  PLAYBOOK_VIEWS,
  type PlaybookView as PlaybookViewChoice,
} from '@/lib/playbooks/board';
import type { PlaybookStep } from '@/lib/playbooks/state';
import { PlaybookActionsContext, type PlaybookActionsValue } from './playbook-step-actions';

type Load =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; brandId: string; playbook: PlaybookView | null };

/** Scroll to a step or phase and mark it for a moment. */
function goTo(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.animate?.([{ backgroundColor: 'var(--muted)' }, { backgroundColor: 'transparent' }], {
    duration: 1600,
  });
}

/**
 * Actions › Playbook: the brand's 14-day road map for its site type's goal,
 * in the card Today and All share. Before it starts, the chooser: the type's
 * three routes, the one its data recommends first
 * (lib/playbooks/recommend.ts), with that route's steps under it. Once
 * started, the route strip (Change route opens the chooser again, the steps
 * done kept), then each phase's open steps as compact rows, worked out from
 * the brand's data (lib/playbooks/state.ts) so none is ticked by hand; the
 * steps done or skipped fold into one line at the end. From day 14 what the
 * playbook added shows above them. Every step's buttons open the page that
 * does the work; admins and managers start, change the route, and skip a
 * step or bring it back.
 *
 * Once started, a List / Board choice sits at the right of the tabs (Plan
 * v3, item 8; `?view=board`, as All keeps it): Board shows the steps in To
 * do, In progress and Done (playbook-board.tsx).
 */
export function PlaybookPage() {
  const t = useTranslations('playbooks');
  const tTabs = useTranslations('actionCenter.tabs');
  const brandId = useBrandStore((s) => s.activeBrandId);
  const brandName = useBrandStore((s) => s.brands.find((b) => b.id === s.activeBrandId)?.name);
  const { canManage } = useUserRole();
  const chatAgentic = useChatAgentic();
  const { canUse } = useFeatureGate();
  const hiddenSections = useHiddenMenuSections();
  const agentsOn = chatAgentic && canUse('ai_agent') && !hiddenSections.has(AGENTS_SECTION);

  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  // The three goals again, from a started playbook ("See all goals"): to
  // look, or to switch. Closed on another brand.
  const [browsingFor, setBrowsingFor] = useState<string | null>(null);
  const browsing = browsingFor !== null && browsingFor === brandId;
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const tBoard = useTranslations('actionCenter.actionsPage.board');
  // List, the default, or Board: ?view=board, as the Actions tab keeps it.
  const [view, setView] = useState<PlaybookViewChoice>(DEFAULT_PLAYBOOK_VIEW);
  const [viewRead, setViewRead] = useState(false);
  useEffect(() => {
    setView(readUrlChoice<PlaybookViewChoice>('view', PLAYBOOK_VIEWS, DEFAULT_PLAYBOOK_VIEW));
    setViewRead(true);
  }, []);
  useEffect(() => {
    if (viewRead) writeUrlParams({ view }, { view: DEFAULT_PLAYBOOK_VIEW });
  }, [viewRead, view]);

  useEffect(() => {
    if (!brandId) return;
    let cancelled = false;
    setLoad((prev) =>
      prev.status === 'ready' && prev.brandId === brandId ? prev : { status: 'loading' },
    );
    getPlaybook(brandId)
      .then((playbook) => {
        if (!cancelled) setLoad({ status: 'ready', brandId, playbook });
      })
      .catch((err: unknown) => {
        console.error('[playbook] could not read the playbook:', err);
        if (!cancelled) setLoad({ status: 'failed' });
      });
    return () => {
      cancelled = true;
    };
  }, [brandId, version]);

  const playbook = load.status === 'ready' && load.brandId === brandId ? load.playbook : null;
  // The Editor's page types are the playbook's site type's.
  const playbookType = playbook?.type ?? 'b2b';

  // The people a step can go to, and whose name an assigned step shows.
  const [members, setMembers] = useState<{ brandId: string; list: TeamMember[] } | null>(null);
  useEffect(() => {
    if (!brandId) return;
    let cancelled = false;
    listBrandMembers(brandId)
      .then((list) => {
        if (!cancelled) setMembers({ brandId, list });
      })
      .catch((err: unknown) => {
        console.error('[playbook] could not read the people:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [brandId]);

  const actions = useMemo<PlaybookActionsValue | null>(
    () =>
      brandId
        ? {
            brandId,
            siteType: playbookType,
            members: members?.brandId === brandId ? members.list : [],
            canManage,
            onChanged: reload,
          }
        : null,
    [brandId, playbookType, members, canManage, reload],
  );

  // What the facts row and the switch say of it; the rest is read when Today hasn't.
  useEffect(() => {
    if (brandId && playbook)
      rememberViewFacts(brandId, { playbook: playbookFactOf(playbook) }, 'playbook');
  }, [brandId, playbook]);
  useFillViewFacts(brandId, FILLED_FACTS);

  // The steps the data shows done since the last visit are recorded once (00585), for their events.
  const started = playbook?.started === true;
  const doneCount = playbook?.complete ?? 0;
  useEffect(() => {
    if (!brandId || !started || !canManage) return;
    // A read-only workspace or the demo brand is refused; nothing on the page depends on it.
    recordPlaybookProgress(brandId).catch(() => {});
  }, [brandId, started, canManage, doneCount]);

  // Opened at a step (Today's row, Chat): go to it once the steps are on the page,
  // the done ones unfolded when it is one of them.
  const [showDone, setShowDone] = useState(false);
  const ready = playbook !== null;
  useEffect(() => {
    if (!ready) return;
    const hash = window.location.hash.slice(1);
    if (!hash.startsWith('playbook-step-')) return;
    if (document.getElementById(hash)) return goTo(hash);
    setShowDone(true);
    const frame = requestAnimationFrame(() => goTo(hash));
    return () => cancelAnimationFrame(frame);
  }, [ready]);

  const write = async (
    run: () => Promise<{ ok: boolean }>,
    done: string | null,
    failed: string,
  ) => {
    setBusy(true);
    try {
      const result = await run();
      if (!result.ok) {
        toast.error(failed);
        return;
      }
      if (done) toast.success(done);
      reload();
    } catch (err) {
      console.error('[playbook] could not save:', err);
      toast.error(failed);
    } finally {
      setBusy(false);
    }
  };

  // Starting, or changing the goal of one started: the steps done stay (startPlaybook).
  const start = (option: string) => {
    if (!playbook || !brandId) return;
    setBrowsingFor(null);
    void write(
      () => startPlaybook(brandId, option),
      playbook.started ? t('page.goalChanged') : t('page.started'),
      playbook.started ? t('page.changeFailed') : t('page.startFailed'),
    );
  };

  // A step's button was followed: only the day-14 report needs to know it was opened from its step.
  const openStep = (step: PlaybookStep) => {
    if (!brandId || !playbook?.started || !canManage) return;
    if (step.done.kind !== 'day') return;
    void markPlaybookStepOpened(brandId, step.key).catch(() => {});
  };
  // The Board is for a started playbook; the chooser and goals stay on the List.
  const hasViews = playbook?.started === true && !browsing;
  const board = hasViews && view === 'board';

  // Before a route is picked, and while looking at the others.
  const choosing = playbook !== null && (!playbook.started || browsing);
  const steps = playbook ? numberedSteps(playbook.phases) : [];
  const complete = steps.filter(({ step }) => step.state === 'done' || step.state === 'skipped');
  const lead = steps.find(({ step }) => step.key === playbook?.next?.key)?.step.key ?? null;
  const row = ({ step, n }: NumberedStep) => (
    <PlaybookStepRow
      key={step.key}
      step={step}
      badge={n}
      lead={playbook?.started === true && step.key === lead}
      canManage={canManage}
      agentsOn={agentsOn}
      busy={busy}
      onSkip={(skipped) =>
        void write(() => skipPlaybookStep(brandId!, step.key, skipped), null, t('page.skipFailed'))
      }
      onOpen={() => openStep(step)}
    />
  );

  return (
    <div className="space-y-6">
      <ActionCenterHeader
        page={tTabs('playbook')}
        subtitle={<ActionsLine brandId={brandId} brand={brandName ?? null} />}
      />
      <ActionCenterTabs
        actions={
          hasViews ? (
            <BoardViewToggle
              view={view}
              onChange={setView}
              label={tBoard('viewLabel')}
              labels={{ list: tBoard('view.list'), board: tBoard('view.board') }}
              actionPrefix="playbook.view"
            />
          ) : undefined
        }
      />
      <div className="space-y-4">
        <BrandFacts brandId={brandId} />
        <ActionsCard brandId={brandId} view="playbook" aside={<NewActionLink />}>
          {!brandId ? (
            <p className="text-sm text-muted-foreground">{t('page.noBrand')}</p>
          ) : load.status === 'failed' ? (
            <div className="space-y-3 rounded-lg border p-4" data-playbook="failed">
              <p className="text-sm text-muted-foreground">{t('page.loadFailed')}</p>
              <Button variant="outline" size="sm" onClick={reload}>
                {t('page.retry')}
              </Button>
            </div>
          ) : load.status === 'loading' || (load.status === 'ready' && load.brandId !== brandId) ? (
            <PlaybookSkeleton />
          ) : !playbook ? (
            <p className="text-sm text-muted-foreground">{t('page.loadFailed')}</p>
          ) : (
            <PlaybookActionsContext.Provider value={actions}>
              <div className="space-y-4" data-playbook={playbook.option.key}>
                {choosing ? (
                  <PlaybookChooser
                    type={playbook.type}
                    brandName={brandName ?? null}
                    recommendation={playbook.recommendation}
                    canStart={canManage}
                    busy={busy}
                    onStart={start}
                    current={playbook.started ? playbook.option.key : undefined}
                    onBack={playbook.started ? () => setBrowsingFor(null) : undefined}
                  />
                ) : (
                  <RouteStrip
                    playbook={playbook}
                    canChange={canManage}
                    onSeeRoutes={() => setBrowsingFor(brandId)}
                  />
                )}
                {board ? (
                  <PlaybookBoardView playbook={playbook} agentsOn={agentsOn} onOpen={openStep} />
                ) : browsing ? null : (
                  <>
                    {playbook.started && playbook.results && (
                      <ResultsCard results={playbook.results} day={playbook.day} />
                    )}
                    {playbook.started && !playbook.next && (
                      <p className="text-sm">{t('page.allDone')}</p>
                    )}
                    {playbook.phases.map((phase) => {
                      const open = steps.filter(
                        (s) => s.phase === phase.phase && !complete.includes(s),
                      );
                      if (open.length === 0) return null;
                      return (
                        <ActionGroup
                          key={phase.phase}
                          id={`playbook-phase-${phase.phase}`}
                          part={`phase-${phase.phase}`}
                          title={t(phaseMessages(playbook.type, phase.phase).name)}
                          aside={t('page.phaseCount', {
                            complete: phase.complete,
                            total: phase.steps.length,
                          })}
                        >
                          <ul className="space-y-1.5">{open.map(row)}</ul>
                        </ActionGroup>
                      );
                    })}
                    <DoneSteps count={complete.length} shown={showDone} onShow={setShowDone}>
                      {complete.map(row)}
                    </DoneSteps>
                  </>
                )}
              </div>
            </PlaybookActionsContext.Provider>
          )}
        </ActionsCard>
      </div>
    </div>
  );
}

/** What the facts row needs beside the playbook, which this page reads itself. */
const FILLED_FACTS = ['overview', 'standing'] as const;

/**
 * The goal and the route to it, on one quiet strip: the goal, the route and
 * the way to change it (the routes side by side), the steps done and the
 * day of 14, and the route's target when it has one (PlaybookTarget: the
 * next brand above's share, or the team's own). What measures the goal sits
 * behind the (i).
 */
function RouteStrip({
  playbook,
  canChange,
  onSeeRoutes,
}: {
  playbook: PlaybookView;
  canChange: boolean;
  /** The routes side by side, to look or switch. */
  onSeeRoutes: () => void;
}) {
  const t = useTranslations('playbooks');
  const tViews = useTranslations('actionCenter.views');
  const actions = useContext(PlaybookActionsContext);
  const { complete, total } = playbook;
  const outcome = playbookFor(playbook.type).outcome;
  const goal = t(`outcomes.${outcome}.name`);
  return (
    <section
      aria-labelledby="playbook-goal-title"
      data-playbook-route={playbook.option.key}
      className="space-y-2 rounded-lg bg-muted/60 px-4 py-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="min-w-0 space-y-0.5">
          <h3
            id="playbook-goal-title"
            className="flex flex-wrap items-center gap-1.5 text-sm font-semibold"
          >
            {goal}
            <InfoTip
              label={goal}
              text={[t(`outcomes.${outcome}.about`), t(`outcomes.${outcome}.measure`)]}
            />
          </h3>
          <p className="flex flex-wrap gap-x-1.5 text-[13px] text-muted-foreground">
            <span>{tViews('route', { route: t(`options.${playbook.option.key}.short`) })}</span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={onSeeRoutes}
              data-see-all-goals
              className="underline underline-offset-2 hover:text-foreground"
            >
              {canChange ? tViews('changeRoute') : t('page.seeAllRoutes')}
            </button>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
          <span className="font-medium tabular-nums">
            {t('page.doneCount', { complete, total })}
          </span>
          <span
            className="block h-1.5 w-28 overflow-hidden rounded-full bg-foreground/10"
            role="progressbar"
            aria-label={t('page.doneCount', { complete, total })}
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={complete}
          >
            <span
              className="block h-full rounded-full bg-emerald-600 dark:bg-emerald-500"
              style={{ width: `${total ? (complete / total) * 100 : 0}%` }}
            />
          </span>
          {playbook.day !== null && (
            <span data-playbook-day className="text-muted-foreground">
              {t('page.day', { day: Math.min(playbook.day, 14) })}
            </span>
          )}
        </div>
      </div>
      {playbook.target && actions && (
        <PlaybookTarget
          brandId={actions.brandId}
          fromData={playbook.target.fromData}
          team={playbook.target.team}
          members={actions.members}
          canEdit={canChange}
          onChanged={actions.onChanged}
        />
      )}
    </section>
  );
}

/**
 * What the brand did since the playbook started, measured from its data:
 * the prompts it tracks (from what it tracked then), the pages made ready,
 * agent runs and audits. From day 14 it is the day-14 result the goal's
 * last step asks to share.
 */
function ResultsCard({ results, day }: { results: PlaybookResults; day: number | null }) {
  const t = useTranslations('playbooks.results');
  const final = (day ?? 0) >= 14;
  const stats: { key: string; label: string; value: string }[] = [
    {
      key: 'prompts',
      label: t('prompts'),
      value:
        results.promptsAtStart !== null && results.promptsAtStart !== results.promptsNow
          ? t('fromTo', { from: results.promptsAtStart, to: results.promptsNow })
          : String(results.promptsNow),
    },
    { key: 'pages', label: t('pages'), value: String(results.pages) },
    { key: 'agentRuns', label: t('agentRuns'), value: String(results.agentRuns) },
    { key: 'audits', label: t('audits'), value: String(results.audits) },
  ];
  return (
    <section
      aria-labelledby="playbook-results-title"
      className="space-y-3 rounded-lg border p-4"
      data-playbook-results={final ? 'day14' : 'so-far'}
    >
      <div className="space-y-1">
        <h3 id="playbook-results-title" className="text-sm font-semibold">
          {final ? t('titleDay14') : t('title')}
        </h3>
        <p className="text-sm text-muted-foreground">{final ? t('aboutDay14') : t('about')}</p>
      </div>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-3">
        {stats.map((stat) => (
          <div key={stat.key} className="rounded-lg bg-muted/50 px-4 py-3" data-result={stat.key}>
            <dt className="text-sm text-muted-foreground">{stat.label}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{stat.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** The playbook reading: the route strip and a phase's rows at their final shape. */
function PlaybookSkeleton() {
  return (
    <div className="space-y-4" aria-hidden="true" data-skeleton="playbook">
      <Skeleton className="h-16 w-full rounded-lg" />
      <div className="space-y-1.5">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[62px] w-full rounded-lg" />
        ))}
      </div>
    </div>
  );
}
