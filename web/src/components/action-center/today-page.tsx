'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useBrandStore } from '@/stores/use-brand-store';
import { getTodayStart, type TodayStart } from '@/lib/actions/today-start';
import { getTodayFirstDay } from '@/lib/actions/today-first-day';
import { getTodayEnded, getTodayLastWeek } from '@/lib/actions/today-week';
import { getPlaybook } from '@/lib/actions/playbooks';
import { isMondayIn } from '@/lib/action-center/last-week';
import { useUpgradeDialog } from '@/components/providers/upgrade-gate';
import { topicCardTime } from '@/lib/action-center/topic-card';
import type { FocusCard } from '@/lib/actions/today-focus';
import { viewerTimeZone } from '@/lib/time-zone';
import { useChatPageContext } from '@/components/chat/panel/chat-panel-context';
import { actionCode } from '@/lib/action-center/action-ref';
import { actionTexts } from '@/lib/action-center/display';
import type { WaitingRow } from '@/lib/action-center/waiting';
import { playbookFactOf, rememberViewFacts } from '@/lib/action-center/view-facts';
import { viewRows, type ChatPageViewRow } from '@/lib/chat/page-view';
import { ActionCenterHeader } from './action-center-header';
import { ActionCenterTabs } from './action-center-tabs';
import { ActionsCard, ActionsLine, BrandFacts, FactsRow, NewActionLink } from './actions-card';
import { BoardViewToggle } from '@/components/board/view-toggle';
import { readUrlChoice, writeUrlParams } from '@/lib/url-state';
import { DEFAULT_TODAY_VIEW, TODAY_VIEWS, type TodayView } from '@/lib/action-center/today-board';
import { Skeleton } from '@/components/ui/skeleton';
import { TodayBoardView } from './today/today-board';
import { FirstDayView } from './today/first-day';
import { ConversionSetupLine } from './today/conversion-setup-line';
import { AiRevenueLine } from './today/ai-revenue-line';
import { DataStatusSection } from './today/data-status';
import { FocusSection, FocusSkeleton } from './today/focus-section';
import { NextStepsSection, nextPlaybookSteps, openSetupSteps } from './today/next-steps';
import { TopicCard } from './today/topic-card';
import { NewAreasStep } from './today/new-areas-step';
import { WaitingSection } from './today/waiting-section';
import {
  EndedAside,
  EndedChatNote,
  LastWeekSection,
  TrialFoundSection,
  choosePlan,
  useEndedFacts,
  usePausedSince,
} from './today/week-and-ended';
import { KeptPlace } from './today/kept-place';
import { useTodayPart, useTodayRead, useTodayVisit, type TodayVisitPart } from './today/use-today';

/**
 * Which Today the brand gets: read-only after the plan or trial ended, its
 * first day before its first run is stamped, else the normal day (with
 * Last week on the person's Monday). Undecided while the overview reads.
 */
type TodayMode = 'loading' | 'ended' | 'day1' | 'normal';

/** The parts a visit waits on before it counts as seen, by mode. */
const VISIT_PARTS: Record<TodayMode, readonly TodayVisitPart[]> = {
  loading: [],
  ended: ['focus'],
  day1: ['prompts'],
  normal: ['focus', 'waiting'],
};

/** On the normal day's Board, only the focus reads before the visit counts. */
const BOARD_VISIT_PARTS: readonly TodayVisitPart[] = ['focus'];

/**
 * Today's reads when the call itself failed: every part failed, so each
 * part stays away, as when its own read fails.
 */
function startFailed(): TodayStart {
  const failed = Promise.reject(new Error('Today could not be read'));
  failed.catch(() => {});
  return {
    overview: failed,
    state: failed,
    focus: failed,
    changes: failed,
    waiting: failed,
    setup: failed,
    standing: failed,
    playbook: failed,
    dataStatus: failed,
    conversionSetup: failed,
    revenue: failed,
  };
}

/**
 * Actions › Today, where the Action Center opens (owner, 27 Dec 2026: one
 * list for the work): under the facts row, the Actions card with what waits
 * for the person's OK, the three actions to do first, and the playbook's
 * next steps. Under the card, only when they have something to say: what AI
 * visitors brought yesterday (AiRevenueLine) or the line to set measuring up
 * (ConversionSetupLine), Monday's Last week, a new area to track, and, while
 * there is no action to do, the findings being watched (they are at the top
 * of Signals otherwise). A brand's first day, before its first run is
 * stamped, lists its setup instead (FirstDayView). After the plan or trial
 * ended it is read-only: what the trial found, the focus waiting for a plan,
 * and Choose a plan. The reads start together on the server in one call
 * (getTodayStart), since the browser runs Server Actions one at a time. The
 * card's first two groups come in together, so none pushes the other down.
 */
