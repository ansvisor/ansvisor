'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { AlertCircle, History as HistoryIcon, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useBrandStore } from '@/stores/use-brand-store';
import { getActionHistory } from '@/lib/actions/action-history';
import { getActionScorecard } from '@/lib/actions/action-scorecard';
import { SCORECARD_BY, type ScorecardBy, type ScorecardRow } from '@/lib/action-center/scorecard';
import { readUrlChoice, readUrlParam, writeUrlParams } from '@/lib/url-state';
import { actionKindName, actionTexts } from '@/lib/action-center/display';
import { useChatPageContext } from '@/components/chat/panel/chat-panel-context';
import { rangeChipLabel, type ChatPageFilter } from '@/lib/chat/page-context';
import { viewRows, type ChatPageView } from '@/lib/chat/page-view';
import {
  HISTORY_PAGE_SIZE,
  HISTORY_SORTS,
  HISTORY_STATUSES,
  filterHistory,
  summarize,
  CLOSED_STATUSES,
  type ActionHistoryItem,
  type HistorySort,
} from '@/lib/action-center/history';
import {
  ACTION_CATEGORIES,
  type ActionCategory,
  type ActionStatus,
} from '@/lib/action-center/registry';
import { PRIORITY_LEVELS, type PriorityLevel } from '@/lib/action-center/priority';
import { SIGNAL_SOURCES, type SignalSource } from '@/lib/signals/registry';
import { ActionCenterHeader } from '@/components/action-center/action-center-header';
import { ActionCenterTabs } from '@/components/action-center/action-center-tabs';
import { HistoryTable } from '@/components/action-center/history-table';
import { HistoryDrawer } from '@/components/action-center/history-drawer';
import { ScorecardTable } from '@/components/action-center/scorecard-table';
import { HistoryViews } from '@/components/action-center/history-views';
import { cn } from '@/lib/utils';
import { actionCode } from '@/lib/action-center/action-ref';

const RANGE_DAYS = { '7d': 7, '30d': 30, '90d': 90, all: null } as const;
type RangePreset = keyof typeof RANGE_DAYS;
const RANGE_PRESETS = Object.keys(RANGE_DAYS) as RangePreset[];

/** The list of actions, or the scorecard of what each kind did (learning B3). */
const VIEWS = ['actions', 'scorecard'] as const;
type HistoryView = (typeof VIEWS)[number];

/**
 * The range each view starts on until one is picked. An action's final
 * reading comes 30 days after it closed (learning B1), so the scorecard
 * over 30 days would hold mostly readings so far.
 */
const DEFAULT_RANGE: Record<HistoryView, RangePreset> = { actions: '30d', scorecard: '90d' };

/**
 * History: what was done, and what it moved.
 *
 * Reads the same actions the Actions tab triages, but from the far end — an
 * action appears here once it has run its course. Every column except Result
 * comes from a recorded row; Result says what has been measured, which is
 * nothing yet, because no pass re-reads an action's metrics after it closes.
 * See lib/action-center/history.
 */
