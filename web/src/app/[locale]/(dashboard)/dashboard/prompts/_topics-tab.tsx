'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { useBrandStore } from '@/stores/use-brand-store';
import { useUserRole } from '@/hooks/use-user-role';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import {
  deleteTopic,
  getPromptCountByTopic,
  type TopicOverviewRow,
  type TopicOverviewSummary,
} from '@/lib/actions/topic';
import { noteExport } from '@/lib/activity-log/note-transfer';
import { readUrlChoice, readUrlParam, writeUrlParams } from '@/lib/url-state';
import { getTopicMap, getTopicsOverview } from '@/lib/prompt-tab-reads';
import type { TopicMapData } from '@/lib/topics/map';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { TopicMap } from './_topic-map';
import { createReadCache, readKey } from '@/components/brand-visibility/read-cache';
import { customUtcWindow } from '@/lib/topic-trend';
import type { PromptRange, PromptRangePreset } from '@/config/prompt-options';
import { TopicSuggestionsCard } from './_topic-suggestions-card';
import { TopicsManageSheet, type TopicRef } from './_topics-manage-sheet';
import { CardImage, CardImageRow } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { HeaderIconAction } from '@/components/layout/header-icon-action';
import { toast } from 'sonner';
import { Plus } from 'lucide-react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Download,
  Minus,
  MoreHorizontal,
  Network,
  RotateCw,
  Settings2,
  Table2,
  Tag,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { toCsv } from '@/lib/csv';
import { formatRelative } from '@/lib/format-relative';
import { formatNumber } from '@/lib/format';
import { exportFileName } from '@/lib/white-label/export-name';
import { compareNullsLast, type SortDir } from './prompt-sort';
import { viewRows, type ChatPageView } from '@/lib/chat/page-view';

// ─── Helpers ─────────────────────────────────────────────────────────────

function visibilityBarColor(score: number) {
  if (score >= 75) return 'bg-emerald-500';
  if (score >= 50) return 'bg-amber-500';
  if (score >= 25) return 'bg-orange-500';
  return 'bg-rose-500';
}

function visibilityTextColor(score: number) {
  if (score >= 75) return 'text-emerald-600 dark:text-emerald-400';
  if (score >= 50) return 'text-amber-600 dark:text-amber-400';
  if (score >= 25) return 'text-orange-600 dark:text-orange-400';
  return 'text-rose-600 dark:text-rose-400';
}

const TOPIC_EXPORT_HEADERS = [
  'topic',
  'prompt_count',
  'visibility_rate',
  'visible_prompts',
  'active_prompts',
  'visibility_change',
  'total_mentions',
  'total_citations',
  'share_of_voice',
  'top_competitor',
  'top_competitor_sov',
  'last_run_at',
];

/** The leaderboard card's views (#3476), kept in the address as ?topicView=map. */
const TOPIC_VIEWS = ['table', 'map'] as const;
type TopicView = (typeof TOPIC_VIEWS)[number];
const TOPIC_VIEW_ICONS = { table: Table2, map: Network } as const;

// ─── Sparkline ───────────────────────────────────────────────────────────

