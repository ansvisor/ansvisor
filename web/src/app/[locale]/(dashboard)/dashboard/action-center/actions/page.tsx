'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useServerErrorText } from '@/hooks/use-server-error';
import { toast } from 'sonner';
import { AlertCircle, Download, ListChecks, Loader2, Plus, Search, X } from 'lucide-react';
import { useBrandStore } from '@/stores/use-brand-store';
import { useAuthStore } from '@/stores/use-auth-store';
import { useChatPageContext } from '@/components/chat/panel/chat-panel-context';
import { noteExport } from '@/lib/activity-log/note-transfer';
import type { ChatPageFilter } from '@/lib/chat/page-context';
import { viewRows } from '@/lib/chat/page-view';
import { useUserRole } from '@/hooks/use-user-role';
import { markPageSeen } from '@/lib/actions/user-brand-state';
import { actionSeenKey } from '@/lib/user-brand-state';
import { onFirstRunFinished } from '@/hooks/use-first-run';
import type { Brand } from '@/types';
import {
  deleteAction,
  getActionsAffected,
  keepActionRelevant,
  acceptAction,
  updateActionStatus,
  type ActionItem,
} from '@/lib/actions/action-center';
import type { ProofTag } from '@/lib/impact/proof';
import type { TeamMember } from '@/lib/actions/team';
import {
  isClosedThisWeek,
  isNewSinceVisit,
  readActionsVisit,
  writeActionsVisit,
} from '@/lib/action-center/actions-visit';
import { readUrlChoice, readUrlParam, writeUrlParams } from '@/lib/url-state';
import { isKpiKey as isActionKpiKey, type KpiKey as ActionKpiKey } from '@/lib/kpis/registry';
import { actionCode, matchesActionCode } from '@/lib/action-center/action-ref';
import {
  ACTION_CATEGORIES,
  ACTION_STATUSES,
  FROM_PRODUCTS_KINDS,
  isOpenAction,
  type ActionCategory,
  type ActionDismissReason,
  type ActionStatus,
} from '@/lib/action-center/registry';
import {
  ACTION_SORTS,
  ACTION_SORT_CHOICES,
  DEFAULT_ACTION_SORT,
  actionViewSort,
  compareActions,
  parseActionSort,
  type ActionSort,
} from '@/lib/action-center/sort';
import {
  actionContextTags,
  actionTexts,
  assigneeLabel,
  memberLabel,
} from '@/lib/action-center/display';
import {
  PRIORITY_LEVELS,
  comparePriority,
  highestPriorityLevel,
  isStale,
  topActionIds,
  type PriorityLevel,
} from '@/lib/action-center/priority';
import { ActionCenterTabs } from '@/components/action-center/action-center-tabs';
import { ActionBulkBar } from '@/components/action-center/action-bulk-bar';
import { ActionTable } from '@/components/action-center/action-table';
import { ActionBoard } from '@/components/action-center/action-board';
import { MonthSummary } from '@/components/action-center/month-summary';
import { buildAreaCards, type AreaReads } from '@/lib/action-center/suggested-areas';
import { BoardViewToggle } from '@/components/board/view-toggle';
import { CardImage, CardImageScope } from '@/components/card-image';
import { Card } from '@/components/ui/card';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { ACTION_VIEWS, DEFAULT_ACTION_VIEW, type ActionView } from '@/lib/action-center/board';
import { ActionDrawer } from '@/components/action-center/action-drawer';
import { WentLiveDialog, useMarkLive } from '@/components/action-center/went-live-dialog';
import { useStartNow } from '@/components/action-center/start-now';
import { getStartNowWork } from '@/lib/actions/content-drafts';
import {
  ActionsSummary,
  type ActionsSummaryFocus,
} from '@/components/action-center/actions-summary';
import { ActionCenterHeader } from '@/components/action-center/action-center-header';
import { ActionsCardHead, ActionsLine, BrandFacts } from '@/components/action-center/actions-card';
import { useFillViewFacts, useViewFacts } from '@/components/action-center/use-view-facts';
import { rememberViewFacts } from '@/lib/action-center/view-facts';
import { HeaderIconAction } from '@/components/layout/header-icon-action';
import { NewActionSheet } from '@/components/action-center/new-action-sheet';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import {
  ACTION_SOURCES,
  ACTION_WORKERS,
  actionSource,
  matchesWorker,
  type ActionSource,
  type ActionWorker,
} from '@/lib/action-center/source';
import { BYTE_ORDER_MARK, actionListCsv } from '@/lib/action-center/export';
import { saveBlob } from '@/lib/download';
import { exportFileName } from '@/lib/white-label/export-name';
import {
  getActionProofTags,
  getActions,
  getAuditInboxPages,
  getClosedThisWeekCount,
  getContentAreaCard,
  getPromptsAreaCard,
  getRefreshedThisWeekCount,
  listBrandMembers,
} from '@/lib/action-center-reads';

const isOpen = (action: ActionItem) => isOpenAction(action.status);

/**
 * The Status filter: Open (new, in progress or on hold, the count Today's
 * Actions step shows, AC-01), every status, one status, or Stale (New with
 * no one on it for a month, 00432). Open by default; closed actions are a
 * choice away and on History.
 */
type StatusChoice = ActionStatus | 'open' | 'all' | 'stale';
const STATUS_CHOICES: StatusChoice[] = ['open', 'all', ...ACTION_STATUSES, 'stale'];
const DEFAULT_STATUS: StatusChoice = 'open';

/**
 * When a closed action closed (History moved into Actions, PR 6b): the
 * Closed filter shows with a closed status, as History's range did.
 */
const CLOSED_DAYS = { all: null, '7d': 7, '30d': 30, '90d': 90 } as const;
type ClosedRange = keyof typeof CLOSED_DAYS;
const CLOSED_RANGES = Object.keys(CLOSED_DAYS) as ClosedRange[];
const closedWithin = (action: ActionItem, range: ClosedRange, now: number) => {
  const days = CLOSED_DAYS[range];
  if (days === null) return true;
  const at = Date.parse(action.completedAt ?? action.updatedAt);
  return Number.isFinite(at) && now - at <= days * 86_400_000;
};

