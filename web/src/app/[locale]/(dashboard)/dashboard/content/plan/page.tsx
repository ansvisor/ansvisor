'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { useServerErrorText } from '@/hooks/use-server-error';
import { toast } from 'sonner';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CardImage, CardImageScope } from '@/components/card-image';
import { Card } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { InfoTip } from '@/components/settings/info-tip';
import { LoadingDots } from '@/components/ui/loading-dots';
import { NewContentDialog, type DialogPreset } from '@/components/content/new-content-dialog';
import {
  getContentPlan,
  getContentPlanInsights,
  hidePlanRow,
  hidePlanRows,
  setPlanRowPriority,
  showPlanRow,
  showPlanRows,
} from '@/lib/actions/content-plan';
import { queuePlanDrafts } from '@/lib/actions/content-draft-queue';
import { listBrandMembers, type TeamMember } from '@/lib/actions/team';
import { useUserRole } from '@/hooks/use-user-role';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useRouter } from '@/i18n/navigation';
import { contentEditorPath, type PageType } from '@/lib/content/drafts';
import { canQueue, cancelQueuedDrafts, isLive } from '@/lib/content/draft-queue';
import { pageTypeMix } from '@/lib/content/plan-mix';
import { siteTypeOf } from '@/lib/content/page-types';
import {
  PLAN_CARDS,
  PLAN_PERIODS,
  buildPlan,
  earlierPeriod,
  rowsFor,
  type PlanAction,
  type PlanCard,
  type PlanPeriod,
  type PlanRow,
} from '@/lib/content/plan';
import { formatNumber } from '@/lib/format';
import { PLAN_VIEWS, type PlanView } from '@/lib/content/plan-board';
import { readUrlChoice, readUrlParam, writeUrlParams } from '@/lib/url-state';
import { BoardViewToggle } from '@/components/board/view-toggle';
import { useChatPageContext } from '@/components/chat/panel/chat-panel-context';
import { rangeChipLabel } from '@/lib/chat/page-context';
import { viewRows } from '@/lib/chat/page-view';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';
import { AssignDialog } from './_assign-dialog';
import { AiResultsStrip, PageTypeMix } from './_plan-insights';
import { PlanBoard, type PlanRowHandlers } from './_plan-board';
import { PlanBulkBar } from './_plan-bulk-bar';
import { PlanCreateDialog, PlanQueueStrip } from './_plan-queue';
import { PlanTable } from './_plan-table';
import { useDraftQueue } from './_use-draft-queue';
import { ShoppingOpportunitiesView, useShoppingOpportunities } from './_shopping-opportunities';
import { ContentHeader } from '@/components/content/content-header';
import { MaturityNotice } from '@/components/content/maturity-notice';
import { planMaturity } from '@/lib/content/maturity';
import { SEGMENT_ON, SEGMENT_OFF } from '@/components/ui/segmented';

type PlanRead = {
  brandId: string;
  days: PlanPeriod;
  data: Awaited<ReturnType<typeof getContentPlan>>;
  failed: boolean;
};

/** The page-type mix and results strip, read on their own: either can fail alone. */
type InsightsRead = {
  brandId: string;
  days: PlanPeriod;
  data: Awaited<ReturnType<typeof getContentPlanInsights>>;
};

/**
 * Each card's color, as its action's tag: Create blue, Optimize amber,
 * Protect green; Priority, the rows marked, in ink as its outline badge.
 */
const CARD_DOT: Record<PlanCard, string> = {
  create: 'bg-blue-600 dark:bg-blue-400',
  optimize: 'bg-amber-600 dark:bg-amber-400',
  protect: 'bg-green-600 dark:bg-green-400',
  priority: 'bg-foreground',
};

/** What New content opens on for a row: its opportunity in Start, or its page to optimize. */
function presetFor(row: PlanRow): DialogPreset {
  return row.opportunityId
    ? {
        kind: 'opportunity',
        id: row.opportunityId,
        // An opportunity for an existing page starts on that page.
        page: row.page ? { url: row.page, title: row.title } : null,
      }
    : { kind: 'page', url: row.page! };
}