function Sparkline({ points }: { points: number[] }) {
  if (!points.length) return null;
  const width = 80;
  const height = 24;
  const max = Math.max(...points, 1);
  const min = Math.min(...points);
  const range = max - min || 1;
  const step = width / Math.max(points.length - 1, 1);

  const path = points
    .map((p, i) => {
      const x = i * step;
      const y = height - ((p - min) / range) * height;
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(' ');

  const last = points[points.length - 1];
  const first = points[0];
  const trendUp = last >= first;

  return (
    <svg width={width} height={height} className="inline-block">
      <path
        d={path}
        fill="none"
        strokeWidth={1.5}
        className={trendUp ? 'stroke-emerald-500' : 'stroke-rose-500'}
      />
    </svg>
  );
}

// ─── KPI Card ────────────────────────────────────────────────────────────

/**
 * One of the four cards over the leaderboard, as the owner's mockup draws
 * them (2026-11-30): a small capitalised label, the figure, and a line under
 * it, cut with an ellipsis on a narrow card (the whole line on hover).
 */
function KpiCard({
  label,
  value,
  sub,
  tone = 'neutral',
}: {
  label: string;
  value: string | number;
  sub?: string;
  tone?: 'neutral' | 'positive' | 'negative' | 'warning';
}) {
  const toneClasses: Record<string, string> = {
    neutral: 'text-foreground',
    positive: 'text-emerald-600 dark:text-emerald-400',
    negative: 'text-rose-600 dark:text-rose-400',
    warning: 'text-amber-600 dark:text-amber-400',
  };
  return (
    <Card className="gap-0 px-4 py-3.5" data-slot="topics-kpi">
      <div
        className="truncate text-[11px] font-medium uppercase tracking-wider text-muted-foreground"
        title={label}
      >
        {label}
      </div>
      <div
        className={cn(
          'mt-2 text-[28px] font-semibold leading-tight tracking-tight tabular-nums',
          toneClasses[tone],
        )}
      >
        {value}
      </div>
      {sub && (
        <p className="mt-1 truncate text-[13px] text-muted-foreground" title={sub}>
          {sub}
        </p>
      )}
    </Card>
  );
}

// ─── Sortable leaderboard columns ─────────────────────────────────────────

type TopicSortKey = 'prompts' | 'visibility' | 'sov' | 'mentions' | 'citations' | 'lastRun';

/**
 * Clickable header that toggles asc⇄desc for its column and marks the active
 * sort with a chevron. Mirrors the Prompts page's SortableHead (#597).
 */
function SortableHead({
  children,
  className,
  sortKey,
  activeSort,
  dir,
  onSort,
}: {
  children: React.ReactNode;
  className?: string;
  sortKey: TopicSortKey;
  activeSort: TopicSortKey;
  dir: SortDir;
  onSort: (key: TopicSortKey) => void;
}) {
  const t = useTranslations('topics');
  const active = activeSort === sortKey;
  return (
    <TableHead
      className={className}
      aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        aria-label={t('sortBy', { column: typeof children === 'string' ? children : sortKey })}
        className={cn(
          'inline-flex items-center gap-1 transition-colors hover:text-foreground',
          active ? 'text-foreground' : 'text-muted-foreground',
        )}
      >
        {children}
        {active &&
          (dir === 'asc' ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          ))}
      </button>
    </TableHead>
  );
}

// ─── Row menu ────────────────────────────────────────────────────────────

/** How long a deleted topic can be put back; it is deleted for real after. */
const DELETE_UNDO_MS = 10_000;

/**
 * Deletes a topic whose Undo window was cut short by leaving the tab or the
 * page. Sent with keepalive, so a closing or reloading page still sends it.
 */
function deleteTopicOnLeave(id: string) {
  fetch(`/api/topics/${encodeURIComponent(id)}`, { method: 'DELETE', keepalive: true })
    .then((res) => {
      if (!res.ok) console.error('Failed to delete the topic', res.status);
    })
    .catch((err) => console.error('Failed to delete the topic', err));
}

/** A leaderboard row's "…" menu, for admins and managers. */
function TopicRowMenu({ name, onDelete }: { name: string; onDelete: () => void }) {
  const t = useTranslations('topics.rowMenu');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        aria-label={t('label', { name })}
      >
        <MoreHorizontal className="h-4 w-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuItem variant="destructive" onClick={onDelete}>
          <Trash2 className="h-3.5 w-3.5" />
          {t('delete')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ─── Tab ─────────────────────────────────────────────────────────────────

/**
 * The Prompts page's Topics tab: the topic leaderboard, over the
 * page's date range (Location doesn't apply). Loaded only when the tab is
 * shown, as its own chunk, so it costs the other tabs nothing.
 */
export function TopicsTab({
  actionsSlot,
  dateRange = null,
  range,
  rangePreset,
  customFrom,
  customTo,
  onLoaded,
  onCountChange,
  openAddTopic: addTopicRequested = false,
  onAddTopicOpened,
  onChatView,
}: {
  /**
   * The Prompts page's place for a tab's buttons, beside the tabs, after the
   * date range (the owner's mockup, 2026-11-30): Export CSV and Manage topics
   * as icons named on hover, as Tracked's Export CSV and "…" are, then Add
   * Topic, as Tracked's Add prompt. Null until mounted.
   */
  actionsSlot: HTMLElement | null;
  /**
   * The page's period (24h … Custom), in the leaderboard's card by its views
   * (owner, 24 Dec 2026). It governs the KPIs above it too.
   */
  dateRange?: React.ReactNode;
  /** The page's range resolved; null for a custom range with no dates yet. */
  range: PromptRange | null;
  rangePreset: PromptRangePreset;
  customFrom: string;
  customTo: string;
  /** Called once the first read has finished, so the page can load the rest. */
  onLoaded?: () => void;
  /** The brand's topics, counted after each read: the count beside the page's Topics tab. */
  onCountChange?: (count: number) => void;
  /**
   * The page asks for Add Topic: "Add a topic" in Add prompt, Suggestions or
   * Query Fan-out on a brand without topics switched to this tab. It opens
   * once, and `onAddTopicOpened` hands the request back.
   */
  openAddTopic?: boolean;
  onAddTopicOpened?: () => void;
  /**
   * What Chat's side panel sees of the table (the owner's plan of 2026-11-16, step 9): the
   * sort once a header other than Visibility (highest first) is picked, and once read the
   * topics in the table's order by id, with how many.
   */
  onChatView?: (view: ChatPageView | null) => void;
}) {
  const t = useTranslations('topics');
  const common = useTranslations('common');
  const tTable = useTranslations('prompts.table');
  const activeBrandId = useBrandStore((s) => s.activeBrandId);
  const activeBrand = useBrandStore(
    (s) => s.brands.find((brand) => brand.id === s.activeBrandId) ?? null,
  );
  const { canManage } = useUserRole();
  // A read-only workspace (plan not active): Add Topic opens the upgrade dialog instead.
  const { guard } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const [loadedTopics, setTopics] = useState<TopicOverviewRow[]>([]);
  const [unassignedPromptCount, setUnassignedPromptCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Manage topics, a side sheet on this tab (the owner's ask, 2026-11-30):
  // the brand's separate Topics page was slow to open. Add Topic opens the
  // same sheet with its add field focused.
  const [manageOpen, setManageOpen] = useState(false);
  const [focusAdd, setFocusAdd] = useState(false);
  // Changes when a delete lands, so an open sheet reads its list again.
  const [deletedVersion, setDeletedVersion] = useState(0);
  const openManage = () => {
    setFocusAdd(false);
    setManageOpen(true);
  };
  const openAddTopic = guard(
    () => {
      setFocusAdd(true);
      setManageOpen(true);
    },
    { action: tActions('addTopics') },
  );
  const tDelete = useTranslations('topics.delete');
  // The topic whose delete is being confirmed, and the prompts each topic
  // holds, paused ones too, read as its dialog opens ('failed' if they
  // couldn't be). Deleting moves all of them to no topic, not only the active
  // ones the Prompts column counts.
  const [confirmDelete, setConfirmDelete] = useState<TopicRef | null>(null);
  // Kept apart from the topic, so the dialog's text stays while it closes.
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleteCounts, setDeleteCounts] = useState<Record<string, number | 'failed'>>({});
  // Topics deleted from the row menu, hidden at once and deleted for real
  // after the Undo window, as the Prompts tab deletes prompts (PROMPT-006):
  // an Undo inside it changes nothing in the database. A deleted topic stays
  // in the set, so a read that started before the delete can't show it again.
  const [pendingDeletes, setPendingDeletes] = useState<Set<string>>(() => new Set());
  const deleteTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const topics = useMemo(
    () => loadedTopics.filter((topic) => !pendingDeletes.has(topic.id)),
    [loadedTopics, pendingDeletes],
  );
  // Default matches the previous hard-coded order (#597): visibility descending.
  // Table or Map (#3476), read from the address after mount.
  const [topicView, setTopicView] = useState<TopicView>('table');
  useEffect(() => {
    setTopicView(readUrlChoice('topicView', TOPIC_VIEWS, 'table'));
  }, []);
  const changeTopicView = (next: TopicView) => {
    setTopicView(next);
    writeUrlParams({ topicView: next }, { topicView: 'table' });
  };
  // What the tab read, by brand and period: a period picked again shows its
  // figures at once and reads them again quietly. Emptied when topics change.
  const seenRef = useRef(createReadCache());
  // The Map's data, read when the Map is shown, for the tab's period.
  const [mapData, setMapData] = useState<TopicMapData | null>(null);
  const [mapError, setMapError] = useState(false);
  const mapRequestRef = useRef(0);
  const loadMap = useCallback(async () => {
    if (!activeBrandId || !range) return;
    const request = ++mapRequestRef.current;
    const key = readKey('map', activeBrandId, rangePreset, customFrom, customTo);
    // Held for the read: one overtaken by a topic change must not fill the new one.
    const cache = seenRef.current;
    const seen = cache.get<TopicMapData>(key);
    setMapData(seen ?? null);
    setMapError(false);
    try {
      const window =
        rangePreset === 'custom'
          ? customUtcWindow(customFrom, customTo, range)
          : { from: range.from, to: range.to };
      const data = await getTopicMap(activeBrandId, window);
      cache.set(key, data);
      if (request === mapRequestRef.current) setMapData(data);
    } catch (err) {
      if (request !== mapRequestRef.current) return;
      console.error('Failed to load the topic map', err);
      // The figures shown stay; without any, the card says the read failed.
      if (!seen) setMapError(true);
    }
  }, [activeBrandId, range, rangePreset, customFrom, customTo]);
  useEffect(() => {
    if (topicView === 'map') void loadMap();
  }, [topicView, loadMap]);
  const [sortKey, setSortKey] = useState<TopicSortKey>('visibility');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  // Only the latest request may fill the table: a slow 90-day read must not
  // land after the 24-hour one picked since.
  const requestRef = useRef(0);
  const onLoadedRef = useRef(onLoaded);
  const onCountRef = useRef(onCountChange);
  useEffect(() => {
    onLoadedRef.current = onLoaded;
    onCountRef.current = onCountChange;
  }, [onLoaded, onCountChange]);

  const handleSort = useCallback(
    (key: TopicSortKey) => {
      setSortDir((prevDir) => (sortKey === key && prevDir === 'desc' ? 'asc' : 'desc'));
      setSortKey(key);
    },
    [sortKey],
  );

  const loadData = useCallback(async () => {
    if (!activeBrandId) {
      setTopics([]);
      setLoading(false);
      return;
    }
    if (!range) return;
    const request = ++requestRef.current;
    const key = readKey('topics', activeBrandId, rangePreset, customFrom, customTo);
    const cache = seenRef.current;
    const seen = cache.get<TopicOverviewSummary>(key);
    const show = (data: TopicOverviewSummary) => {
      setTopics(data.topics);
      setUnassignedPromptCount(data.unassignedPromptCount);
      onCountRef.current?.(data.topics.length);
    };
    if (seen) show(seen);
    setLoading(!seen);
    setError(null);
    try {
      const window =
        rangePreset === 'custom'
          ? customUtcWindow(customFrom, customTo, range)
          : { from: range.from, to: range.to };
      const data = await getTopicsOverview(activeBrandId, window);
      cache.set(key, data);
      if (request !== requestRef.current) return;
      show(data);
    } catch (err) {
      if (request !== requestRef.current) return;
      console.error('Failed to load topics overview', err);
      if (seen) return;
      setError(err instanceof Error ? err.message : t('loadError'));
      toast.error(t('loadError'));
    } finally {
      if (request === requestRef.current) setLoading(false);
      onLoadedRef.current?.();
    }
  }, [activeBrandId, range, rangePreset, customFrom, customTo, t]);

  // "Add a topic" from a prompt flow on a brand without one (?new=1) opens
  // Add Topic (Manage topics, its add field focused) once: closed, it
  // doesn't open again on a reload. Read-only, it opens the upgrade dialog,
  // as the button does. Before the first read, so the URL is rewritten while
  // no server action is in flight.
  useEffect(() => {
    if (readUrlParam('new') !== '1') return;
    writeUrlParams({ new: null });
    if (canManage) openAddTopic();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one read of the URL after mount
  }, []);

  // The same asked for by the page, from one of its own tabs.
  useEffect(() => {
    if (!addTopicRequested) return;
    onAddTopicOpened?.();
    if (canManage) openAddTopic();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per request
  }, [addTopicRequested]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // After a topic was added, renamed or deleted, no period's figures hold.
  const reloadChanged = useCallback(() => {
    seenRef.current = createReadCache();
    return loadData();
  }, [loadData]);

  // A delete lands after its Undo window, and reads the tab again with the
  // range picked by then.
  const reloadChangedRef = useRef(reloadChanged);
  useEffect(() => {
    reloadChangedRef.current = reloadChanged;
  }, [reloadChanged]);

  // Only Undo stops a delete: one still waiting is sent at once when the tab
  // unmounts (switching tabs) or the page closes, reloads or is left.
  useEffect(() => {
    const timers = deleteTimers.current;
    const leave = () => {
      for (const [id, timer] of timers) {
        clearTimeout(timer);
        deleteTopicOnLeave(id);
      }
      timers.clear();
    };
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      leave();
    };
  }, []);

  const sortedTopics = useMemo(() => {
    const valueOf = (row: TopicOverviewRow): number | null => {
      switch (sortKey) {
        case 'prompts':
          return row.promptCount;
        case 'visibility':
          return row.visibilityRate;
        case 'sov':
          return row.shareOfVoice;
        case 'mentions':
          return row.totalMentions;
        case 'citations':
          return row.totalCitations;
        case 'lastRun':
          return row.lastRunAt ? new Date(row.lastRunAt).getTime() : null;
      }
    };
    return [...topics].sort((a, b) => compareNullsLast(valueOf(a), valueOf(b), sortDir));
  }, [topics, sortKey, sortDir]);

  const chatView = loading
    ? null
    : JSON.stringify({
        ...(sortKey !== 'visibility' || sortDir !== 'desc'
          ? { sort: { key: sortKey, dir: sortDir } }
          : {}),
        rows: viewRows(sortedTopics, (topic) => ({ ref: topic.id, label: topic.name })),
        total: sortedTopics.length,
      } satisfies ChatPageView);
  useEffect(() => {
    onChatView?.(chatView ? (JSON.parse(chatView) as ChatPageView) : null);
  }, [onChatView, chatView]);
  useEffect(() => () => onChatView?.(null), [onChatView]);

  const kpis = useMemo(() => {
    if (topics.length === 0) return null;
    const withData = topics.filter((t) => t.visibilityRate > 0);
    if (withData.length === 0) {
      return {
        total: topics.length,
        best: null as TopicOverviewRow | null,
        weakest: null as TopicOverviewRow | null,
        gainer: null as TopicOverviewRow | null,
      };
    }
    const best = [...withData].sort((a, b) => b.visibilityRate - a.visibilityRate)[0];
    const weakest = [...withData].sort((a, b) => a.visibilityRate - b.visibilityRate)[0];
    const withChange = topics.filter((t) => t.visibilityChange !== null);
    const gainer = withChange.length
      ? [...withChange].sort((a, b) => (b.visibilityChange ?? 0) - (a.visibilityChange ?? 0))[0]
      : null;

    return {
      total: topics.length,
      best,
      weakest,
      gainer,
    };
  }, [topics]);

  const canExport = !loading && topics.length > 0;

  const handleExportCsv = useCallback(async () => {
    if (!canExport) return;

    const rows = topics.map((t) => ({
      topic: t.name,
      prompt_count: t.promptCount,
      visibility_rate: t.visibilityRate,
      visible_prompts: t.visiblePrompts,
      active_prompts: t.activePrompts,
      visibility_change: t.visibilityChange ?? '',
      total_mentions: t.totalMentions,
      total_citations: t.totalCitations,
      share_of_voice: t.shareOfVoice,
      top_competitor: t.topCompetitor?.name ?? '',
      top_competitor_sov: t.topCompetitor?.sov ?? '',
      last_run_at: t.lastRunAt ?? '',
    }));

    const csv = toCsv(rows, TOPIC_EXPORT_HEADERS);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const date = new Date().toISOString().slice(0, 10);
    const slug = activeBrand?.slug ?? 'brand';

    link.href = url;
    link.download = await exportFileName(`${slug}_topics_${rangePreset}_${date}.csv`);
    link.click();

    URL.revokeObjectURL(url);
    noteExport(activeBrand?.id, 'topics', 'csv', rows.length);
  }, [activeBrand?.id, activeBrand?.slug, canExport, rangePreset, topics]);

  if (!activeBrandId) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <Card className="max-w-md">
          <CardContent className="pt-6 text-center">
            <Tag className="mx-auto h-10 w-10 text-muted-foreground/50" />
            <h2 className="mt-3 text-base font-semibold">{t('noBrandTitle')}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t('noBrandBody')}</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const askDelete = (topic: TopicRef) => {
    setConfirmDelete(topic);
    setConfirmOpen(true);
    setDeleteCounts((counts) => {
      const next = { ...counts };
      delete next[topic.id];
      return next;
    });
    getPromptCountByTopic(activeBrandId, topic.id).then(
      (count) => setDeleteCounts((counts) => ({ ...counts, [topic.id]: count })),
      () => setDeleteCounts((counts) => ({ ...counts, [topic.id]: 'failed' })),
    );
  };

  const restoreTopic = (id: string) =>
    setPendingDeletes((set) => {
      const next = new Set(set);
      next.delete(id);
      return next;
    });

  const runDelete = async (topic: TopicRef) => {
    try {
      await deleteTopic(topic.id);
    } catch (err) {
      console.error('Failed to delete the topic', err);
      restoreTopic(topic.id);
      toast.error(tDelete('failed', { name: topic.name }));
      return;
    }
    setDeletedVersion((version) => version + 1);
    // Its prompts now count as prompts without a topic.
    await reloadChangedRef.current();
  };

  const undoDelete = (id: string) => {
    const timer = deleteTimers.current.get(id);
    if (timer === undefined) return;
    clearTimeout(timer);
    deleteTimers.current.delete(id);
    restoreTopic(id);
  };

  const deleteWithUndo = (topic: TopicRef) => {
    setPendingDeletes((set) => new Set(set).add(topic.id));
    const timer = setTimeout(() => {
      deleteTimers.current.delete(topic.id);
      void runDelete(topic);
    }, DELETE_UNDO_MS);
    deleteTimers.current.set(topic.id, timer);
    toast(tDelete('deleted'), {
      description: topic.name,
      duration: DELETE_UNDO_MS,
      action: { label: tDelete('undo'), onClick: () => undoDelete(topic.id) },
    });
  };

  const deleteCount = confirmDelete ? deleteCounts[confirmDelete.id] : undefined;

  // Delete topic, from a row's "…" menu or from Manage topics: it says what
  // happens to the topic's prompts, then the topic waits out its Undo. Over
  // the sheet it opens as the sheet's own child, so it closes before it.
  const deleteDialog = canManage ? (
    <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="break-words text-base">
            {tDelete('title', { name: confirmDelete?.name ?? '' })}
          </DialogTitle>
          <DialogDescription className="break-words">
            {deleteCount === undefined
              ? tDelete('counting')
              : deleteCount === 'failed'
                ? tDelete('promptsKept')
                : tDelete('prompts', { count: deleteCount })}{' '}
            {tDelete('undoHint')}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>{tDelete('keep')}</DialogClose>
          <Button
            variant="destructive"
            disabled={deleteCount === undefined}
            onClick={() => {
              if (confirmDelete) deleteWithUndo(confirmDelete);
              setConfirmOpen(false);
            }}
          >
            <Trash2 className="me-2 h-4 w-4" />
            {tDelete('confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ) : null;

  return (
    <div className="space-y-6">
      {actionsSlot &&
        createPortal(
          <>
            <HeaderIconAction
              label={common('exportCsv')}
              reason={!canExport ? t('exportHint') : undefined}
            >
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={common('exportCsv')}
                onClick={handleExportCsv}
                disabled={!canExport}
                className="text-muted-foreground"
                data-action="export-csv"
              >
                <Download className="h-4 w-4" />
              </Button>
            </HeaderIconAction>
            <HeaderIconAction label={t('manageTopics')}>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t('manageTopics')}
                onClick={openManage}
                className="text-muted-foreground"
                data-action="manage-topics"
              >
                <Settings2 className="h-4 w-4" />
              </Button>
            </HeaderIconAction>
            {canManage && (
              <Button type="button" className="ms-1 gap-2" onClick={openAddTopic}>
                <Plus className="h-4 w-4" />
                {t('addTopic')}
              </Button>
            )}
          </>,
          actionsSlot,
        )}
      <TopicsManageSheet
        key={activeBrandId}
        open={manageOpen}
        onOpenChange={setManageOpen}
        brandId={activeBrandId}
        canManage={canManage}
        focusAdd={focusAdd}
        hidden={pendingDeletes}
        version={deletedVersion}
        onChanged={() => void reloadChanged()}
        onDelete={askDelete}
      >
        {manageOpen && deleteDialog}
      </TopicsManageSheet>
      {!manageOpen && deleteDialog}

      {/* KPIs */}
      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-[104px]" />
          ))}
        </div>
      ) : kpis ? (
        <CardImageRow
          card="topic-figures"
          title={t('leaderboardTitle')}
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        >
          <KpiCard
            label={t('kpi.trackedTopics')}
            value={kpis.total}
            sub={
              unassignedPromptCount > 0
                ? t('kpi.unassignedPrompts', { count: unassignedPromptCount })
                : t('kpi.allCategorised')
            }
          />
          <KpiCard
            label={t('kpi.bestPerformer')}
            value={kpis.best ? kpis.best.visibilityRate : '—'}
            sub={kpis.best?.name ?? t('kpi.noDataYet')}
            tone="positive"
          />
          <KpiCard
            label={t('kpi.biggestGap')}
            value={kpis.weakest ? kpis.weakest.visibilityRate : '—'}
            sub={kpis.weakest?.name ?? t('kpi.noDataYet')}
            tone="warning"
          />
          <KpiCard
            label={t('kpi.topMover')}
            value={
              kpis.gainer && kpis.gainer.visibilityChange !== null
                ? t('ptsChange', {
                    value: `${kpis.gainer.visibilityChange > 0 ? '+' : ''}${kpis.gainer.visibilityChange.toFixed(1)}`,
                  })
                : '—'
            }
            sub={kpis.gainer?.name ?? t('kpi.notEnoughData')}
            tone={
              kpis.gainer?.visibilityChange && kpis.gainer.visibilityChange >= 0
                ? 'positive'
                : 'negative'
            }
          />
        </CardImageRow>
      ) : null}

      {/* Topic Suggestions (#463) — collapsed by default, naming the open
          ideas; never generates on page load. */}
      <TopicSuggestionsCard
        brandId={activeBrandId}
        canManage={canManage}
        onAccepted={reloadChanged}
      />

      {/* Leaderboard */}
      <Card>
        <CardHeader className="flex flex-row items-start gap-3 pb-3">
          <div className="min-w-0">
            <CardTitle className="text-sm font-medium">{t('leaderboardTitle')}</CardTitle>
            <p className="text-xs text-muted-foreground">
              {topicView === 'map' ? t('map.hint') : t('leaderboardHint')}
            </p>
          </div>
          <div className="ms-auto flex shrink-0 flex-wrap items-end justify-end gap-2">
            <div className="contents" data-card-image="skip">
              {dateRange}
            </div>
            <div
              role="group"
              aria-label={t('map.view')}
              className="inline-flex shrink-0 gap-0.5 rounded-full bg-muted p-[3px] dark:bg-muted/40"
            >
              {TOPIC_VIEWS.map((v) => {
                const Icon = TOPIC_VIEW_ICONS[v];
                return (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={topicView === v}
                    onClick={() => changeTopicView(v)}
                    className={cn(
                      'inline-flex h-[30px] items-center gap-1.5 rounded-full px-3.5 text-sm transition-colors',
                      topicView === v ? SEGMENT_ON + ' font-semibold' : SEGMENT_OFF,
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden />
                    {t(`map.views.${v}`)}
                  </button>
                );
              })}
            </div>
            {!loading &&
              !error &&
              topics.length > 0 &&
              (topicView !== 'map' || (mapData && !mapError)) && (
                <CardImage card={topicView === 'map' ? 'topic-map' : 'topic-leaderboard'} />
              )}
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {topicView === 'map' && !loading && !error && topics.length > 0 ? (
            mapError ? (
              <div className="py-14 text-center text-sm">
                <AlertCircle className="mx-auto h-9 w-9 text-destructive/60" />
                <p className="mt-2 font-medium">{t('map.loadError')}</p>
                <Button
                  className="mt-4 gap-2"
                  size="sm"
                  variant="outline"
                  onClick={() => void loadMap()}
                >
                  <RotateCw className="h-4 w-4" />
                  {common('retry')}
                </Button>
              </div>
            ) : mapData ? (
              <TopicMap data={mapData} />
            ) : (
              <div className="space-y-2 p-6" data-slot="topic-map-loading">
                <Skeleton className="h-[420px]" />
              </div>
            )
          ) : loading ? (
            <div className="p-6 space-y-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-12" />
              ))}
            </div>
          ) : error ? (
            <div className="py-14 text-center text-sm">
              <AlertCircle className="mx-auto h-9 w-9 text-destructive/60" />
              <p className="mt-2 font-medium">{t('loadError')}</p>
              <Button
                className="mt-4 gap-2"
                size="sm"
                variant="outline"
                onClick={() => void loadData()}
              >
                <RotateCw className="h-4 w-4" />
                {common('retry')}
              </Button>
            </div>
          ) : topics.length === 0 ? (
            <div className="py-14 text-center text-sm text-muted-foreground">
              <Tag className="mx-auto h-9 w-9 text-muted-foreground/40" />
              <p className="mt-2">{t('emptyTitle')}</p>
              <p className="text-xs">{t('emptyBody')}</p>
              {canManage && (
                <Button className="mt-4" onClick={openAddTopic}>
                  <Plus className="me-2 h-4 w-4" />
                  {t('addTopic')}
                </Button>
              )}
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="ps-6">{t('columns.topic')}</TableHead>
                  <SortableHead
                    className="text-end"
                    sortKey="prompts"
                    activeSort={sortKey}
                    dir={sortDir}
                    onSort={handleSort}
                  >
                    {t('columns.prompts')}
                  </SortableHead>
                  <SortableHead
                    sortKey="visibility"
                    activeSort={sortKey}
                    dir={sortDir}
                    onSort={handleSort}
                  >
                    {t('columns.visibility')}
                  </SortableHead>
                  <SortableHead
                    className="text-end"
                    sortKey="sov"
                    activeSort={sortKey}
                    dir={sortDir}
                    onSort={handleSort}
                  >
                    {t('columns.sov')}
                  </SortableHead>
                  <SortableHead
                    className="text-end"
                    sortKey="mentions"
                    activeSort={sortKey}
                    dir={sortDir}
                    onSort={handleSort}
                  >
                    {t('columns.mentions')}
                  </SortableHead>
                  <SortableHead
                    className="text-end"
                    sortKey="citations"
                    activeSort={sortKey}
                    dir={sortDir}
                    onSort={handleSort}
                  >
                    {t('columns.citations')}
                  </SortableHead>
                  <TableHead>{t('columns.trend')}</TableHead>
                  <TableHead>{t('columns.topCompetitor')}</TableHead>
                  <SortableHead
                    className="text-end"
                    sortKey="lastRun"
                    activeSort={sortKey}
                    dir={sortDir}
                    onSort={handleSort}
                  >
                    {t('columns.lastRun')}
                  </SortableHead>
                  <TableHead className="pe-6 text-end w-[40px]">
                    <span className="sr-only">{tTable('actions')}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedTopics.map((topic) => (
                  <TableRow key={topic.id} className="group hover:bg-muted/50">
                    <TableCell className="ps-6 font-medium text-sm">
                      <Link
                        href={`/dashboard/prompts/topics/${topic.id}`}
                        className="hover:underline"
                      >
                        {topic.name}
                      </Link>
                    </TableCell>
                    <TableCell className="text-end tabular-nums text-sm">
                      {topic.promptCount}
                    </TableCell>
                    <TableCell className="min-w-[160px]">
                      {topic.activePrompts > 0 ? (
                        <div
                          className="flex items-center gap-2"
                          title={t('appearedIn', {
                            visible: topic.visiblePrompts,
                            active: topic.activePrompts,
                          })}
                        >
                          <span
                            className={cn(
                              'text-sm font-semibold tabular-nums w-11',
                              visibilityTextColor(topic.visibilityRate),
                            )}
                          >
                            {topic.visibilityRate}
                          </span>
                          <div className="h-1.5 flex-1 max-w-[90px] rounded-full bg-muted overflow-hidden">
                            <div
                              className={cn(
                                'h-full rounded-full',
                                visibilityBarColor(topic.visibilityRate),
                              )}
                              style={{
                                width: `${Math.min(100, topic.visibilityRate)}%`,
                              }}
                            />
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-end tabular-nums text-sm">
                      {topic.shareOfVoice > 0 ? `${topic.shareOfVoice}%` : '—'}
                    </TableCell>
                    <TableCell className="text-end tabular-nums text-sm">
                      {formatNumber(topic.totalMentions)}
                    </TableCell>
                    <TableCell className="text-end tabular-nums text-sm">
                      {formatNumber(topic.totalCitations)}
                    </TableCell>
                    <TableCell>
                      {/* Under two days there is no line, only the change. */}
                      {topic.trendSparkline.some((v) => v > 0) ||
                      topic.visibilityChange !== null ? (
                        <div className="flex items-center gap-2">
                          {topic.trendSparkline.some((v) => v > 0) && (
                            <Sparkline points={topic.trendSparkline} />
                          )}
                          {topic.visibilityChange !== null && topic.visibilityChange !== 0 && (
                            <span
                              className={cn(
                                'text-xs font-medium tabular-nums',
                                topic.visibilityChange > 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400',
                              )}
                            >
                              {topic.visibilityChange > 0 ? (
                                <TrendingUp className="h-3 w-3 inline me-0.5" />
                              ) : (
                                <TrendingDown className="h-3 w-3 inline me-0.5" />
                              )}
                              {t('ptsChange', {
                                value: Math.abs(topic.visibilityChange).toFixed(1),
                              })}
                            </span>
                          )}
                          {topic.visibilityChange === 0 && (
                            <Minus className="h-3 w-3 text-muted-foreground" />
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {topic.topCompetitor ? (
                        <Badge variant="outline" className="text-[10px]">
                          {topic.topCompetitor.name} · {topic.topCompetitor.sov}%
                        </Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-end text-xs text-muted-foreground">
                      {formatRelative(topic.lastRunAt, common)}
                    </TableCell>
                    {/* The menu's own padding stands in for the cell's, so the
                        table still fits at 1024px. */}
                    <TableCell className={cn('text-end', canManage ? 'pe-3' : 'pe-6')}>
                      <div className="flex items-center justify-end">
                        <Link
                          href={`/dashboard/prompts/topics/${topic.id}`}
                          className="inline-flex opacity-0 group-hover:opacity-100 transition-opacity"
                          aria-label={t('openDetails')}
                        >
                          <ArrowRight className="h-4 w-4 text-muted-foreground" />
                        </Link>
                        {canManage && (
                          <TopicRowMenu
                            name={topic.name}
                            onDelete={guard(() => askDelete(topic), {
                              action: tActions('deleteTopics'),
                            })}
                          />
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