export default function ActionCenterHistoryPage() {
  const brand = useBrandStore((s) => s.getActiveBrand());
  const brandId = brand?.id ?? null;
  const t = useTranslations('actionCenter.historyPage');
  const tTexts = useTranslations('actionCenter.actionTexts');
  const tTypes = useTranslations('actionCenter.actionCategories');
  const tActions = useTranslations('actionCenter.actionsPage');
  const tSources = useTranslations('actionCenter.signalsPage.sources');
  const common = useTranslations('common');

  const [items, setItems] = useState<ActionHistoryItem[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  const [view, setView] = useState<HistoryView>('actions');
  // Null until one is picked: the view's own default.
  const [pickedRange, setRange] = useState<RangePreset | null>(null);
  const range = pickedRange ?? DEFAULT_RANGE[view];
  const [status, setStatus] = useState<ActionStatus | 'all'>('all');
  const [type, setType] = useState<ActionCategory | 'all'>('all');
  const [priority, setPriority] = useState<PriorityLevel | 'all'>('all');
  const [source, setSource] = useState<SignalSource | 'all'>('all');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<HistorySort>('newest');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<ActionHistoryItem | null>(null);
  const [scorecard, setScorecard] = useState<ScorecardRow[] | null>(null);
  // By kind of action, or by the play it was opened with (AC plan P-4): ?by=play.
  const [scorecardBy, setScorecardBy] = useState<ScorecardBy>('kind');
  const [scorecardFailed, setScorecardFailed] = useState(false);

  // Filters, sort and search live in the URL (#896) so a refresh keeps them
  // and a filtered view can be shared. Read after mount, before the first load.
  const [urlRead, setUrlRead] = useState(false);
  useEffect(() => {
    setView(readUrlChoice('view', VIEWS, 'actions'));
    const urlRange = readUrlParam('range');
    setRange(RANGE_PRESETS.find((preset) => preset === urlRange) ?? null);
    setStatus(readUrlChoice<ActionStatus | 'all'>('status', ['all', ...HISTORY_STATUSES], 'all'));
    setType(readUrlChoice<ActionCategory | 'all'>('type', ['all', ...ACTION_CATEGORIES], 'all'));
    setPriority(
      readUrlChoice<PriorityLevel | 'all'>('priority', ['all', ...PRIORITY_LEVELS], 'all'),
    );
    setSource(readUrlChoice<SignalSource | 'all'>('source', ['all', ...SIGNAL_SOURCES], 'all'));
    setSort(readUrlChoice('sort', HISTORY_SORTS, 'newest'));
    setScorecardBy(readUrlChoice('by', SCORECARD_BY, 'kind'));
    setSearch(readUrlParam('q'));
    setUrlRead(true);
  }, []);

  useEffect(() => {
    if (!urlRead) return;
    // Debounced, so typing in search doesn't rewrite the URL on every key.
    const timer = setTimeout(
      () =>
        writeUrlParams(
          { view, range, status, type, priority, source, sort, by: scorecardBy, q: search.trim() },
          {
            by: 'kind',
            view: 'actions',
            range: DEFAULT_RANGE[view],
            status: 'all',
            type: 'all',
            priority: 'all',
            source: 'all',
            sort: 'newest',
          },
        ),
      300,
    );
    return () => clearTimeout(timer);
  }, [urlRead, view, range, status, type, priority, source, sort, scorecardBy, search]);

  const load = useCallback(async () => {
    if (!brandId) {
      setItems([]);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setLoadFailed(false);
    try {
      const days = RANGE_DAYS[range];
      const from = days ? new Date(Date.now() - days * 86_400_000).toISOString() : undefined;
      setItems(await getActionHistory(brandId, { from }));
    } catch {
      setLoadFailed(true);
    } finally {
      setIsLoading(false);
    }
  }, [brandId, range]);

  useEffect(() => {
    if (urlRead) void load();
  }, [load, urlRead]);

  // The scorecard is read only when it's shown, over the same range.
  const loadScorecard = useCallback(async () => {
    if (!brandId) return;
    setScorecard(null);
    setScorecardFailed(false);
    try {
      const days = RANGE_DAYS[range];
      const from = days ? new Date(Date.now() - days * 86_400_000).toISOString() : undefined;
      setScorecard(await getActionScorecard(brandId, { from, by: scorecardBy }));
    } catch {
      setScorecardFailed(true);
    }
  }, [brandId, range, scorecardBy]);

  useEffect(() => {
    if (urlRead && view === 'scorecard') void loadScorecard();
  }, [loadScorecard, urlRead, view]);

  // Any narrowing puts the reader back on page 1; staying on page 4 of a list
  // that now has one page shows nothing and looks like a failure.
  useEffect(() => {
    setPage(1);
  }, [status, type, priority, source, search, sort, range]);

  const filtered = useMemo(
    () =>
      filterHistory(items ?? [], { status, type, priority, source, search }, sort, (item) => {
        // Titles are composed from i18n templates rather than stored, so the
        // search has to run against what the row actually renders.
        const texts = actionTexts(
          { kind: item.kind, payload: item.payload } as Parameters<typeof actionTexts>[0],
          tTexts,
        );
        return `${texts.title} ${texts.description} ${actionCode(item)}`;
      }),
    [items, status, type, priority, source, search, sort, tTexts],
  );

  // The scorecard hides the filters; its cards count what its table does,
  // the actions closed in the range (UX audit AC-61, decision D13).
  const onScorecard = view === 'scorecard';
  const summary = useMemo(
    () =>
      summarize(
        onScorecard
          ? (items ?? []).filter((item) => CLOSED_STATUSES.includes(item.status))
          : filtered,
      ),
    [onScorecard, items, filtered],
  );

  const pageCount = Math.max(1, Math.ceil(filtered.length / HISTORY_PAGE_SIZE));
  const visible = filtered.slice((page - 1) * HISTORY_PAGE_SIZE, page * HISTORY_PAGE_SIZE);

  // Chat's side panel sees the page (the owner's plan of 2026-11-16, step 9): its range, and on
  // the list its filters, sort and search and once read the actions on this page by code, with
  // how many match; on the Scorecard its rows by kind of action.
  const tChatRange = useTranslations('chatPanel.range');
  const onList = view === 'actions';
  const chatFilters: ChatPageFilter[] = onList
    ? [
        ...(status !== 'all'
          ? [{ key: 'status', label: t(`status.${status}`), value: status }]
          : []),
        // History's Type is the action's category, as get_action_history names it.
        ...(type !== 'all' ? [{ key: 'category', label: tTypes(type), value: type }] : []),
        ...(priority !== 'all'
          ? [{ key: 'priority', label: tActions(`priority.levels.${priority}`), value: priority }]
          : []),
        ...(source !== 'all' ? [{ key: 'source', label: tSources(source), value: source }] : []),
      ]
    : [];
  const chatView: ChatPageView = onList
    ? {
        tab: view,
        // The page's Sort once it isn't the default (newest first, as the read lists).
        ...(sort !== 'newest'
          ? { sort: { key: sort, dir: sort === 'oldest' ? 'asc' : 'desc' } }
          : {}),
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(items && !isLoading
          ? {
              rows: viewRows(visible, (item) => ({
                ref: actionCode(item),
                label: actionTexts(
                  { kind: item.kind, payload: item.payload } as Parameters<typeof actionTexts>[0],
                  tTexts,
                ).title,
              })),
              total: filtered.length,
            }
          : {}),
      }
    : {
        tab: view,
        // By kind of action, as get_action_scorecard reads it; by play it has no read.
        ...(scorecard && scorecardBy === 'kind'
          ? {
              rows: viewRows(scorecard, (row) => ({
                ref: row.kind,
                label: actionKindName(row.kind, tTexts),
              })),
              total: scorecard.length,
            }
          : {}),
      };
  useChatPageContext(
    brandId
      ? {
          pageName: t('title'),
          dateRange: {
            from: range,
            to: null,
            label: rangeChipLabel(range, {}, (key, values) => tChatRange(key, values)),
          },
          filters: chatFilters,
          view: chatView,
        }
      : null,
  );

  const hasActiveFilters =
    status !== 'all' || type !== 'all' || priority !== 'all' || source !== 'all' || search !== '';

  const clearFilters = () => {
    setStatus('all');
    setType('all');
    setPriority('all');
    setSource('all');
    setSearch('');
  };

  // One title for the Action Center (the redesign); this tab's line under it.
  const header = <ActionCenterHeader page={t('title')} subtitle={t('subtitle')} />;

  // The range at the tabs' right (the redesign's header), for both views and
  // while the list reads or is empty, so another range is always a click away.
  const rangeGroup = (
    <div
      role="group"
      aria-label={common('dateRange')}
      className="inline-flex overflow-hidden rounded-md border"
    >
      {RANGE_PRESETS.map((preset) => (
        <button
          key={preset}
          type="button"
          aria-pressed={range === preset}
          onClick={() => setRange(preset)}
          className={cn(
            'px-3 py-1.5 text-xs font-medium transition-colors',
            range === preset
              ? 'bg-primary text-primary-foreground'
              : 'bg-card text-foreground hover:bg-muted',
          )}
        >
          {t(`range.${preset}`)}
        </button>
      ))}
    </div>
  );

  if (!brandId) {
    return (
      <div className="space-y-6">
        {header}
        <ActionCenterTabs />
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-20 text-center">
          <h2 className="font-semibold">{t('noBrand.title')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('noBrand.description')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {header}
      <ActionCenterTabs actions={rangeGroup} />
      <HistoryViews current={view} onPick={setView} />

      {isLoading ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-24 w-full" />
            ))}
          </div>
          <div className="space-y-2">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        </div>
      ) : loadFailed ? (
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-20 text-center">
          <AlertCircle className="h-8 w-8 text-muted-foreground" />
          <h2 className="mt-4 font-semibold">{t('error.title')}</h2>
          <Button variant="outline" className="mt-4" onClick={() => void load()}>
            {t('error.retry')}
          </Button>
        </div>
      ) : !items?.length ? (
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-20 text-center">
          <HistoryIcon className="h-8 w-8 text-muted-foreground" />
          <h2 className="mt-4 font-semibold">{t('empty.title')}</h2>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">{t('empty.description')}</p>
        </div>
      ) : (
        <>
          <div
            className={cn(
              'grid gap-3 sm:grid-cols-2',
              onScorecard ? 'lg:grid-cols-4' : 'lg:grid-cols-3 xl:grid-cols-6',
            )}
          >
            <SummaryCard
              label={onScorecard ? t('cards.closed') : t('cards.total')}
              value={summary.totalActions}
              sub={onScorecard ? t('cards.closedSub') : t('cards.totalSub')}
            />
            <SummaryCard
              label={t('cards.completed')}
              value={summary.completed}
              sub={t('cards.ofTotal', { percent: summary.completedPercent })}
            />
            {/* Open actions are the list's; the scorecard counts closed ones. */}
            {!onScorecard && (
              <>
                <SummaryCard
                  label={t('cards.inProgress')}
                  value={summary.inProgress}
                  sub={t('cards.ofTotal', { percent: summary.inProgressPercent })}
                />
                <SummaryCard
                  label={t('cards.onHold')}
                  value={summary.onHold}
                  sub={t('cards.ofTotal', { percent: summary.onHoldPercent })}
                />
              </>
            )}
            <SummaryCard
              label={t('cards.noImprovement')}
              value={summary.noImprovement}
              sub={t('cards.ofTotal', { percent: summary.noImprovementPercent })}
            />
            <SummaryCard
              label={t('cards.dismissed')}
              value={summary.dismissed}
              sub={t('cards.ofTotal', { percent: summary.dismissedPercent })}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {view === 'scorecard' && (
              <div
                role="group"
                aria-label={t('scorecard.by.label')}
                className="inline-flex overflow-hidden rounded-md border"
              >
                {SCORECARD_BY.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={scorecardBy === option}
                    onClick={() => setScorecardBy(option)}
                    className={cn(
                      'px-3 py-1.5 text-xs font-medium transition-colors',
                      scorecardBy === option
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-card text-foreground hover:bg-muted',
                    )}
                  >
                    {t(`scorecard.by.${option}`)}
                  </button>
                ))}
              </div>
            )}
            {view === 'actions' && (
              <>
                <FilterSelect
                  label={t('filters.status')}
                  value={status}
                  onChange={(v) => setStatus(v as ActionStatus | 'all')}
                  options={HISTORY_STATUSES.map((v) => ({ value: v, label: t(`status.${v}`) }))}
                  allLabel={t('filters.all')}
                />
                <FilterSelect
                  label={t('filters.type')}
                  value={type}
                  onChange={(v) => setType(v as ActionCategory | 'all')}
                  options={ACTION_CATEGORIES.map((v) => ({ value: v, label: tTypes(v) }))}
                  allLabel={t('filters.all')}
                />
                <FilterSelect
                  label={t('filters.priority')}
                  value={priority}
                  onChange={(v) => setPriority(v as PriorityLevel | 'all')}
                  options={PRIORITY_LEVELS.map((v) => ({
                    value: v,
                    label: tActions(`priority.levels.${v}`),
                  }))}
                  allLabel={t('filters.all')}
                />
                <FilterSelect
                  label={t('filters.source')}
                  value={source}
                  onChange={(v) => setSource(v as SignalSource | 'all')}
                  options={SIGNAL_SOURCES.map((v) => ({ value: v, label: tSources(v) }))}
                  allLabel={t('filters.all')}
                />
                <FilterSelect
                  label={t('filters.sort')}
                  value={sort}
                  onChange={(v) => setSort((v === 'all' ? 'newest' : v) as HistorySort)}
                  options={HISTORY_SORTS.map((v) => ({ value: v, label: t(`sort.${v}`) }))}
                  allLabel={t('sort.newest')}
                />
                <div className="relative">
                  <Search className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={t('filters.search')}
                    className="h-8 w-56 ps-8 text-xs"
                  />
                </div>
                {hasActiveFilters && (
                  <Button variant="ghost" size="sm" className="text-xs" onClick={clearFilters}>
                    <X className="h-3.5 w-3.5" />
                    {t('filters.clear')}
                  </Button>
                )}
              </>
            )}
          </div>

          {view === 'scorecard' ? (
            scorecardFailed ? (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-16 text-center">
                <h2 className="font-semibold">{t('scorecard.error')}</h2>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-4 text-xs"
                  onClick={() => void loadScorecard()}
                >
                  {t('scorecard.retry')}
                </Button>
              </div>
            ) : scorecard ? (
              <ScorecardTable rows={scorecard} by={scorecardBy} />
            ) : (
              <div className="space-y-2">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-12 w-full" />
                ))}
              </div>
            )
          ) : visible.length > 0 ? (
            <>
              <HistoryTable
                items={visible}
                selectedId={selected?.id ?? null}
                onSelect={setSelected}
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  {t('pagination.showing', {
                    from: (page - 1) * HISTORY_PAGE_SIZE + 1,
                    to: Math.min(page * HISTORY_PAGE_SIZE, filtered.length),
                    total: filtered.length,
                  })}
                </span>
                {pageCount > 1 && (
                  <div className="flex items-center gap-1">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      disabled={page === 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      {t('pagination.previous')}
                    </Button>
                    <span className="px-2 tabular-nums">
                      {t('pagination.page', { page, pageCount })}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      disabled={page === pageCount}
                      onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
                    >
                      {t('pagination.next')}
                    </Button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-16 text-center">
              <h2 className="font-semibold">{t('noMatch.title')}</h2>
              <Button variant="outline" size="sm" className="mt-4 text-xs" onClick={clearFilters}>
                {t('noMatch.clear')}
              </Button>
            </div>
          )}
        </>
      )}

      <HistoryDrawer
        brandId={brandId}
        item={selected}
        onOpenChange={(open) => !open && setSelected(null)}
      />
    </div>
  );
}

function SummaryCard({ label, value, sub }: { label: string; value: number; sub: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>
      </CardContent>
    </Card>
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
      <SelectTrigger className="h-8 w-36 text-xs">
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
