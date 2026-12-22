'use client';

import { Fragment, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ArrowRight, Check, Info, Star } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { useBrandStore } from '@/stores/use-brand-store';
import { rememberPlaybookDone } from '@/lib/playbooks/done-tab';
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
import type { PlaybookPhaseStatus } from '@/lib/playbooks/state';
import type { SiteType } from '@/lib/content/page-types';
import { playbookPhaseTone } from '@/lib/playbooks/phase-tone';
import { KPI_TREND_TINTS } from '@/app/[locale]/(dashboard)/dashboard/(brand-visibility)/insights/_kpi-cards';
import { Button } from '@/components/ui/button';
import { GoalCard, GoalEyebrow, goalMainButton } from '@/components/ui/goal-card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { ActionCenterHeader } from '../action-center-header';
import { ActionCenterTabs } from '../action-center-tabs';
import { PlaybookChooser, RecommendationReason } from './playbook-chooser';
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
 * Action Center › Playbook, the first tab (owner 2026-12-04): the brand's
 * 14-day road map for its site type's goal. Before it starts, the chooser:
 * the type's three goals, the one its data recommends first
 * (lib/playbooks/recommend.ts), each started from its card, with the
 * recommended goal's steps under it. Once started, the goal card (the goal,
 * steps done, the next step and the other goals to change to, the steps
 * done kept), the four phases, then each phase's steps, worked out from the
 * brand's data (lib/playbooks/state.ts) so none is ticked by hand. Every
 * step's buttons open the page that does the work; admins and managers
 * start, change the goal, and skip a step or bring it back.
 *
 * Once started, a List / Board choice sits at the right of the tabs (Plan
 * v3, item 8; `?view=board`, as the Actions tab keeps it). List, the
 * default, is the page above; Board shows the goal and the steps in To do,
 * In progress and Done (playbook-board.tsx).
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

  // Every step done: the tab steps aside to the row's end (lib/playbooks/done-tab.ts).
  const allDone = playbook ? playbook.started && !playbook.next : null;
  useEffect(() => {
    if (brandId && allDone !== null) rememberPlaybookDone(brandId, allDone);
  }, [brandId, allDone]);

  // The steps the data shows done since the last visit are recorded once (00585), for their events.
  const started = playbook?.started === true;
  const doneCount = playbook?.complete ?? 0;
  useEffect(() => {
    if (!brandId || !started || !canManage) return;
    // A read-only workspace or the demo brand is refused; nothing on the page depends on it.
    recordPlaybookProgress(brandId).catch(() => {});
  }, [brandId, started, canManage, doneCount]);

  // Opened at a step (Today's card, Chat): go to it once the steps are on the page.
  const ready = playbook !== null;
  useEffect(() => {
    if (!ready) return;
    const hash = window.location.hash.slice(1);
    if (hash.startsWith('playbook-step-')) goTo(hash);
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

  return (
    <div className="space-y-6">
      <ActionCenterHeader page={tTabs('playbook')} subtitle={t('page.subtitle')} />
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
      {!brandId ? (
        <p className="text-sm text-muted-foreground">{t('page.noBrand')}</p>
      ) : load.status === 'failed' ? (
        <div className="space-y-3 rounded-xl border bg-card p-5" data-playbook="failed">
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
            {board ? (
              <PlaybookBoardView playbook={playbook} agentsOn={agentsOn} onOpen={openStep} />
            ) : playbook.started && browsing ? (
              <PlaybookChooser
                type={playbook.type}
                brandName={brandName ?? null}
                recommendation={playbook.recommendation}
                canStart={canManage}
                busy={busy}
                onStart={start}
                current={playbook.option.key}
                onBack={() => setBrowsingFor(null)}
              />
            ) : playbook.started ? (
              <PlaybookGoalCard
                playbook={playbook}
                brandName={brandName ?? null}
                canChange={canManage}
                busy={busy}
                onChange={start}
                onSeeAll={() => setBrowsingFor(brandId)}
              />
            ) : (
              <PlaybookChooser
                type={playbook.type}
                brandName={brandName ?? null}
                recommendation={playbook.recommendation}
                canStart={canManage}
                busy={busy}
                onStart={start}
              />
            )}
            {!board && !browsing && playbook.started && playbook.results && (
              <ResultsCard results={playbook.results} day={playbook.day} />
            )}
            {!board && !browsing && <PhaseStrip type={playbook.type} phases={playbook.phases} />}
            {!board &&
              !browsing &&
              playbook.phases.map((phase, index) => (
                <PhaseSection
                  key={phase.phase}
                  type={playbook.type}
                  phase={phase}
                  n={index + 1}
                  canManage={canManage}
                  agentsOn={agentsOn}
                  busy={busy}
                  onSkip={(step, skipped) =>
                    void write(
                      () => skipPlaybookStep(brandId, step, skipped),
                      null,
                      t('page.skipFailed'),
                    )
                  }
                  onOpen={openStep}
                />
              ))}
          </div>
        </PlaybookActionsContext.Provider>
      )}
    </div>
  );
}

/**
 * The playbook's goal, on the shared dark goal card (as on Competitors and
 * Visibility), kept short (owner, 11 Dec 2026): the site type's one goal
 * (its outcome, owner 22 Dec 2026), one line on it, what measures it and the
 * day, the chosen route's target (PlaybookTarget: the next brand above's
 * share, or the team's own), then the routes as one segmented control whose
 * details open on hover, so the next step stands out.
 */
function PlaybookGoalCard({
  playbook,
  brandName,
  canChange,
  busy,
  onChange,
  onSeeAll,
}: {
  playbook: PlaybookView;
  brandName: string | null;
  canChange: boolean;
  busy: boolean;
  onChange: (option: string) => void;
  /** The three routes side by side again, to look or switch. */
  onSeeAll: () => void;
}) {
  const t = useTranslations('playbooks');
  const actions = useContext(PlaybookActionsContext);
  const { option, next, complete, total } = playbook;
  const type = t(`types.${playbook.type}`);
  const outcome = playbookFor(playbook.type).outcome;
  return (
    <GoalCard
      aria-labelledby="playbook-goal-title"
      className="grid gap-4 md:grid-cols-[minmax(0,1fr)_260px]"
    >
      <div className="min-w-0 space-y-1.5">
        <GoalEyebrow>
          {brandName
            ? t('page.eyebrowBrand', { type, brand: brandName })
            : t('page.eyebrow', { type })}
        </GoalEyebrow>
        <h2 id="playbook-goal-title" className="text-lg font-bold tracking-tight">
          {t(`outcomes.${outcome}.name`)}
        </h2>
        <p className="max-w-2xl text-sm text-foreground/75">{t(`outcomes.${outcome}.about`)}</p>
        <p className="text-xs text-muted-foreground">
          <span className="font-medium text-foreground/90">{t(`outcomes.${outcome}.measure`)}</span>
          {playbook.day !== null && (
            <>
              {' · '}
              <span data-playbook-day>{t('page.day', { day: Math.min(playbook.day, 14) })}</span>
            </>
          )}
        </p>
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
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-2">
          {canChange && (
            <div className="flex flex-wrap items-center gap-2">
              <span aria-hidden className="text-sm font-semibold whitespace-nowrap text-foreground">
                {t('page.route')}
              </span>
              <div
                role="group"
                aria-label={t('page.route')}
                className="inline-flex flex-wrap gap-0.5 rounded-full border bg-muted/50 p-[3px]"
                data-goal-options
              >
                {playbookFor(playbook.type).options.map((o) => {
                  const current = o.key === option.key;
                  const recommended = o.key === playbook.recommendation.option;
                  const about = `playbook-goal-${o.key}-about`;
                  // The details: on hover, and as the button's description.
                  const details = (
                    <>
                      <span className="block font-semibold">{t(`options.${o.key}.name`)}</span>
                      <span className="block">{t(`options.${o.key}.about`)}</span>
                      {recommended && (
                        <span className="block" data-reason>
                          {t('page.recommendedBecause', {
                            goal: t(`options.${o.key}.name`),
                          })}{' '}
                          <RecommendationReason recommendation={playbook.recommendation} />
                        </span>
                      )}
                      {!current && <span className="block">{t('page.keptHint')}</span>}
                    </>
                  );
                  return (
                    <Fragment key={o.key}>
                      <Tooltip>
                        <TooltipTrigger
                          delay={150}
                          closeDelay={0}
                          render={
                            <button
                              type="button"
                              aria-pressed={current}
                              aria-describedby={about}
                              aria-disabled={current || undefined}
                              disabled={busy}
                              onClick={() => {
                                if (!current) onChange(o.key);
                              }}
                              data-goal-option={o.key}
                              className={cn(
                                'inline-flex h-[30px] items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium whitespace-nowrap transition-colors',
                                current
                                  ? 'bg-foreground font-semibold text-background shadow-sm'
                                  : 'text-foreground hover:bg-foreground/10',
                              )}
                            />
                          }
                        >
                          {current && <Check aria-hidden className="size-3.5" strokeWidth={2.5} />}
                          {t(`options.${o.key}.short`)}
                          {recommended && (
                            <>
                              <Star aria-hidden className="size-3 fill-current text-gold" />
                              <span className="sr-only">{t('page.recommended')}</span>
                            </>
                          )}
                        </TooltipTrigger>
                        <TooltipContent side="bottom" className="max-w-72 space-y-1 text-start">
                          {details}
                        </TooltipContent>
                      </Tooltip>
                      <span id={about} hidden>
                        {details}
                      </span>
                    </Fragment>
                  );
                })}
              </div>
              <Tooltip>
                <TooltipTrigger
                  delay={150}
                  closeDelay={0}
                  render={
                    <button
                      type="button"
                      aria-label={t('page.routeInfo')}
                      data-route-info
                      className="inline-flex size-5 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
                    />
                  }
                >
                  <Info aria-hidden className="size-4" />
                </TooltipTrigger>
                <TooltipContent side="bottom" className="max-w-72 text-start">
                  {t('page.routeInfo')}
                </TooltipContent>
              </Tooltip>
            </div>
          )}
          <button
            type="button"
            onClick={onSeeAll}
            data-see-all-goals
            className="inline-flex items-center gap-1 text-[13px] font-medium whitespace-nowrap text-foreground underline underline-offset-4 hover:no-underline"
          >
            {t('page.seeAllRoutes')}
            <ArrowRight className="h-3 w-3" aria-hidden />
          </button>
        </div>
      </div>
      <div className="space-y-2.5 md:border-s md:ps-5">
        <p className="text-sm text-muted-foreground">{t('page.doneCount', { complete, total })}</p>
        <div
          className="h-1.5 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={complete}
        >
          <div
            className="h-full rounded-full bg-emerald-600 dark:bg-emerald-500"
            style={{ width: `${total ? (complete / total) * 100 : 0}%` }}
          />
        </div>
        {next ? (
          <>
            <div className="space-y-0.5">
              <p className="text-xs text-muted-foreground">
                {t('page.next', { owner: t(`owners.${next.owner}`) })}
              </p>
              <p className="text-sm font-semibold" data-playbook-next={next.key}>
                {t(`steps.${next.key}.title`)}
              </p>
            </div>
            <Button
              size="sm"
              className={goalMainButton}
              onClick={() => goTo(`playbook-step-${next.key}`)}
            >
              {t('page.goToNext')}
              <ArrowRight />
            </Button>
          </>
        ) : (
          <p className="text-sm">{t('page.allDone')}</p>
        )}
      </div>
    </GoalCard>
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
      className="space-y-3 rounded-xl border bg-card p-5"
      data-playbook-results={final ? 'day14' : 'so-far'}
    >
      <div className="space-y-1">
        <h2 id="playbook-results-title" className="text-lg font-semibold tracking-tight">
          {final ? t('titleDay14') : t('title')}
        </h2>
        <p className="text-sm text-muted-foreground">{final ? t('aboutDay14') : t('about')}</p>
      </div>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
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

/** Where a phase stands: done, or how many of its steps are. */
function phaseStatus(phase: PlaybookPhaseStatus, t: ReturnType<typeof useTranslations>) {
  return phase.complete === phase.steps.length
    ? t('page.phaseDone')
    : t('page.phaseCount', { complete: phase.complete, total: phase.steps.length });
}

function PhaseStrip({ type, phases }: { type: SiteType; phases: PlaybookPhaseStatus[] }) {
  const t = useTranslations('playbooks');
  const current = phases.find((p) => p.complete < p.steps.length)?.phase;
  return (
    <nav
      aria-label={t('page.subtitle')}
      className="grid grid-cols-2 gap-2 md:grid-cols-4"
      data-playbook-phases
    >
      {phases.map((phase, index) => {
        const tone = playbookPhaseTone(phase, phase.phase === current);
        return (
          <button
            key={phase.phase}
            type="button"
            onClick={() => goTo(`playbook-phase-${phase.phase}`)}
            aria-current={phase.phase === current ? 'step' : undefined}
            data-tone={tone}
            className={cn(
              'relative flex flex-col items-start gap-0.5 overflow-hidden rounded-xl border bg-card px-4 py-3 text-start hover:bg-muted/60',
              KPI_TREND_TINTS[tone].card,
              phase.phase === current && 'border-primary',
            )}
          >
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {t('page.phaseShort', { n: index + 1 })}
            </span>
            <span className="text-[15px] font-semibold">
              {t(phaseMessages(type, phase.phase).name)}
            </span>
            <span className="text-sm text-muted-foreground">{phaseStatus(phase, t)}</span>
          </button>
        );
      })}
    </nav>
  );
}

function PhaseSection({
  type,
  phase,
  n,
  canManage,
  agentsOn,
  busy,
  onSkip,
  onOpen,
}: {
  type: SiteType;
  phase: PlaybookPhaseStatus;
  n: number;
  canManage: boolean;
  agentsOn: boolean;
  busy: boolean;
  onSkip: (step: string, skipped: boolean) => void;
  onOpen: (step: PlaybookPhaseStatus['steps'][number]) => void;
}) {
  const t = useTranslations('playbooks');
  const [showDone, setShowDone] = useState(false);
  const done = phase.steps.filter((s) => s.state === 'done');
  // Done steps fold away while others are left, so what's open leads.
  const fold = done.length > 0 && done.length < phase.steps.length;
  const shown = fold && !showDone ? phase.steps.filter((s) => s.state !== 'done') : phase.steps;
  const titleId = `playbook-phase-${phase.phase}-title`;
  return (
    <section
      id={`playbook-phase-${phase.phase}`}
      aria-labelledby={titleId}
      data-phase={phase.phase}
      className="scroll-mt-24 rounded-xl border bg-card"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 border-b px-5 py-4">
        <div className="min-w-0 space-y-1">
          <h2 id={titleId} className="text-lg font-semibold tracking-tight">
            {t('page.phase', { n, name: t(phaseMessages(type, phase.phase).name) })}
          </h2>
          <p className="max-w-prose text-sm text-muted-foreground">
            {t(phaseMessages(type, phase.phase).about)}
          </p>
        </div>
        <span className="inline-flex h-6 shrink-0 items-center rounded-full bg-muted px-2.5 text-xs font-medium tabular-nums">
          {phaseStatus(phase, t)}
        </span>
      </div>
      <ul className="px-5">
        {shown.map((step) => (
          <PlaybookStepRow
            key={step.key}
            step={step}
            canManage={canManage}
            agentsOn={agentsOn}
            busy={busy}
            onSkip={(skipped) => onSkip(step.key, skipped)}
            onOpen={() => onOpen(step)}
          />
        ))}
      </ul>
      {fold && (
        <button
          type="button"
          onClick={() => setShowDone((v) => !v)}
          className="mx-5 mb-4 text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground"
          data-show-done
        >
          {showDone ? t('page.hideDone') : t('page.showDone', { count: done.length })}
        </button>
      )}
    </section>
  );
}

/** The playbook reading: the goal card, the phases and a phase's rows at their final shape. */
function PlaybookSkeleton() {
  return (
    <div className="space-y-4" aria-hidden="true" data-skeleton="playbook">
      <Skeleton className="h-44 w-full rounded-xl" />
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[72px] rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}