const matchesStatus = (action: ActionItem, status: StatusChoice) =>
  status === 'all'
    ? true
    : status === 'open'
      ? isOpen(action)
      : status === 'stale'
        ? isStale(action)
        : action.status === status;

/**
 * What each summary card (and the open card's Closed this week and In
 * progress) counts, one predicate per card.
 *
 * The cards used to be numbers with no way back to the rows behind them: "At
 * Risk 2" above a table of three, and nothing saying which two — At Risk spans
 * Recover *and* Fix, which neither the card nor the category badges admitted.
 * Clicking a card now narrows the table to exactly what it counted, and since
 * the count and the filter read the same predicate they cannot disagree.
 */
const CARD_FILTERS = {
  atRisk: (action: ActionItem) =>
    isOpen(action) && (action.category === 'recover' || action.category === 'fix'),
  opportunities: (action: ActionItem) => isOpen(action) && action.category === 'growth',
  inProgress: (action: ActionItem) => action.status === 'in_progress',
  // The summary's "closed this week", shown under Status: All.
  closedWeek: (action: ActionItem) => isClosedThisWeek(action, new Date()),
} as const;

/** Top Actions is the five highest-priority open actions (AC-006), not a predicate. */
type CardFocus = keyof typeof CARD_FILTERS | 'top';

type CategoryChoice = ActionCategory | 'all';

/**
 * How long after the first run finishes the list is read once more: the
 * brand's first signal pass starts when the run stamps, and writes the first
 * actions within a minute or so.
 */
const FIRST_SIGNALS_MS = 90_000;

export default function ActionCenterActionsPage() {
  const brand = useBrandStore((s) => s.getActiveBrand());
  const brands = useBrandStore((s) => s.brands);
  const setActiveBrand = useBrandStore((s) => s.setActiveBrand);
  const t = useTranslations('actionCenter.actionsPage');

  // A link to an action on another brand (Chat's Open in Action Center, actions/[id]) names
  // its brand: switch to it once, when it's one of the person's, so its drawer opens.
  // A brand picked afterwards stays picked.
  const brandFromUrl = useRef(false);
  useEffect(() => {
    if (brandFromUrl.current || brands.length === 0) return;
    brandFromUrl.current = true;
    const named = new URLSearchParams(window.location.search).get('brand');
    if (named && brands.some((b) => b.id === named)) setActiveBrand(named);
  }, [brands, setActiveBrand]);

  return (
    <div className="space-y-6">
      {brand ? (
        <ActionsContent key={brand.id} brand={brand} />
      ) : (
        <>
          <ActionsHeader brand={null} />
          <ActionCenterTabs />
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <h2 className="text-lg font-semibold">{t('noBrand.title')}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t('noBrand.description')}</p>
          </div>
        </>
      )}
    </div>
  );
}

/** The Action Center's title, and the line Today, Playbook and All share under it. */
function ActionsHeader({ brand }: { brand: Brand | null }) {
  const t = useTranslations('actionCenter.actionsPage');
  return (
    <ActionCenterHeader
      page={t('title')}
      subtitle={<ActionsLine brandId={brand?.id ?? null} brand={brand?.name ?? null} />}
    />
  );
}

/** What the facts row needs, when Today hasn't read it this visit. */
const FILLED_FACTS = ['overview', 'standing', 'playbook'] as const;