/**
 * The Content plan (Content Editor CE-014, spec v2 §4): what to create,
 * optimize or protect next, for the last 7, 30 or 90 days. The cards count
 * the work and the priorities and filter the list, as a row of the
 * page-type mix does; the list ranks it, priorities first, and each row
 * starts it in New content (Start for an opportunity, an existing page read
 * to optimize) or opens the draft already being written. A row's menu
 * assigns it to a teammate, and lets admins and managers mark it as a
 * priority or hide it; hidden rows can be shown again below the list. The
 * Board (?view=board) shows the same rows by the step of their draft. The
 * period and the view live in the URL (?days=7). Getting started's content steps open
 * the Plan on its top Create or Optimize row (?start=create, 00234). A shop
 * with a catalog sees its Shopping opportunities in a second tab beside the
 * list (?tab=shopping), the Priority list first.
 */
// The list's tabs: the Priority list, and a shop's Shopping opportunities.
const PLAN_TABS = ['priority', 'shopping'] as const;
type PlanTab = (typeof PLAN_TABS)[number];

export default function ContentPlanPage() {
  const t = useTranslations('contentEditor.plan');
  const tShopping = useTranslations('contentEditor.plan.shopping');
  const tNav = useTranslations('nav');
  const format = useFormatter();
  const activeBrandId = useBrandStore((s) => s.activeBrandId);
  const activeBrand = useBrandStore((s) => s.brands.find((b) => b.id === s.activeBrandId));
  const siteType = siteTypeOf(activeBrand ?? {});
  // Null until the URL is read, so ?days=7 reads 7 days once, not 30 first.
  const [days, setDays] = useState<PlanPeriod | null>(null);
  const [card, setCard] = useState<PlanCard | null>(null);
  // The list, or the Board (?view=board): one column per step of a row's draft.
  const [view, setView] = useState<PlanView>('list');
  const [tab, setTab] = useState<PlanTab>('priority');
  const [mixType, setMixType] = useState<PageType | null>(null);
  const [insights, setInsights] = useState<InsightsRead | null>(null);
  const [read, setRead] = useState<PlanRead | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [starting, setStarting] = useState(false);
  const [preset, setPreset] = useState<DialogPreset | null>(null);
  const { canManage } = useUserRole();
  // A read-only workspace (plan not active): New content, Start, Assign and
  // the row menu open the upgrade dialog instead; the cards, the mix and the
  // period still filter.
  const { guard, isLocked } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const serverError = useServerErrorText();
  // The people who can see the brand, read for it: another brand's aren't offered.
  const [team, setTeam] = useState<{ brandId: string; members: TeamMember[] } | null>(null);
  const members = team && team.brandId === activeBrandId ? team.members : [];
  const [assigning, setAssigning] = useState<PlanRow | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  // The rows ticked to act on together, by key; only those the list shows count.
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  // Bulk Create: its question, and where the drafts being made in order stand.
  const [asking, setAsking] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const queue = useDraftQueue(activeBrandId, () => setAttempt((n) => n + 1));
  // Another brand starts unfiltered: its cards and types are its own.
  const [filtersFor, setFiltersFor] = useState(activeBrandId);
  if (filtersFor !== activeBrandId) {
    setFiltersFor(activeBrandId);
    setCard(null);
    setMixType(null);
    setPicked(new Set());
    setAsking(false);
  }

  // A shop's Shopping opportunities, read on their own: no tab without them.
  const shopping = useShoppingOpportunities(siteType === 'ecommerce' ? activeBrandId : null);
  const listTab: PlanTab = tab === 'shopping' && shopping.read ? 'shopping' : 'priority';

  // Getting started's create or optimize step: start the top row of that action once the plan is in.
  const [startFrom, setStartFrom] = useState<Extract<PlanAction, 'create' | 'optimize'> | null>(
    null,
  );
  const router = useRouter();

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one read of the URL after mount
    setDays(Number(readUrlChoice('days', ['7', '30', '90'], '30')) as PlanPeriod);
    setView(readUrlChoice('view', PLAN_VIEWS, 'list'));
    setTab(readUrlChoice('tab', PLAN_TABS, 'priority'));
    const start = readUrlParam('start');
    if (start === 'create' || start === 'optimize') {
      setStartFrom(start);
      // Once: a reload or a shared link opens the plan as it is.
      writeUrlParams({ start: null });
    }
  }, []);

  useEffect(() => {
    if (!activeBrandId || days === null) return;
    let cancelled = false;
    getContentPlan(activeBrandId, days)
      .then((data) => {
        // Null: the brand isn't the member's to read.
        if (!cancelled) setRead({ brandId: activeBrandId, days, data, failed: data === null });
      })
      .catch((err) => {
        console.error('Failed to load the content plan:', err);
        if (!cancelled) setRead({ brandId: activeBrandId, days, data: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [activeBrandId, days, attempt]);

  // Read again with the brand or the period only: a draft sent changes nothing in them.
  useEffect(() => {
    if (!activeBrandId || days === null) return;
    let cancelled = false;
    getContentPlanInsights(activeBrandId, days)
      .then((data) => {
        if (!cancelled) setInsights({ brandId: activeBrandId, days, data });
      })
      .catch((err) => {
        // The list still works without them; the sections stay hidden.
        console.error('Failed to load what AI cites for the content plan:', err);
        if (!cancelled) setInsights({ brandId: activeBrandId, days, data: null });
      });
    return () => {
      cancelled = true;
    };
  }, [activeBrandId, days]);

  // Another brand's read counts as still loading. Another period's stays, faded,
  // until the picked one is in, so the card with the period's buttons never goes.
  const current = read?.brandId === activeBrandId ? read : null;
  const listStale = current !== null && current.days !== days;
  const plan = useMemo(
    () => (current?.data ? buildPlan({ ...current.data, siteType }) : null),
    [current, siteType],
  );
  // Preview → Firm (maturity.ts), read with the plan: said when its rows come from such opportunities.
  const maturity = plan ? planMaturity(current?.data?.maturity, plan.rows) : null;
  const insightsRead = insights?.brandId === activeBrandId ? insights : null;
  const insightsStale = insightsRead !== null && insightsRead.days !== days;
  const shown = insightsRead?.data ?? null;
  // One spinner until both reads are in, so the page opens in its final
  // layout rather than the list first and the sections above it after. A
  // list that failed says so at once.
  const loading = !current?.failed && !(current && insightsRead);
  const mix = useMemo(
    () => (shown ? pageTypeMix(shown.citations, siteType, shown.totalCitations) : null),
    [shown, siteType],
  );
  // A type picked in another period's mix filters only while this one lists it.
  const typeFilter = mix?.rows.some((r) => r.pageType === mixType) ? mixType : null;
  const earlier = current?.data ? earlierPeriod(current.data.answers, current.data.tracking) : null;

  const changeDays = (next: PlanPeriod) => {
    setDays(next);
    writeUrlParams({ days: String(next) }, { days: '30' });
  };

  const changeView = (next: PlanView) => {
    setView(next);
    writeUrlParams({ view: next }, { view: 'list' });
  };

  const changeTab = (next: PlanTab) => {
    setTab(next);
    writeUrlParams({ tab: next }, { tab: 'priority' });
  };
  // A page type picked filters the Priority list, so it shows.
  const showPriority = () => {
    if (listTab !== 'priority') changeTab('priority');
  };

  const startRow = (row: PlanRow) => {
    setPreset(presetFor(row));
    setStarting(true);
  };

  // The team, for assigning: read once per brand, when first needed.
  const loadMembers = () => {
    if (!activeBrandId || members.length > 0) return;
    const brandId = activeBrandId;
    listBrandMembers(brandId)
      .then((list) => setTeam({ brandId, members: list }))
      .catch((err) => console.error('Failed to load the team:', err));
  };

  // A row with a draft assigns its task; one without starts in Start, as Team.
  const assignRow = (row: PlanRow) => {
    loadMembers();
    if (row.draft) {
      setAssigning(row);
      return;
    }
    setPreset({ ...presetFor(row), who: 'team' });
    setStarting(true);
  };

  // The step's row: the top one of its action not being written yet, or the
  // draft already being written for the top one. With none, the card shows
  // that there is none.
  useEffect(() => {
    if (!startFrom || !plan) return;
    const ofAction = plan.rows.filter((r) => r.action === startFrom);
    const row = ofAction.find((r) => !r.draft) ?? ofAction[0];
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one start per visit from Getting started
    setStartFrom(null);
    setCard(startFrom);
    // Read-only: the plan opens on the step's card, and nothing starts by itself.
    if (!row || isLocked) return;
    if (row.draft) {
      router.push(contentEditorPath(row.draft.id));
      return;
    }
    setPreset(presetFor(row));
    setStarting(true);
  }, [startFrom, plan, router, isLocked]);

  const reload = () => setAttempt((n) => n + 1);

  const markRow = async (row: PlanRow, priority: boolean) => {
    if (!activeBrandId) return;
    try {
      await setPlanRowPriority(activeBrandId, row.key, priority);
      reload();
    } catch (err) {
      console.error('Failed to mark the Plan row:', err);
      toast.error(serverError(err, t('rowMenu.failed')));
    }
  };

  const showRow = async (row: PlanRow) => {
    if (!activeBrandId) return;
    try {
      await showPlanRow(activeBrandId, row.key);
      reload();
    } catch (err) {
      console.error('Failed to show the Plan row:', err);
      toast.error(serverError(err, t('rowMenu.failed')));
    }
  };

  const hideRow = async (row: PlanRow) => {
    if (!activeBrandId) return;
    try {
      await hidePlanRow(activeBrandId, row.key);
      reload();
      toast(t('rowMenu.hidden', { title: row.title }), {
        action: { label: t('rowMenu.undo'), onClick: () => void showRow(row) },
      });
    } catch (err) {
      console.error('Failed to hide the Plan row:', err);
      toast.error(serverError(err, t('rowMenu.failed')));
    }
  };

  const togglePicked = (keys: string[], on: boolean) =>
    setPicked((before) => {
      const next = new Set(before);
      for (const key of keys) {
        if (on) next.add(key);
        else next.delete(key);
      }
      return next;
    });

  const showRows = async (keys: string[]) => {
    if (!activeBrandId) return;
    try {
      await showPlanRows(activeBrandId, keys);
    } catch (err) {
      console.error('Failed to show the Plan rows:', err);
      toast.error(serverError(err, t('rowMenu.failed')));
    }
    reload();
  };

  const hideRows = async (keys: string[]) => {
    if (!activeBrandId || bulkBusy) return;
    setBulkBusy(true);
    try {
      const { hidden } = await hidePlanRows(activeBrandId, keys);
      setPicked(new Set());
      toast(t('bulk.hidden', { count: hidden.length }), {
        action: { label: t('rowMenu.undo'), onClick: () => void showRows(hidden) },
      });
    } catch (err) {
      console.error('Failed to hide the Plan rows:', err);
      toast.error(serverError(err, t('rowMenu.failed')));
    } finally {
      setBulkBusy(false);
      reload();
    }
  };

  const createRows = async (rows: PlanRow[]) => {
    if (!activeBrandId) return;
    try {
      const result = await queuePlanDrafts(
        activeBrandId,
        rows.map((row) => row.opportunityId!),
      );
      if ('error' in result) {
        toast.error(t(result.error === 'forbidden' ? 'create.forbidden' : 'create.failed'));
        return;
      }
      setPicked(new Set());
      setAsking(false);
      toast(result.queued > 0 ? t('create.queued', { count: result.queued }) : t('create.already'));
      queue.refresh();
    } catch (err) {
      console.error('Failed to queue the drafts:', err);
      toast.error(serverError(err, t('create.failed')));
    }
  };

  const cancelDrafts = async (ids?: string[]) => {
    if (!activeBrandId || cancelling) return;
    setCancelling(true);
    try {
      const count = await cancelQueuedDrafts(activeBrandId, ids);
      toast(count > 0 ? t('queue.cancelled', { count }) : t('queue.started'));
    } catch (err) {
      console.error('Failed to cancel the queued drafts:', err);
      toast.error(t('queue.cancelFailed'));
    } finally {
      setCancelling(false);
      queue.refresh();
      reload();
    }
  };

  // Chat's side panel sees the page (the owner's plan of 2026-11-16, step 9): its period, the
  // card and page type picked, and once read its rows by opportunity id (a row with none by its
  // page's address), in the plan's order, with how many.
  const tChatRange = useTranslations('chatPanel.range');
  const tPageTypes = useTranslations('contentEditor.pageTypes');
  const chatRows =
    plan && !loading && !listStale && !insightsStale ? rowsFor(plan.rows, card, typeFilter) : null;
  useChatPageContext(
    activeBrandId && days !== null
      ? {
          pageName: t('title'),
          dateRange: {
            from: `${days}d`,
            to: null,
            label: rangeChipLabel(`${days}d`, {}, (key, values) => tChatRange(key, values)),
          },
          filters: [
            ...(card ? [{ key: 'card', label: t(`cards.${card}.title`), value: card }] : []),
            ...(typeFilter
              ? [{ key: 'pageType', label: tPageTypes(typeFilter), value: typeFilter }]
              : []),
          ],
          view: chatRows
            ? {
                rows: viewRows(chatRows, (row) => ({
                  ref: row.opportunityId ?? row.page,
                  label: row.title,
                })),
                total: chatRows.length,
              }
            : {},
        }
      : null,
  );

  // Content's header: its title, this page's line, and the tabs row.
  const header = (actions?: ReactNode) => (
    <ContentHeader page={tNav('contentPlan')} subtitle={t('description')} actions={actions} />
  );

  if (!activeBrandId) {
    return (
      <div className="space-y-6">
        {header()}
        <div className="flex min-h-[400px] items-center justify-center">
          <p className="text-muted-foreground">{t('selectBrand')}</p>
        </div>
      </div>
    );
  }

  const rows = plan ? rowsFor(plan.rows, card, typeFilter) : [];
  // What a row does, on the list or the Board: guarded on a read-only workspace.
  const rowHandlers: PlanRowHandlers = {
    onStart: (row) => {
      // Its draft is being made in the queue: never a second one.
      if (!row.draft && isLive(queue.byOpportunity.get(row.opportunityId ?? ''))) {
        toast(t('create.already'));
        return;
      }
      guard(startRow, {
        action: tActions(row.action === 'create' ? 'createContent' : 'optimizeContent'),
      })(row);
    },
    onAssign: guard(assignRow, { action: tActions('assignContent') }),
    onPriority: guard((row: PlanRow, priority: boolean) => void markRow(row, priority), {
      action: tActions('prioritizeContent'),
    }),
    onHide: guard((row: PlanRow) => void hideRow(row), {
      action: tActions('hidePlanRows'),
    }),
  };
  const filtered = card !== null || typeFilter !== null;
  // Rows are picked on the list, by those who may hide them, on an active plan.
  const canPick = canManage && !isLocked;
  const pickedRows =
    canPick && view === 'list' && listTab === 'priority' && !listStale
      ? rows.filter((row) => picked.has(row.key))
      : [];
  const toCreate = pickedRows.filter((row) =>
    canQueue(row, queue.byOpportunity.get(row.opportunityId ?? '')),
  );
  // Left out: a page of the brand's, or a page with a draft or in the queue already.
  const leftOptimize = pickedRows.filter((row) => row.action !== 'create').length;

  return (
    <CardImageScope
      range={
        days === null
          ? ''
          : rangeChipLabel(`${days}d`, {}, (key, values) => tChatRange(key, values))
      }
      stale={listStale}
    >
      <div className="space-y-6">
        {/* At the tabs' right: New content, the one word button. */}
        {header(
          <Button
            className="gap-2"
            onClick={guard(
              () => {
                setPreset(null);
                setStarting(true);
              },
              { action: tActions('createContent') },
            )}
          >
            <Plus className="h-4 w-4" />
            {t('newContent')}
          </Button>,
        )}
        <NewContentDialog
          open={starting}
          onOpenChange={(open) => {
            setStarting(open);
            if (!open) setPreset(null);
          }}
          brandId={activeBrandId}
          siteType={siteType}
          preset={preset}
          onSent={() => setAttempt((n) => n + 1)}
        />

        {loading ? (
          <div className="flex items-center justify-center py-16" aria-busy="true">
            <LoadingDots size="md" className="text-muted-foreground" />
          </div>
        ) : (
          <>
            {shown && insightsRead && (
              <div className={cn('empty:hidden', insightsStale && 'opacity-60')}>
                <AiResultsStrip
                  results={shown.results}
                  conversions={shown.conversions}
                  days={insightsRead.days}
                  currency={activeBrand?.gaCurrency}
                />
              </div>
            )}
            {mix && (
              <div className={cn('empty:hidden', insightsStale && 'opacity-60')}>
                <PageTypeMix
                  rows={mix.rows}
                  covered={mix.covered}
                  selected={typeFilter}
                  onSelect={(type) => {
                    setMixType(type);
                    showPriority();
                  }}
                />
              </div>
            )}
          </>
        )}
        {!loading && (
          <>
            <div className="space-y-2">
              {/* The list's card holds its own controls (owner, 11 Dec 2026): the
                tabs and List / Board, then the preview and the What-to-do chips,
                as Actions has them. The rows scroll inside the card, as Tracked
                Prompts' do, so the controls stay in view all the way down. */}
              <Card data-slot="plan-list" className="gap-0 py-0">
                <div data-slot="plan-toolbar" className="space-y-3 border-b px-4 py-3">
                  <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      {/* A shop's Shopping opportunities are a second tab; without
                        them the Priority list is the only list, with its title. */}
                      {shopping.read ? (
                        <Tabs value={listTab} onValueChange={(v) => changeTab(v as PlanTab)}>
                          <TabsList aria-label={tNav('contentPlan')} data-card-image="skip">
                            <TabsTrigger value="priority" data-action="plan.tab.priority">
                              {t('listTitle')}
                            </TabsTrigger>
                            <TabsTrigger value="shopping" data-action="plan.tab.shopping">
                              {tShopping('title')}
                            </TabsTrigger>
                          </TabsList>
                        </Tabs>
                      ) : (
                        <h2 data-card-image="skip" className="text-sm font-medium">
                          {t('listTitle')}
                        </h2>
                      )}
                      {listTab === 'priority' ? (
                        <BoardViewToggle
                          view={view}
                          onChange={changeView}
                          label={t('board.viewLabel')}
                          labels={{ list: t('board.view.list'), board: t('board.view.board') }}
                          actionPrefix="plan.view"
                        />
                      ) : (
                        <InfoTip label={tShopping('title')} text={tShopping('lead')} />
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      <p className="text-xs text-muted-foreground">
                        {shopping.read && listTab === 'shopping'
                          ? tShopping('catalog', {
                              products: shopping.read.products,
                              categories: shopping.read.categories,
                            })
                          : filtered
                            ? t('filtered')
                            : t('ranked')}
                      </p>
                      {/* The period the list covers (owner, 26 Dec 2026); a shop's Shopping tab has none. */}
                      {!(shopping.read && listTab === 'shopping') && (
                        <div
                          role="group"
                          aria-label={t('period')}
                          data-guide="plan-period"
                          data-card-image="skip"
                          className="inline-flex h-8 rounded-lg border p-0.5 bg-transparent dark:bg-muted/40"
                        >
                          {/* "Last" once, then the lengths: the full name stays each button's label. */}
                          <span
                            aria-hidden
                            className="self-center px-2 text-sm text-muted-foreground"
                          >
                            {t('periodLast')}
                          </span>
                          {PLAN_PERIODS.map((value) => (
                            <button
                              key={value}
                              type="button"
                              aria-label={t('periods', { days: value })}
                              aria-pressed={days === value}
                              onClick={() => changeDays(value)}
                              className={cn(
                                'rounded-md px-3 text-sm transition-colors',
                                days === value ? SEGMENT_ON + ' font-medium' : SEGMENT_OFF,
                              )}
                            >
                              {t('periodDays', { days: value })}
                            </button>
                          ))}
                        </div>
                      )}
                      {shopping.read && listTab === 'shopping'
                        ? shopping.read.rows.length > 0 && (
                            <CardImage
                              card="shopping-opportunities"
                              title={tShopping('title')}
                              range=""
                            />
                          )
                        : view === 'list' &&
                          rows.length > 0 && (
                            <CardImage card="content-plan" title={t('listTitle')} />
                          )}
                    </div>
                  </div>
                  {!(shopping.read && listTab === 'shopping') && (
                    <>
                      <div data-card-image="skip" className="empty:hidden">
                        <MaturityNotice maturity={maturity} siteType={activeBrand?.siteType} />
                      </div>
                      {/* What to do, as filters with their counts: small, so the list
                        comes first; what each means is behind the (i). */}
                      <div
                        role="group"
                        aria-label={t('cardsLabel')}
                        className="flex flex-wrap items-center gap-2"
                      >
                        {PLAN_CARDS.map((value) => (
                          <button
                            key={value}
                            type="button"
                            aria-pressed={card === value}
                            disabled={!plan}
                            data-action={`plan.card.${value}`}
                            onClick={() => setCard((c) => (c === value ? null : value))}
                            className={cn(
                              'inline-flex h-8 items-center gap-2 rounded-full border px-3 text-sm transition-colors disabled:cursor-default',
                              card === value
                                ? SEGMENT_ON +
                                    ' border-transparent font-medium dark:border-foreground/30 dark:bg-muted'
                                : SEGMENT_OFF,
                            )}
                          >
                            <span
                              aria-hidden
                              className={cn('h-2 w-2 rounded-full', CARD_DOT[value])}
                            />
                            {t(`cards.${value}.title`)}
                            <span className="tabular-nums text-muted-foreground">
                              {plan ? formatNumber(plan.counts[value]) : '—'}
                            </span>
                          </button>
                        ))}
                        <InfoTip
                          label={t('cardsLabel')}
                          text={PLAN_CARDS.map((value) =>
                            t('cardTip', {
                              title: t(`cards.${value}.title`),
                              hint: t(`cards.${value}.hint`),
                            }),
                          )}
                        />
                      </div>
                      {current?.data && earlier !== 'full' && earlier !== null && (
                        <p className="text-xs text-muted-foreground">
                          {t(earlier === 'none' ? 'earlier.none' : 'earlier.partial', {
                            days: current.days,
                            since: current.data.tracking.trackedSince
                              ? format.dateTime(
                                  new Date(`${current.data.tracking.trackedSince}T00:00:00Z`),
                                  {
                                    month: 'short',
                                    day: 'numeric',
                                    timeZone: 'UTC',
                                  },
                                )
                              : '—',
                          })}
                        </p>
                      )}
                    </>
                  )}
                </div>
                {listTab === 'priority' && (
                  <div data-card-image="skip" className="px-4 pt-3 empty:hidden">
                    <PlanQueueStrip
                      items={queue.items}
                      canCancel={canPick}
                      busy={cancelling}
                      onCancel={() => void cancelDrafts()}
                    />
                  </div>
                )}
                {shopping.read && listTab === 'shopping' ? (
                  <ShoppingOpportunitiesView
                    rows={shopping.read.rows}
                    creating={shopping.creating}
                    onCreate={(row) => void shopping.create(row)}
                  />
                ) : (
                  <div
                    aria-busy={listStale}
                    className={cn(
                      'flex min-h-0 flex-col',
                      listStale && 'pointer-events-none opacity-60',
                    )}
                  >
                    {current?.failed ? (
                      <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
                        <p className="text-sm text-muted-foreground">{t('loadError')}</p>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setRead(null);
                            setAttempt((n) => n + 1);
                          }}
                        >
                          {t('retry')}
                        </Button>
                      </div>
                    ) : !plan ? (
                      <div className="flex items-center justify-center py-12" aria-busy="true">
                        <LoadingDots size="md" className="text-muted-foreground" />
                      </div>
                    ) : rows.length === 0 ? (
                      <p className="px-6 py-12 text-center text-sm text-muted-foreground">
                        {filtered ? t('emptyFiltered') : t('empty')}
                      </p>
                    ) : view === 'board' ? (
                      <div className="p-4">
                        <PlanBoard rows={rows} canManage={canManage} {...rowHandlers} />
                      </div>
                    ) : (
                      <PlanTable
                        rows={rows}
                        days={current?.days ?? 30}
                        canManage={canManage}
                        selection={
                          canPick ? { selected: picked, onToggle: togglePicked } : undefined
                        }
                        queue={{
                          byOpportunity: queue.byOpportunity,
                          onCancel: canPick ? (item) => void cancelDrafts([item.id]) : undefined,
                        }}
                        {...rowHandlers}
                      />
                    )}
                  </div>
                )}
              </Card>
              <PlanBulkBar
                titles={pickedRows.map((row) => row.title)}
                busy={bulkBusy}
                onCreate={() => setAsking(true)}
                onHide={() => void hideRows(pickedRows.map((row) => row.key))}
                onClear={() => setPicked(new Set())}
              />
              <PlanCreateDialog
                open={asking && pickedRows.length > 0}
                titles={toCreate.map((row) => row.title)}
                optimize={leftOptimize}
                others={pickedRows.length - toCreate.length - leftOptimize}
                onOpenChange={setAsking}
                onConfirm={() => createRows(toCreate)}
              />
              {!(shopping.read && listTab === 'shopping') && plan && plan.hidden.length > 0 && (
                <div className="space-y-2">
                  <button
                    type="button"
                    aria-expanded={showHidden}
                    onClick={() => setShowHidden((v) => !v)}
                    className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                  >
                    {t('hidden.toggle', { count: plan.hidden.length, open: String(showHidden) })}
                  </button>
                  {showHidden && (
                    <ul className="divide-y rounded-xl border">
                      {plan.hidden.map((row) => (
                        <li
                          key={row.key}
                          className="flex items-center justify-between gap-3 px-4 py-2 text-sm"
                        >
                          <span
                            className="min-w-0 truncate text-muted-foreground"
                            title={row.title}
                          >
                            {row.title}
                          </span>
                          {canManage && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={guard(() => void showRow(row), {
                                action: tActions('showPlanRows'),
                              })}
                            >
                              {t('hidden.show')}
                            </Button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </>
        )}
        <AssignDialog
          brandId={activeBrandId}
          row={assigning}
          members={members}
          onClose={() => setAssigning(null)}
          onAssigned={() => {
            setAssigning(null);
            reload();
          }}
        />
      </div>
    </CardImageScope>
  );
}