export function TodayPage() {
  const brandId = useBrandStore((s) => s.activeBrandId);
  const brandName = useBrandStore((s) => s.brands.find((b) => b.id === s.activeBrandId)?.name);
  const upgrade = useUpgradeDialog();
  const ended = Boolean(upgrade?.isLocked && upgrade.reason === 'ended' && !upgrade.isDemo);
  const start = useTodayRead(brandId ? `${brandId}|${ended}` : null, () =>
    getTodayStart(brandId!, viewerTimeZone(), null, ended).catch(startFailed),
  );
  const parts = start.status === 'ready' ? start.data : null;
  const overview = useTodayRead(parts?.overview ?? null, () => parts!.overview);
  const ready = overview.status === 'ready' ? overview.data : null;
  const mode: TodayMode = ended
    ? 'ended'
    : overview.status === 'loading'
      ? 'loading'
      : ready?.lastRunAt === null
        ? 'day1'
        : 'normal';
  const zone = ready?.zone ?? viewerTimeZone();
  const monday = mode === 'normal' && overview.status === 'ready' && isMondayIn(new Date(), zone);
  const day1 = mode === 'day1';

  const personState = useTodayRead(parts?.state ?? null, () => parts!.state);
  // List, the default, or Board (Plan v3, item 8): ?view=board, as All keeps it.
  const [view, setView] = useState<TodayView>(DEFAULT_TODAY_VIEW);
  const [viewRead, setViewRead] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one read of the URL after mount
    setView(readUrlChoice<TodayView>('view', TODAY_VIEWS, DEFAULT_TODAY_VIEW));
    setViewRead(true);
  }, []);
  useEffect(() => {
    if (viewRead) writeUrlParams({ view }, { view: DEFAULT_TODAY_VIEW });
  }, [viewRead, view]);
  const tBoard = useTranslations('actionCenter.actionsPage.board');
  const hasViews = mode === 'normal' || mode === 'loading';
  const board = hasViews && view === 'board';
  const visit = useTodayVisit(
    brandId,
    personState,
    board && mode === 'normal' ? BOARD_VISIT_PARTS : VISIT_PARTS[mode],
    () => ({
      state: mode === 'day1' || mode === 'ended' ? mode : monday ? 'monday' : 'normal',
      ...(board ? { view: 'board' } : {}),
    }),
  );
  // The normal day's parts, once the overview says it is one.
  const day = mode === 'normal' ? parts : null;
  const [playbookVersion, setPlaybookVersion] = useState(0);
  const reloadPlaybook = useCallback(() => setPlaybookVersion((v) => v + 1), []);
  const playbookRead = useTodayPart(
    mode === 'normal' || day1 ? (parts?.playbook ?? null) : null,
    () => getPlaybook(brandId!),
    playbookVersion,
  );
  const playbook = playbookRead.status === 'ready' ? playbookRead.data : null;
  const standing = useTodayRead(day?.standing ?? null, () => day!.standing);
  const [firstDayVersion, setFirstDayVersion] = useState(0);
  const reloadFirstDay = useCallback(() => setFirstDayVersion((v) => v + 1), []);
  const firstDay = useTodayRead(
    day1 ? brandId : null,
    () => getTodayFirstDay(brandId!),
    firstDayVersion,
  );
  const lastWeek = useTodayRead(monday ? brandId : null, () =>
    getTodayLastWeek(brandId!, viewerTimeZone()),
  );
  const week = lastWeek.status === 'ready' ? lastWeek.data : null;
  const endedRead = useTodayRead(mode === 'ended' ? brandId : null, () => getTodayEnded(brandId!));
  const endedFacts = useEndedFacts(endedRead);
  const pausedSince = usePausedSince(endedRead);
  const tEnded = useTranslations('actionCenter.today.ended');
  const onChoosePlan = () => choosePlan(upgrade?.openUpgrade ?? (() => {}));

  // The two groups that come first, kept with their brand, so after a brand switch the last
  // brand's rows never count: undefined while they read.
  const [focusRead, setFocusRead] = useState<{ brandId: string; cards: FocusCard[] | null }>();
  const [waitingRead, setWaitingRead] = useState<{ brandId: string; rows: WaitingRow[] }>();
  const onFocusCards = useCallback(
    (cards: FocusCard[] | null) => {
      if (brandId) setFocusRead({ brandId, cards });
    },
    [brandId],
  );
  const onWaitingRows = useCallback(
    (rows: WaitingRow[] | null) => {
      if (brandId && rows) setWaitingRead({ brandId, rows });
    },
    [brandId],
  );
  const focusCards = brandId && focusRead?.brandId === brandId ? focusRead.cards : undefined;
  const waitingRows = brandId && waitingRead?.brandId === brandId ? waitingRead.rows : undefined;
  const groupsReading = focusCards === undefined || waitingRows === undefined;

  // What the facts row and the switch say, here and on the Playbook and All.
  useEffect(() => {
    if (!brandId || !ready) return;
    rememberViewFacts(
      brandId,
      {
        lastRunAt: ready.lastRunAt,
        zone: ready.zone,
        doneThisWeek: ready.doneThisWeek,
        measuring: ready.measuring ?? null,
        openActions: ready.openActions,
      },
      'overview',
    );
  }, [brandId, ready]);
  const standingData = standing.status === 'ready' ? standing.data : null;
  const standingDone = standing.status !== 'loading';
  useEffect(() => {
    if (brandId && standingDone) rememberViewFacts(brandId, { standing: standingData }, 'standing');
  }, [brandId, standingDone, standingData]);
  const playbookDone = playbookRead.status !== 'loading';
  useEffect(() => {
    if (brandId && playbookDone)
      rememberViewFacts(brandId, { playbook: playbookFactOf(playbook) }, 'playbook');
  }, [brandId, playbookDone, playbook]);
  const nextRows = useMemo(
    () => (playbook ? (playbook.started ? nextPlaybookSteps(playbook).length : 1) : 0),
    [playbook],
  );
  const checkRow = firstDay.status === 'ready' && !firstDay.data.checked ? 1 : 0;
  const rows = day1
    ? playbookDone && firstDay.status !== 'loading'
      ? openSetupSteps(playbook).length + checkRow + (playbook && !playbook.started ? 1 : 0)
      : null
    : mode === 'normal' && !groupsReading && playbookDone
      ? (focusCards?.length ?? 0) + (waitingRows?.length ?? 0) + nextRows
      : null;
  useEffect(() => {
    if (brandId && rows !== null) rememberViewFacts(brandId, { todayRows: rows });
  }, [brandId, rows]);

  // What Chat's side panel sees of Today (the owner's plan of 2026-11-16, step 9): each group's
  // rows once it has read, in the page's order, by the code each shows (a draft by id), each
  // with the group it is in; never read again for it.
  const tTexts = useTranslations('actionCenter.actionTexts');
  const tTabs = useTranslations('actionCenter.tabs');
  const tViews = useTranslations('actionCenter.views');
  const tGroups = useTranslations('actionCenter.views.groups');
  const inPart = (part: string, title: string) => `${part}: ${title}`;
  const chatRows: ChatPageViewRow[] = [
    ...(mode === 'normal'
      ? viewRows(waitingRows ?? null, (row) =>
          row.type === 'due' || row.type === 'reminder'
            ? {
                ref: actionCode(row.item.action),
                label: inPart(tGroups('waiting'), actionTexts(row.item.action, tTexts).title),
              }
            : row.type === 'drafts'
              ? { ref: row.draftId, label: inPart(tGroups('waiting'), row.title) }
              : { ref: null, label: null },
        )
      : []),
    ...viewRows(focusCards ?? null, (card) => ({
      ref: actionCode(card.action),
      label: inPart(tGroups('first'), actionTexts(card.action, tTexts).title),
    })),
  ];
  useChatPageContext(
    brandId
      ? {
          pageName: tTabs('today'),
          view: chatRows.length > 0 ? { rows: chatRows.slice(0, 100) } : {},
        }
      : null,
  );

  // What still reads under the card: its place is kept until all of it is in.
  const revenuePart = useTodayPart(day?.revenue ?? null);
  const conversionPart = useTodayPart(day?.conversionSetup ?? null);
  const linesReading =
    revenuePart.status === 'loading' ||
    conversionPart.status === 'loading' ||
    (monday && lastWeek.status === 'loading');

  const subtitle = day1 ? (
    <WelcomeLine
      brand={brandName ?? null}
      firstName={firstDay.status === 'ready' ? firstDay.data.firstName : null}
      engines={firstDay.status === 'ready' ? firstDay.data.engines : []}
    />
  ) : (
    <ActionsLine
      brandId={brandId}
      brand={brandName ?? null}
      paused={mode === 'ended' ? pausedSince : null}
    />
  );

  return (
    <div className="space-y-6">
      <ActionCenterHeader
        page={tTabs('today')}
        subtitle={subtitle}
        aside={mode === 'ended' ? tEnded('readOnly') : null}
      />
      <ActionCenterTabs
        actions={
          hasViews ? (
            <BoardViewToggle
              view={view}
              onChange={setView}
              label={tBoard('viewLabel')}
              labels={{ list: tBoard('view.list'), board: tBoard('view.board') }}
              actionPrefix="today.view"
            />
          ) : undefined
        }
      />
      {mode === 'ended' ? (
        brandId && (
          <>
            <FactsRow facts={endedFacts} />
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
              <div className="space-y-4">
                <TrialFoundSection load={endedRead} />
                <ActionsCard brandId={brandId} view="today" line={tEnded('focus.body')}>
                  <FocusSection
                    brandId={brandId}
                    read={parts?.focus ?? null}
                    visit={visit}
                    title={tEnded('focus.title')}
                    onCards={onFocusCards}
                    onUpgrade={onChoosePlan}
                  />
                </ActionsCard>
              </div>
              <div className="space-y-4">
                <EndedAside load={endedRead} onChoosePlan={onChoosePlan} />
              </div>
            </div>
            <EndedChatNote />
          </>
        )
      ) : (
        <div className="space-y-4">
          <BrandFacts brandId={brandId} />
          <ActionsCard
            brandId={brandId}
            view="today"
            line={day1 ? tViews('lines.firstDay') : undefined}
            aside={<NewActionLink />}
          >
            {!brandId ? null : board ? (
              <TodayBoardView
                key={brandId}
                brandId={brandId}
                read={day?.focus ?? null}
                visit={visit}
                zone={zone}
              />
            ) : (
              <KeptPlace
                key={brandId}
                brandId={brandId}
                place="card"
                reading={
                  mode === 'loading' ||
                  !playbookDone ||
                  (day1 ? firstDay.status === 'loading' : groupsReading)
                }
              >
                {day1 ? (
                  firstDay.status === 'loading' || !playbookDone ? (
                    <CardSkeleton />
                  ) : (
                    <FirstDayView
                      brandId={brandId}
                      visit={visit}
                      load={firstDay}
                      reload={reloadFirstDay}
                      playbook={playbook}
                      onPlaybookChanged={reloadPlaybook}
                    />
                  )
                ) : (
                  <>
                    {groupsReading && <CardSkeleton />}
                    <div hidden={groupsReading} className="space-y-4">
                      <WaitingSection
                        brandId={brandId}
                        read={day?.waiting ?? null}
                        visit={visit}
                        onRows={onWaitingRows}
                      />
                      <FocusSection
                        brandId={brandId}
                        read={day?.focus ?? null}
                        visit={visit}
                        onCards={onFocusCards}
                        zone={zone}
                      />
                      {playbook && (
                        <NextStepsSection
                          brandId={brandId}
                          playbook={playbook}
                          onChanged={reloadPlaybook}
                        />
                      )}
                    </div>
                  </>
                )}
              </KeptPlace>
            )}
          </ActionsCard>
          {brandId && mode === 'normal' && !board && (
            <>
              <KeptPlace
                key={brandId}
                brandId={brandId}
                place="lines"
                reading={linesReading}
                className="space-y-4"
              >
                <AiRevenueLine read={day?.revenue ?? null} />
                <ConversionSetupLine
                  read={day?.conversionSetup ?? null}
                  revenue={day?.revenue ?? null}
                />
                {week && <LastWeekSection week={week} />}
              </KeptPlace>
              {focusCards?.length === 0 && (
                <DataStatusSection read={day?.dataStatus ?? null} nowCount={0} />
              )}
              {topicCardTime(monday, focusCards ?? null) && <TopicCard brandId={brandId} />}
              {/* A brand's first days, before "New area to track" (from day 14). */}
              <NewAreasStep brandId={brandId} />
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** The card's groups reading, at their usual shape. */
function CardSkeleton() {
  return (
    <div className="space-y-2" aria-hidden="true" data-skeleton="today">
      <Skeleton className="h-4 w-32" />
      <FocusSkeleton />
    </div>
  );
}

/** "Welcome, Alex · Brewline Coffee · we're asking ChatGPT and Gemini your questions right now". */
function WelcomeLine({
  brand,
  firstName,
  engines,
}: {
  brand: string | null;
  firstName: string | null;
  engines: string[];
}) {
  const t = useTranslations('actionCenter.today.firstDay');
  const locale = useLocale();
  const parts = [
    firstName ? t('welcomeName', { name: firstName }) : t('welcome'),
    brand,
    engines.length > 0
      ? t('asking', {
          engines: new Intl.ListFormat(locale, { type: 'conjunction' }).format(engines),
        })
      : t('askingGeneric'),
  ];
  return <>{parts.filter(Boolean).join(' · ')}</>;
}