function ActionsContent({ brand }: { brand: Brand }) {
  const t = useTranslations('actionCenter.actionsPage');
  const common = useTranslations('common');
  const tTexts = useTranslations('actionCenter.actionTexts');
  const tCategories = useTranslations('actionCenter.actionCategories');
  const tChat = useTranslations('chatPanel.suggest');
  const serverError = useServerErrorText();

  const [actions, setActions] = useState<ActionItem[] | null>(null);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  const [category, setCategory] = useState<CategoryChoice>('all');
  // "From Products" (ECOM-013): only what Product Visibility sent, beside the category.
  const [fromProducts, setFromProducts] = useState(false);
  // One KPI's actions (?kpi=), from a Visibility card's "N open actions":
  // a chip beside the categories, removed with its ×.
  const [kpi, setKpi] = useState<ActionKpiKey | null>(null);
  const [priority, setPriority] = useState<PriorityLevel | 'all'>('all');
  const [status, setStatus] = useState<StatusChoice>(DEFAULT_STATUS);
  const [closed, setClosed] = useState<ClosedRange>('all');
  const closedStatus = status === 'completed' || status === 'dismissed';
  const [assignee, setAssignee] = useState<string>('all');
  const [source, setSource] = useState<ActionSource | 'all'>('all');
  const [worker, setWorker] = useState<ActionWorker | 'all'>('all');
  // The highest Priority Score first (owner, 27 Dec 2026), as Today picks its three.
  const [sort, setSort] = useState<ActionSort>(DEFAULT_ACTION_SORT);
  const [search, setSearch] = useState('');
  // List, the default, or Board (development plan, item 02): ?view=board.
  const [view, setView] = useState<ActionView>(DEFAULT_ACTION_VIEW);
  const [isExporting, setIsExporting] = useState(false);
  const { canManage } = useUserRole();
  // New action (admins and managers): its side panel, and the upgrade dialog
  // instead on a read-only workspace.
  const [adding, setAdding] = useState(false);
  const { guard } = useUpgradeGate();
  const tReadOnly = useTranslations('readOnly.actions');
  const openNewAction = guard(() => setAdding(true), { action: tReadOnly('addActions') });
  // ?new=1, from Today's and the Playbook's New action: opens the panel once, then leaves the URL.
  const newRead = useRef(false);
  useEffect(() => {
    if (newRead.current || !canManage) return;
    newRead.current = true;
    if (readUrlParam('new') !== '1') return;
    writeUrlParams({ new: '' }, {});
    openNewAction();
  }, [canManage, openNewAction]);
  const tRegistry = useTranslations('actionCenter.registry');
  // Rows with a menu change in flight.
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());
  // The action being completed: when did its change go live (Proof Engine PR 2)?
  const [goingLive, setGoingLive] = useState<ActionItem | null>(null);
  const [liveBusy, setLiveBusy] = useState(false);
  const markLive = useMarkLive(brand.id);
  // The rows ticked for Dismiss or Delete together (admins and managers), and
  // whether that change is on its way.
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  // False once this brand's view is gone, so an export still reading doesn't
  // download the previous brand's file after a switch.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [focus, setFocus] = useState<CardFocus | null>(null);

  // The person's last visit to this list on the brand, read once per visit
  // and then moved to now: this visit's New marks stay until the next one.
  // undefined until read; null when none is kept (nothing is marked New).
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const [lastVisit, setLastVisit] = useState<string | null | undefined>(undefined);
  const visitRead = useRef<string | null>(null);
  useEffect(() => {
    if (!userId) return;
    const key = `${userId}:${brand.id}`;
    if (visitRead.current === key) return;
    visitRead.current = key;
    setLastVisit(readActionsVisit(userId, brand.id));
    writeActionsVisit(userId, brand.id, new Date());
  }, [userId, brand.id]);

  // Filters, sort and search live in the URL (#896) so a refresh keeps them
  // and a filtered view can be shared. Read after mount; defaults stay out.
  const [urlRead, setUrlRead] = useState(false);
  useEffect(() => {
    setCategory(readUrlChoice<CategoryChoice>('category', ['all', ...ACTION_CATEGORIES], 'all'));
    setPriority(
      readUrlChoice<PriorityLevel | 'all'>('priority', ['all', ...PRIORITY_LEVELS], 'all'),
    );
    setStatus(readUrlChoice<StatusChoice>('status', STATUS_CHOICES, DEFAULT_STATUS));
    setClosed(readUrlChoice<ClosedRange>('closed', CLOSED_RANGES, 'all'));
    setAssignee(readUrlParam('assignee') || 'all');
    setSource(readUrlChoice<ActionSource | 'all'>('source', ['all', ...ACTION_SOURCES], 'all'));
    setWorker(readUrlChoice<ActionWorker | 'all'>('worker', ['all', ...ACTION_WORKERS], 'all'));
    // An old link's ?sort=newest lands on the one date sort.
    setSort(parseActionSort(readUrlParam('sort')));
    setSearch(readUrlParam('q'));
    setFromProducts(readUrlParam('from') === 'products');
    setView(readUrlChoice<ActionView>('view', ACTION_VIEWS, DEFAULT_ACTION_VIEW));
    const kpiParam = readUrlParam('kpi');
    setKpi(isActionKpiKey(kpiParam) ? kpiParam : null);
    setUrlRead(true);
  }, []);

  useEffect(() => {
    if (!urlRead) return;
    // Debounced, so typing in search doesn't rewrite the URL on every key.
    const timer = setTimeout(
      () =>
        writeUrlParams(
          {
            category,
            priority,
            status,
            closed: closedStatus ? closed : 'all',
            assignee,
            source,
            worker,
            sort,
            q: search.trim(),
            from: fromProducts ? 'products' : 'all',
            view,
            kpi: kpi ?? 'all',
          },
          {
            category: 'all',
            priority: 'all',
            status: DEFAULT_STATUS,
            closed: 'all',
            assignee: 'all',
            source: 'all',
            worker: 'all',
            sort: DEFAULT_ACTION_SORT,
            from: 'all',
            view: DEFAULT_ACTION_VIEW,
            kpi: 'all',
          },
        ),
      300,
    );
    return () => clearTimeout(timer);
  }, [
    urlRead,
    category,
    priority,
    status,
    closed,
    closedStatus,
    assignee,
    source,
    worker,
    sort,
    search,
    fromProducts,
    view,
    kpi,
  ]);

  const [selectedId, setSelectedId] = useState<string | null>(null);

  // The open drawer lives in the URL (?action=<id>) so that coming BACK from
  // a signal's page — or refreshing — restores it. replaceState, not push:
  // opening and closing the drawer must not grow the history stack.
  const selectAction = (id: string | null) => {
    setSelectedId(id);
    const params = new URLSearchParams(window.location.search);
    if (id) params.set('action', id);
    else params.delete('action');
    const query = params.toString();
    window.history.replaceState(null, '', window.location.pathname + (query ? `?${query}` : ''));
  };

  // Opening an action clears its green dot: here at once, and for the next
  // read (nav_seen's action:<id>). Written on the demo brand too: it is the
  // person's own UI state.
  useEffect(() => {
    if (!selectedId) return;
    const at = new Date().toISOString();
    setActions(
      (list) =>
        list?.map((action) =>
          action.id === selectedId && action.dotFacts
            ? { ...action, dotFacts: { ...action.dotFacts, seenAt: at } }
            : action,
        ) ?? null,
    );
    markPageSeen(brand.id, actionSeenKey(selectedId)).catch(() => {
      // Offline: it clears here; the next read brings it back.
    });
  }, [selectedId, brand.id]);

  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      // The set-up steps are Today's card ("Finish setting up"): Actions lists actions only.
      setActions(await getActions(brand.id));
    } catch {
      setLoadFailed(true);
    } finally {
      setIsLoading(false);
    }
  }, [brand.id]);

  // The brand's first tracking run, once it's done: the first actions are
  // read again now, and once more when the first signal pass has had time
  // to write them.
  useEffect(() => {
    let later: ReturnType<typeof setTimeout> | undefined;
    const stop = onFirstRunFinished((finished) => {
      if (finished !== brand.id) return;
      void load();
      clearTimeout(later);
      later = setTimeout(() => void load(), FIRST_SIGNALS_MS);
    });
    return () => {
      stop();
      clearTimeout(later);
    };
  }, [brand.id, load]);

  // A change made in the drawer, shown in its row at once: reading the whole
  // list again after each one held the drawer for seconds.
  const patchAction = useCallback((id: string, patch: Partial<ActionItem>) => {
    setActions((prev) =>
      prev ? prev.map((action) => (action.id === id ? { ...action, ...patch } : action)) : prev,
    );
  }, []);

  useEffect(() => {
    void load();
    // The people who can see this brand: the drawer assigns only them.
    listBrandMembers(brand.id)
      .then(setMembers)
      .catch(() => setMembers([]));
  }, [load, brand.id]);

  // An assignee from the URL who is no longer on the team falls back to all.
  useEffect(() => {
    if (members.length === 0 || assignee === 'all' || assignee === 'unassigned') return;
    if (!members.some((m) => m.userId === assignee)) setAssignee('all');
  }, [members, assignee]);

  // Restore the drawer named by the URL once the list is in.
  useEffect(() => {
    if (!actions) return;
    const id = new URLSearchParams(window.location.search).get('action');
    if (id && actions.some((action) => action.id === id)) setSelectedId(id);
  }, [actions]);

  // The row menu: set a status or delete, without the drawer, then read the
  // list again.
  const runRowChange = async (
    action: ActionItem,
    change: () => Promise<void>,
    done: string | null,
  ) => {
    setBusyIds((prev) => new Set(prev).add(action.id));
    try {
      await change();
      if (done) toast.success(done);
    } catch (err) {
      toast.error(serverError(err, t('updateFailed')));
    } finally {
      await load();
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(action.id);
        return next;
      });
    }
  };
  const changeStatus = (
    action: ActionItem,
    next: ActionStatus,
    reason: ActionDismissReason | null = null,
  ) => {
    // Completing asks when its change went live, so it can be measured (Proof Engine PR 2).
    if (next === 'completed' && action.status !== 'completed') {
      setGoingLive(action);
      return;
    }
    void runRowChange(
      action,
      () => updateActionStatus(brand.id, action.id, next, reason),
      t('rowMenu.statusChanged', { status: t(`status.${next}`) }),
    );
  };
  const completeAction = (action: ActionItem, toastDone: boolean) =>
    void runRowChange(
      action,
      () => updateActionStatus(brand.id, action.id, 'completed'),
      toastDone ? t('rowMenu.statusChanged', { status: t('status.completed') }) : null,
    );
  const keepAction = (action: ActionItem) =>
    void runRowChange(action, () => keepActionRelevant(brand.id, action.id), t('stale.kept'));
  const toggleChecked = (ids: string[], on: boolean) =>
    setChecked((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  // Dismiss or Delete the ticked rows shown, one by one as the row menu does,
  // then one toast with how many went and how many didn't.
  const runBulk = async (
    picked: ActionItem[],
    change: (action: ActionItem) => Promise<void>,
    done: (count: number) => string,
  ) => {
    if (picked.some((action) => action.id === selectedId)) selectAction(null);
    setBulkBusy(true);
    let failed = 0;
    for (const action of picked) {
      try {
        await change(action);
      } catch {
        failed += 1;
      }
    }
    const succeeded = picked.length - failed;
    if (failed === 0) toast.success(done(succeeded));
    else toast.error(t('bulk.someFailed', { done: succeeded, failed }));
    setChecked(new Set());
    await load();
    setBulkBusy(false);
  };
  const removeAction = (action: ActionItem) => {
    if (selectedId === action.id) selectAction(null);
    void runRowChange(action, () => deleteAction(action.id), t('rowMenu.deleted'));
  };
  // Start in Content Editor (AC-ACTION-PLAN spec §10): the action's writing
  // work read first, as its drawer's Start now has it, then started there.
  const startNow = useStartNow(brand.id);
  const startFromRow = async (action: ActionItem) => {
    const read = await getStartNowWork(brand.id, action.id).catch(() => null);
    if (!read) {
      toast.error(t('startNow.failed'));
      return;
    }
    await startNow.start(
      { id: action.id, actionNo: action.actionNo, title: actionTexts(action, tTexts).title },
      read.work,
      read.drafts,
    );
  };

  const selected = useMemo(
    () => (actions ?? []).find((action) => action.id === selectedId) ?? null,
    [actions, selectedId],
  );

  // The card and its filter read one set, so they cannot disagree.
  const topIds = useMemo(() => topActionIds(actions ?? []), [actions]);

  // The Source filter offers the sources this brand's actions have, in a fixed order
  // (and one picked from the URL, so it can be turned off).
  const presentSources = useMemo(() => {
    const have = new Set((actions ?? []).map((action) => actionSource(action)));
    if (source !== 'all') have.add(source);
    return ACTION_SOURCES.filter((key) => have.has(key));
  }, [actions, source]);

  // Every filter but the status: the Board's columns are the statuses.
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (actions ?? []).filter((action) => {
      if (focus === 'top' ? !topIds.has(action.id) : focus && !CARD_FILTERS[focus](action))
        return false;
      if (category !== 'all' && action.category !== category) return false;
      if (fromProducts && !FROM_PRODUCTS_KINDS.includes(action.kind)) return false;
      if (kpi && !action.kpiKeys.includes(kpi)) return false;
      if (priority !== 'all' && action.priorityLevel !== priority) return false;
      if (assignee !== 'all') {
        if (assignee === 'unassigned' ? action.assignee !== null : action.assignee?.id !== assignee)
          return false;
      }
      if (source !== 'all' && actionSource(action) !== source) return false;
      if (!matchesWorker(action, worker)) return false;
      // "AC-251", "ac-251" or "251" finds the action Chat names by its code.
      if (needle && !matchesActionCode(action, needle)) {
        const texts = actionTexts(action, tTexts);
        const tags = actionContextTags(action, t).join(' ');
        if (!`${texts.title} ${texts.description} ${tags}`.toLowerCase().includes(needle))
          return false;
      }
      return true;
    });
  }, [
    actions,
    topIds,
    focus,
    category,
    fromProducts,
    kpi,
    priority,
    assignee,
    source,
    worker,
    search,
    tTexts,
    t,
  ]);

  const visible = useMemo(() => {
    const now = Date.now();
    return filtered
      .filter(
        (action) =>
          matchesStatus(action, status) && (!closedStatus || closedWithin(action, closed, now)),
      )
      .sort(compareActions(sort));
  }, [filtered, status, closedStatus, closed, sort]);
  const board = view === 'board';
  const listView = view === 'list';
  // Summary (unified work, PR 5) reads the month on its own: the list's filters don't apply.
  const summaryView = view === 'summary';

  // Suggested's live area cards (unified work, PR 4): read with the Board,
  // again when the brand changes; a part that fails leaves its card out.
  const [areaReads, setAreaReads] = useState<AreaReads | null>(null);
  useEffect(() => {
    if (!board) return;
    let live = true;
    const ok = <T,>(result: PromiseSettledResult<T>) =>
      result.status === 'fulfilled' ? result.value : null;
    Promise.allSettled([
      getAuditInboxPages(brand.id),
      getContentAreaCard(brand.id),
      getPromptsAreaCard(brand.id),
    ]).then(([audit, content, prompts]) => {
      if (live) setAreaReads({ audit: ok(audit), content: ok(content), prompts: ok(prompts) });
    });
    return () => {
      live = false;
    };
  }, [board, brand.id]);
  const areaCards = useMemo(
    () => (areaReads && actions ? buildAreaCards(areaReads, actions) : null),
    [areaReads, actions],
  );

  // Each listed action's proof tag (Proof Engine PR 3), read beside the list:
  // again only when the actions in view change, not their order.
  const proofIds = useMemo(
    () =>
      board
        ? ''
        : visible
            .map((action) => action.id)
            .sort()
            .join(','),
    [board, visible],
  );
  const [proofs, setProofs] = useState<{ ids: string; tags: Record<string, ProofTag> } | null>(
    null,
  );
  useEffect(() => {
    if (!proofIds) return;
    let live = true;
    void getActionProofTags(brand.id, proofIds.split(',')).then((tags) => {
      if (live) setProofs({ ids: proofIds, tags });
    });
    return () => {
      live = false;
    };
  }, [brand.id, proofIds]);

  const handleExportCsv = useCallback(async () => {
    if (visible.length === 0) return;

    setIsExporting(true);
    let affected: Awaited<ReturnType<typeof getActionsAffected>>;
    try {
      // What each action's Affected tab lists (AC-005), read for the export only.
      affected = await getActionsAffected(
        brand.id,
        visible.map((action) => action.id),
      );
    } catch (err) {
      if (mounted.current) toast.error(serverError(err, t('export.exportFailed')));
      return;
    } finally {
      setIsExporting(false);
    }
    if (!mounted.current) return;

    const csv = actionListCsv(
      visible.map((action) => ({
        number: actionCode(action),
        priorityScore: action.priorityScore,
        priorityLevel: action.priorityLevel ? t(`priority.levels.${action.priorityLevel}`) : '',
        title: actionTexts(action, tTexts).title,
        category: tCategories(action.category),
        status: t(`status.${action.status}`),
        assignee: action.assignee ? (assigneeLabel(action.assignee) ?? '') : '',
        dueDate: action.dueDate ?? '',
        tasksDone: action.taskCompleted,
        tasksTotal: action.taskTotal,
        signalCount: action.signalCount,
        affected: affected[action.id],
        created: action.createdAt,
      })),
    );
    const date = new Date().toISOString().slice(0, 10);
    const slug = brand.slug ?? 'brand';
    saveBlob(
      new Blob([BYTE_ORDER_MARK, csv], { type: 'text/csv;charset=utf-8;' }),
      await exportFileName(`${slug}_actions_${date}.csv`),
    );
    noteExport(brand.id, 'actions', 'csv', visible.length);
  }, [brand.id, brand.slug, visible, tTexts, tCategories, t, serverError]);

  // The pills count what the Status filter keeps, so All matches the table
  // and, on Open, Today's "N open" (AC-01).
  const inStatus = useMemo(
    () => (actions ?? []).filter((action) => matchesStatus(action, status)),
    [actions, status],
  );
  const categoryCounts = useMemo(() => {
    const counts = new Map<ActionCategory, number>();
    for (const action of inStatus) {
      counts.set(action.category, (counts.get(action.category) ?? 0) + 1);
    }
    return counts;
  }, [inStatus]);
  const fromProductsCount = useMemo(
    () => inStatus.filter((action) => FROM_PRODUCTS_KINDS.includes(action.kind)).length,
    [inStatus],
  );
  const kpiCount = useMemo(
    () => (kpi ? inStatus.filter((action) => action.kpiKeys.includes(kpi)).length : 0),
    [inStatus, kpi],
  );

  const summary = useMemo(() => {
    const all = actions ?? [];
    const open = all.filter(isOpen);
    return {
      top: topIds.size,
      atRisk: all.filter(CARD_FILTERS.atRisk).length,
      opportunities: all.filter(CARD_FILTERS.opportunities).length,
      inProgress: all.filter(CARD_FILTERS.inProgress).length,
      highest: highestPriorityLevel(open.map((action) => action.priorityLevel)),
    };
  }, [actions, topIds]);

  const newIds = useMemo(
    () =>
      new Set(
        (actions ?? [])
          .filter((action) => isNewSinceVisit(action, lastVisit ?? null))
          .map((action) => action.id),
      ),
    [actions, lastVisit],
  );

  // "Closed this week" counted on the server, read again when the list's
  // own closed rows change; null until read or when the read failed.
  const closedHere = (actions ?? []).filter(CARD_FILTERS.closedWeek).length;
  // All's count in the switch follows this list; the facts row's others come from Today's read,
  // or are read here when it wasn't open this visit.
  useFillViewFacts(brand.id, FILLED_FACTS);
  const openCount = actions ? actions.filter(isOpen).length : null;
  const facts = useViewFacts(brand.id);
  const openFact = facts.openActions;
  useEffect(() => {
    if (openCount !== null && openFact !== openCount)
      rememberViewFacts(brand.id, { openActions: openCount });
  }, [brand.id, openCount, openFact]);
  const [closedCount, setClosedCount] = useState<number | null>(null);
  // Replaced by the nightly pass with a new action from fresh data (00563).
  const [refreshedCount, setRefreshedCount] = useState<number | null>(null);
  useEffect(() => {
    let current = true;
    getClosedThisWeekCount(brand.id)
      .then((count) => current && setClosedCount(count))
      .catch(() => current && setClosedCount(null));
    getRefreshedThisWeekCount(brand.id)
      .then((count) => current && setRefreshedCount(count))
      .catch(() => current && setRefreshedCount(null));
    return () => {
      current = false;
    };
  }, [brand.id, closedHere]);

  const showClosedWeek = () => {
    setStatus('all');
    setFocus(focus === 'closedWeek' ? null : 'closedWeek');
  };

  // The Board has no Status filter: its columns are the statuses.
  const hasActiveFilters =
    focus !== null ||
    category !== 'all' ||
    kpi !== null ||
    priority !== 'all' ||
    (listView && status !== DEFAULT_STATUS) ||
    (listView && closedStatus && closed !== 'all') ||
    assignee !== 'all' ||
    source !== 'all' ||
    worker !== 'all' ||
    search !== '';

  const clearFilters = () => {
    setFocus(null);
    setCategory('all');
    setKpi(null);
    setPriority('all');
    setStatus(DEFAULT_STATUS);
    setClosed('all');
    setAssignee('all');
    setSource('all');
    setWorker('all');
    setSearch('');
  };

  // ＋ New action, quiet at the right of the card's head on every state of the list.
  const newActionButton = canManage ? (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="gap-1.5"
      data-action="actions.newAction"
      onClick={openNewAction}
    >
      <Plus className="h-4 w-4" />
      {t('newAction.button')}
    </Button>
  ) : null;
  const cardHead = <ActionsCardHead brandId={brand.id} view="all" aside={newActionButton} />;
  // Header, tabs (`actions` at their right) and the facts row above every state of the page.
  // Loading, failed and empty say so inside the card Today and the Playbook share.
  const frame = (body: React.ReactNode, actions?: React.ReactNode, inCard = true) => (
    // What is open now: no dates.
    <CardImageScope range="">
      <div className="space-y-6">
        <ActionsHeader brand={brand} />
        <ActionCenterTabs actions={actions} />
        <div className="space-y-4">
          <BrandFacts brandId={brand.id} />
          {inCard ? (
            <Card data-slot="actions-card" className="gap-0 py-0">
              <div className="space-y-4 p-4">
                {cardHead}
                {body}
              </div>
            </Card>
          ) : (
            body
          )}
        </div>
        {startNow.confirm}
        {canManage && (
          <NewActionSheet
            open={adding}
            onOpenChange={setAdding}
            brandId={brand.id}
            members={members}
            onCreated={({ actionId }) => {
              void load().then(() => selectAction(actionId));
            }}
          />
        )}
      </div>
    </CardImageScope>
  );

  // Chat's side panel sees the page (W1-08): its filters, the top action,
  // and the actions in view to ask about.
  // The first of the Top actions, as the card ranks them: the list comes unordered.
  const topAction = (actions ?? [])
    .filter((action) => topIds.has(action.id))
    .sort(comparePriority)[0];
  const pageFilters: ChatPageFilter[] =
    category !== 'all' ? [{ key: 'category', label: tCategories(category), value: category }] : [];
  if (priority !== 'all') {
    pageFilters.push({
      key: 'priority',
      label: t(`priority.levels.${priority}`),
      value: priority,
    });
  }
  if (status !== 'all')
    pageFilters.push({ key: 'status', label: t(`status.${status}`), value: status });
  if (kpi) pageFilters.push({ key: 'kpi', label: tRegistry(`${kpi}.name`), value: kpi });
  useChatPageContext({
    pageName: t('title'),
    filters: pageFilters,
    suggestions: [
      ...(topAction ? [tChat('actionHow', { title: actionTexts(topAction, tTexts).title })] : []),
      tChat('actionsImpact'),
      tChat('actionsWeek'),
    ],
    referenceables: visible.slice(0, 5).map((action) => ({
      type: 'task' as const,
      id: action.id,
      label: actionTexts(action, tTexts).title,
    })),
    // And what else it shows (the owner's plan, item 8): the sort, the search, and once read,
    // the actions in view by the code the list shows, with how many it has.
    view: {
      sort: actionViewSort(sort),
      ...(search.trim() ? { search: search.trim() } : {}),
      ...(actions
        ? {
            rows: viewRows(visible, (action) => ({
              ref: actionCode(action),
              label: actionTexts(action, tTexts).title,
            })),
            total: visible.length,
          }
        : {}),
    },
  });

  if (isLoading) {
    return frame(
      <div className="space-y-4">
        <Skeleton className="h-8 w-full" />
        <div className="space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      </div>,
    );
  }

  if (loadFailed) {
    return frame(
      <div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-20 text-center">
        <AlertCircle className="h-8 w-8 text-muted-foreground" />
        <h2 className="mt-4 font-semibold">{t('error.title')}</h2>
        <Button variant="outline" className="mt-4" onClick={() => void load()}>
          {t('error.retry')}
        </Button>
      </div>,
    );
  }

  if (!actions?.length) {
    return frame(
      <div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-20 text-center dark:border-white/20">
        <ListChecks className="h-8 w-8 text-muted-foreground" />
        <h2 className="mt-4 font-semibold">{t('empty.title')}</h2>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">{t('empty.description')}</p>
      </div>,
    );
  }

  const list = actions ?? [];
  // Only the ticked rows still shown count: a filter or search hides the rest.
  const picked = canManage ? visible.filter((action) => checked.has(action.id)) : [];
  const focusLabel = (card: CardFocus) =>
    card === 'closedWeek' ? t('summary.closed', { count: filtered.length }) : t(`cards.${card}`);
  const toggleFocus = (card: CardFocus) => setFocus(focus === card ? null : card);
  // The figures are on Summary: one opens the List on the rows it counted.
  const onSummary = (card: ActionsSummaryFocus) => {
    if (card === 'closedWeek') showClosedWeek();
    else toggleFocus(card);
    setView('list');
  };

  // Export CSV, the tab's one action: an icon named on hover (the redesign's header).
  const exportAction = (
    <HeaderIconAction label={common('exportCsv')}>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={common('exportCsv')}
        data-action="actions.exportCsv"
        className="text-muted-foreground"
        onClick={handleExportCsv}
        disabled={visible.length === 0 || isExporting}
      >
        {isExporting ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Download className="h-4 w-4" />
        )}
      </Button>
    </HeaderIconAction>
  );

  return frame(
    <div className="space-y-4">
      {/* The list's card holds its own controls (owner, 11 Dec 2026): the
          categories, view and sort, then the filters and search, as Content's
          Opportunities has them. The rows scroll inside the card, as Tracked
          Prompts' do, so the controls stay in view all the way down. */}
      <Card data-slot="actions-list" className="gap-0 py-0">
        <div className="p-4 pb-0">{cardHead}</div>
        <div
          data-slot="actions-toolbar"
          className={cn('space-y-3 border-b px-4 py-3', summaryView && 'hidden')}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <CategoryPill
                label={t('allActions')}
                count={inStatus.length}
                isActive={category === 'all'}
                onClick={() => setCategory('all')}
              />
              {ACTION_CATEGORIES.filter((key) => (categoryCounts.get(key) ?? 0) > 0).map((key) => (
                <CategoryPill
                  key={key}
                  label={tCategories(key)}
                  count={categoryCounts.get(key) ?? 0}
                  isActive={category === key}
                  onClick={() => setCategory(key)}
                />
              ))}
              {/* A chip of its own beside the categories: on or off, whatever the category.
                  On from the URL, it shows with none too, to be turned off. */}
              {(fromProducts || fromProductsCount > 0) && (
                <CategoryPill
                  label={t('fromProducts')}
                  count={fromProductsCount}
                  isActive={fromProducts}
                  onClick={() => setFromProducts((on) => !on)}
                />
              )}
              {kpi && (
                <KpiPill
                  label={t('kpiFilter', { kpi: tRegistry(`${kpi}.name`) })}
                  count={kpiCount}
                  removeLabel={t('kpiFilterClear')}
                  onRemove={() => setKpi(null)}
                />
              )}
              {/* What a figure on Summary counted. */}
              {focus && (
                <KpiPill
                  slot="actions-focus-filter"
                  label={focusLabel(focus)}
                  count={filtered.length}
                  removeLabel={t('filters.clear')}
                  onRemove={() => setFocus(null)}
                />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {/* One choice per column; a header click turns it the other way round, and
                  the trigger names that too ("Least recently updated"). The Board orders
                  each column by the Priority Score. */}
              {board ? (
                <p data-card-image="skip" className="text-xs text-muted-foreground">
                  {t('board.hint')}
                </p>
              ) : (
                <Select
                  value={sort}
                  onValueChange={(v) => setSort((v ?? DEFAULT_ACTION_SORT) as ActionSort)}
                  items={ACTION_SORTS.map((key) => ({ value: key, label: t(`sort.${key}`) }))}
                >
                  <SelectTrigger className="h-8 min-w-44 text-xs">
                    <span className="text-muted-foreground">{t('sort.label')}:</span>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ACTION_SORT_CHOICES.map((key) => (
                      <SelectItem key={key} value={key}>
                        {t(`sort.${key}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {listView && visible.length > 0 && (
                <CardImage
                  card="actions"
                  title={t('title')}
                  range={pageFilters.map((filter) => filter.label).join(' · ')}
                />
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <FilterSelect
              label={t('filters.priority')}
              value={priority}
              onChange={(v) => setPriority(v as PriorityLevel | 'all')}
              options={PRIORITY_LEVELS.map((v) => ({ value: v, label: t(`priority.levels.${v}`) }))}
              allLabel={t('filters.all')}
            />
            {listView && (
              <FilterSelect
                label={t('filters.status')}
                value={status}
                onChange={(v) => setStatus(v as StatusChoice)}
                options={['open' as const, ...ACTION_STATUSES, 'stale' as const].map((v) => ({
                  value: v,
                  label: t(`status.${v}`),
                }))}
                allLabel={t('filters.all')}
              />
            )}
            {listView && closedStatus && (
              <FilterSelect
                label={t('filters.closed')}
                value={closed}
                onChange={(v) => setClosed(v as ClosedRange)}
                options={CLOSED_RANGES.filter((v) => v !== 'all').map((v) => ({
                  value: v,
                  label: t(`filters.closedRanges.${v}`),
                }))}
                allLabel={t('filters.closedRanges.all')}
              />
            )}
            <FilterSelect
              label={t('filters.assignee')}
              value={assignee}
              onChange={setAssignee}
              options={[
                { value: 'unassigned', label: t('filters.unassigned') },
                ...members.map((member) => ({
                  value: member.userId,
                  label: memberLabel(member),
                })),
              ]}
              allLabel={t('filters.all')}
            />
            <FilterSelect
              label={t('filters.source')}
              value={source}
              onChange={(v) => setSource(v as ActionSource | 'all')}
              options={presentSources.map((v) => ({ value: v, label: t(`sources.${v}`) }))}
              allLabel={t('filters.all')}
            />
            <FilterSelect
              label={t('filters.worker')}
              value={worker}
              onChange={(v) => setWorker(v as ActionWorker | 'all')}
              options={ACTION_WORKERS.map((v) => ({ value: v, label: t(`workers.${v}`) }))}
              allLabel={t('filters.all')}
            />
            {hasActiveFilters && (
              <Button variant="ghost" size="sm" className="text-xs" onClick={clearFilters}>
                <X className="h-3.5 w-3.5" />
                {t('filters.clear')}
              </Button>
            )}
            {/* Search at the row's end, longer, as on Content's Opportunities. */}
            <div className="relative ms-auto w-full sm:w-72">
              <Search className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('filters.search')}
                className="h-8 ps-8 text-xs"
              />
            </div>
          </div>
        </div>

        {summaryView ? (
          <>
            <div className="p-4 pb-0">
              <ActionsSummary
                counts={{
                  open: list.filter(isOpen).length,
                  // A first visit marks nothing New, so it says nothing either.
                  newSinceVisit: typeof lastVisit === 'string' ? newIds.size : null,
                  top: summary.top,
                  highest: summary.highest,
                  atRisk: summary.atRisk,
                  opportunities: summary.opportunities,
                  inProgress: summary.inProgress,
                  closedWeek: closedCount,
                  refreshedWeek: refreshedCount,
                }}
                focus={focus}
                onToggle={onSummary}
              />
            </div>
            <MonthSummary brandId={brand.id} />
          </>
        ) : board && (filtered.length > 0 || areaCards) ? (
          <div className="p-4">
            <ActionBoard
              actions={filtered}
              areaCards={areaCards}
              newIds={newIds}
              onSelect={(action) => selectAction(action.id)}
              onMove={(action, next, reason) => changeStatus(action, next, reason ?? null)}
              onAccept={(action) =>
                void runRowChange(
                  action,
                  () => acceptAction(brand.id, action.id),
                  t('board.accepted'),
                )
              }
              busyIds={busyIds}
              onKeep={keepAction}
              onDelete={removeAction}
              onStartNow={(action) => void startFromRow(action)}
              canDelete={canManage}
            />
          </div>
        ) : listView && visible.length > 0 ? (
          <ActionTable
            actions={visible}
            newIds={newIds}
            onSelect={(action) => selectAction(action.id)}
            onStatusChange={changeStatus}
            onKeep={keepAction}
            onDelete={removeAction}
            onStartNow={(action) => void startFromRow(action)}
            canDelete={canManage}
            busyIds={busyIds}
            sort={sort}
            onSortChange={setSort}
            checkedIds={canManage ? checked : undefined}
            onCheckedChange={canManage ? toggleChecked : undefined}
            proofs={proofs?.ids === proofIds ? proofs.tags : undefined}
            showResult={status === 'completed' || status === 'all'}
          />
        ) : (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            {/* Open by default: with every action closed, nothing is filtered but the status. */}
            <p className="text-sm text-muted-foreground">
              {hasActiveFilters || board ? t('noResults') : t('noOpen')}
            </p>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={hasActiveFilters || board ? clearFilters : () => setStatus('all')}
            >
              {hasActiveFilters || board ? t('filters.clear') : t('showAllStatuses')}
            </Button>
          </div>
        )}
      </Card>

      {/* Under the card, so it stays at the window's bottom edge while rows are ticked. */}
      {listView && visible.length > 0 && (
        <ActionBulkBar
          titles={picked.map((action) => actionTexts(action, tTexts).title)}
          busy={bulkBusy}
          onDismiss={(reason) =>
            void runBulk(
              picked,
              (action) => updateActionStatus(brand.id, action.id, 'dismissed', reason),
              (count) => t('bulk.dismissed', { count }),
            )
          }
          onDelete={() =>
            void runBulk(
              picked,
              (action) => deleteAction(action.id),
              (count) => t('bulk.deleted', { count }),
            )
          }
          onClear={() => setChecked(new Set())}
        />
      )}

      {/* From a row's menu or the board: the list has no tasks or kept
          prompts read, so it opens with content and no page. */}
      <WentLiveDialog
        open={goingLive !== null}
        onOpenChange={(open) => !open && setGoingLive(null)}
        busy={liveBusy}
        defaults={{ changeType: 'content', url: '', targetPrompts: null }}
        onSkip={() => {
          const action = goingLive;
          setGoingLive(null);
          if (action) completeAction(action, true);
        }}
        onStart={async (input) => {
          const action = goingLive;
          if (!action) return;
          setLiveBusy(true);
          const measured = await markLive(action.id, input);
          setLiveBusy(false);
          if (!measured) return;
          setGoingLive(null);
          completeAction(action, false);
        }}
      />
      <ActionDrawer
        brandId={brand.id}
        action={selected}
        members={members}
        onOpenChange={(open) => {
          if (!open) selectAction(null);
        }}
        onChanged={() => void load()}
        onPatched={patchAction}
      />
    </div>,
    <>
      {exportAction}
      <BoardViewToggle
        view={view}
        onChange={setView}
        label={t('board.viewLabel')}
        labels={{
          list: t('board.view.list'),
          board: t('board.view.board'),
          summary: t('board.view.summary'),
        }}
        views={ACTION_VIEWS}
        actionPrefix="actions.view"
      />
    </>,
    false,
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
  allLabel,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  allLabel: string;
}) {
  const items = [{ value: 'all', label: allLabel }, ...options];
  return (
    <Select value={value} onValueChange={(v) => onChange(v ?? 'all')} items={items}>
      <SelectTrigger
        data-guide={options.some((o) => o.value === 'unassigned') ? 'assignee-filter' : undefined}
        className="h-8 w-36 text-xs"
      >
        <span className="text-muted-foreground">{label}:</span>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{allLabel}</SelectItem>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function CategoryPill({
  label,
  count,
  isActive,
  onClick,
}: {
  label: string;
  count: number;
  isActive: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={isActive}
      className={cn(
        'flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors',
        isActive ? SEGMENT_ON + ' border-transparent dark:border-foreground/30' : SEGMENT_OFF,
      )}
    >
      {label}
      <span className="text-xs text-muted-foreground">{count}</span>
    </button>
  );
}

/** The KPI chip (?kpi=): on while it shows, the × takes it off. */
function KpiPill({
  slot = 'actions-kpi-filter',
  label,
  count,
  removeLabel,
  onRemove,
}: {
  slot?: string;
  label: string;
  count: number;
  removeLabel: string;
  onRemove: () => void;
}) {
  return (
    <span
      data-slot={slot}
      data-card-image="skip"
      className={cn(
        'flex h-8 items-center gap-1.5 rounded-md border border-transparent ps-3 pe-1 text-xs font-medium dark:border-foreground/30',
        SEGMENT_ON,
      )}
    >
      {label}
      <span className="text-xs text-muted-foreground">{count}</span>
      <button
        type="button"
        aria-label={removeLabel}
        title={removeLabel}
        onClick={onRemove}
        className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="h-3.5 w-3.5" aria-hidden />
      </button>
    </span>
  );
}
