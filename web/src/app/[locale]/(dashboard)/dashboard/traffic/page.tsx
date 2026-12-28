'use client';

import { useState, useEffect, useCallback, useMemo, useRef, type ReactNode } from 'react';
import { getPlatformFilterItems } from './_chart-labels';
import { getPlatformName, movedPlatformOf, platformTableRows } from '@/lib/traffic-platforms';
import dynamic from 'next/dynamic';
import { Skeleton } from '@/components/ui/skeleton';
const ReferralTrendChart = dynamic(() => import('./_charts').then((m) => m.ReferralTrendChart), {
  ssr: false,
  loading: () => <Skeleton className="h-64 w-full" />,
});

const PlatformBreakdownChart = dynamic(
  () => import('./_charts').then((m) => m.PlatformBreakdownChart),
  {
    ssr: false,
    loading: () => <Skeleton className="h-64 w-full" />,
  },
);
import { useLocale, useTranslations } from 'next-intl';
import { useBrandStore } from '@/stores/use-brand-store';
import { AskAboutThis } from '@/components/chat/panel/ask-about-this';
import { useChatPageContext } from '@/components/chat/panel/chat-panel-context';
import { trafficChatView } from './_chat-view';
import { rangeChipLabel } from '@/lib/chat/page-context';
import { formatWindowBound } from '../(brand-visibility)/insights/kpi-format';
import type { Brand } from '@/types';
import {
  type TrafficSources,
  type TrafficSummary,
  type TrafficTrendPoint,
  type TrafficLog,
  type TrafficDateWindow,
} from '@/lib/actions/traffic';
import {
  ALL_DATE_PRESETS,
  DateRangeFilter,
  type DateRangePreset,
} from '@/components/filters/date-range-filter';
import { PagesCard } from './_pages-card';
import { ConversionsSection } from './_conversions';
import { AiPipelineSection } from './_ai-pipeline';
import { RevenueLedgerSection } from './_revenue-ledger';
import { LedgerSetupMenu } from './_ledger-setup';
import { useLedgerSetupHidden } from './_use-ledger-setup-hidden';
import { ChangeRevenueCard } from './_change-revenue';
import { SurveyCard } from './_survey-card';
import { TrafficKpis } from './_kpis';
import { VisitListSourceNote } from './_visit-list-note';
import {
  EngagedCell,
  KeyEventsCell,
  PlatformCoverageRows,
  PlatformValueNote,
} from './_platform-value';
import { ExportMenu, TableExport, useTrafficExport } from './_export';
import { SourcesStrip } from './_sources-strip';
import { useFirstSnippetCheck } from './_use-first-snippet-check';
import { SnippetBanner, SnippetDialog } from './_snippet-code';
import { GoogleTrendView } from './_google-trend';
import { GoogleSection } from './_google-section';
import { BotsReportSection } from './_bots-report';
import { NeedsTag } from './_source-gate';
import { googleSourceStatus, snippetStateOf } from '@/lib/traffic-sources';
import { useUserRole } from '@/hooks/use-user-role';
import { useLatestRequest } from '@/hooks/use-latest-request';
import { CardImage, CardImageScope } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { writeUrlParams } from '@/lib/url-state';
import { DEFAULT_TRAFFIC_TAB, TRAFFIC_TABS, trafficTabOf, type TrafficTab } from './_tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Globe, TrendingUp, TrendingDown, LayoutList, Search, X, CalendarX2 } from 'lucide-react';
import { RowsLoading } from '@/components/ui/rows-loading';
import { cn } from '@/lib/utils';
import { formatRelative } from '@/lib/format-relative';
import { formatNumber } from '@/lib/format';
import { visitChange } from '@/lib/traffic-change';
import { browserStorage, readTrafficRange, writeTrafficRange } from '@/lib/traffic-range';
import { Button } from '@/components/ui/button';
import { CollapsedSearch } from '@/components/ui/collapsed-search';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  getTrafficLogs,
  getTrafficSources,
  getTrafficSummary,
  getTrafficTrend,
} from '@/lib/traffic-reads';
import { forgetTrafficReads } from '@/lib/traffic-read-cache';
import { RangeReadyProvider, rangeKeyOf, useRangeGate } from './_range-ready';
import { HeaderWithAiUsage } from '@/components/ai-usage/ai-usage-meter';

const PAGE_SIZE = 10;

// ─── Sub-components ───────────────────────────────────────────────────────────

/**
 * A visit count against the previous period: a %, "new", "—", or "Low sample"
 * when either period is too small for a % to mean anything (AT-003, F4).
 * `comparable` is false when the range has no previous period (all time).
 */
function DeltaBadge({
  current,
  previous,
  comparable = true,
}: {
  current: number;
  previous: number;
  comparable?: boolean;
}) {
  const t = useTranslations('traffic.change');
  const change = visitChange(current, previous, { comparable });
  if (change.kind === 'none') return <span className="text-xs text-muted-foreground">—</span>;
  if (change.kind === 'low') {
    return (
      <span
        title={t('lowSampleHint')}
        className="whitespace-nowrap rounded-md border border-dashed px-1.5 text-[11px] font-medium leading-4 text-muted-foreground"
      >
        {t('lowSample')}
      </span>
    );
  }
  if (change.kind === 'new') {
    return (
      <span className="flex items-center gap-0.5 text-xs font-medium text-green-600 dark:text-green-400">
        <TrendingUp className="h-3 w-3" />
        {t('new')}
      </span>
    );
  }
  const pos = change.pct > 0;
  return (
    <span
      className={cn(
        'flex items-center gap-0.5 whitespace-nowrap text-xs font-medium',
        pos ? 'text-green-600 dark:text-green-400' : 'text-red-500',
      )}
    >
      {pos ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
      {pos ? '+' : ''}
      {formatNumber(change.pct)}%
    </span>
  );
}

// ─── Filter Bar ───────────────────────────────────────────────────────────────

interface TrafficFilters {
  platform: string;
  search: string;
}

function TrafficFilterBar({
  searchInput,
  onSearchInputChange,
  filters,
  onChange,
  platforms,
  isLoading,
}: {
  searchInput: string;
  onSearchInputChange: (value: string) => void;
  filters: TrafficFilters;
  onChange: (patch: Partial<TrafficFilters>) => void;
  platforms: string[];
  isLoading: boolean;
}) {
  const t = useTranslations('traffic');
  const tCommon = useTranslations('common');
  const hasActiveFilters = filters.platform || filters.search;
  const platformItems = getPlatformFilterItems(platforms, t('allPlatforms'));

  return (
    <div className="flex flex-wrap items-center gap-3">
      {/* A small search button that opens the field (owner, 22 Dec 2026). */}
      <CollapsedSearch
        label={t('searchLabel')}
        closeLabel={tCommon('closeSearch')}
        placeholder={t('searchPlaceholder')}
        value={searchInput}
        onChange={onSearchInputChange}
      />

      <Select
        value={filters.platform || ''}
        onValueChange={(v) => onChange({ platform: v || '' })}
        items={platformItems}
      >
        <SelectTrigger className="w-40 h-9 text-sm">
          <SelectValue placeholder={t('allPlatforms')} />
        </SelectTrigger>
        <SelectContent>
          {platformItems.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {hasActiveFilters && (
        <Button
          variant="outline"
          size="sm"
          className="h-9 gap-2"
          onClick={() => {
            onSearchInputChange('');
            onChange({ platform: '', search: '' });
          }}
          disabled={isLoading}
        >
          <X className="h-3.5 w-3.5" />
          {t('clearFilters')}
        </Button>
      )}
    </div>
  );
}

// ─── Pagination ───────────────────────────────────────────────────────────────

function TablePager({
  page,
  totalPages,
  total,
  start,
  end,
  onPage,
  isLoading,
}: {
  page: number;
  totalPages: number;
  total: number;
  start: number;
  end: number;
  onPage: (p: number) => void;
  isLoading: boolean;
}) {
  const t = useTranslations('traffic.page');
  if (totalPages <= 1) return null;

  return (
    // Which rows these are, for the card's picture (lib/card-image.ts).
    <div
      data-slot="table-pager"
      data-start={start}
      data-total={total}
      className="flex items-center justify-between border-t px-4 py-3"
    >
      <span className="text-xs text-muted-foreground tabular-nums">
        {t('range', { start: start + 1, end, total })}
      </span>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          className="h-7 px-3 text-xs"
          disabled={page === 0 || isLoading}
          onClick={() => onPage(page - 1)}
        >
          {t('previous')}
        </Button>
        <span className="text-xs text-muted-foreground tabular-nums">
          {page + 1} / {totalPages}
        </span>
        <Button
          variant="outline"
          size="sm"
          className="h-7 px-3 text-xs"
          disabled={page >= totalPages - 1 || isLoading}
          onClick={() => onPage(page + 1)}
        >
          {t('next')}
        </Button>
      </div>
    </div>
  );
}

// ─── Empty State ──────────────────────────────────────────────────────────────

function EmptyLogsState({ hasFilters }: { hasFilters: boolean }) {
  const t = useTranslations('traffic');
  if (hasFilters) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <Search className="h-10 w-10 text-muted-foreground/40 mb-3" />
        <h3 className="text-sm font-medium">{t('noMatchingVisitsTitle')}</h3>
        <p className="text-xs text-muted-foreground mt-1 max-w-md">
          {t('noMatchingVisitsDescription')}
        </p>
      </div>
    );
  } else {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <LayoutList className="h-10 w-10 text-muted-foreground/40 mb-3" />
        <h3 className="text-sm font-medium">{t('noVisitsTitle')}</h3>
        <p className="text-xs text-muted-foreground mt-1 max-w-md">{t('noVisitsDescription')}</p>
      </div>
    );
  }
}

function NoTrafficForPeriod({
  rangeLabel,
  onReset,
  onShowWeek,
}: {
  rangeLabel: string;
  onReset: () => void;
  /** The 24-hour range offers the last 7 days first (AT-017). */
  onShowWeek?: () => void;
}) {
  const t = useTranslations('traffic');
  return (
    <Card>
      <CardContent className="py-16 text-center">
        <CalendarX2 className="h-10 w-10 mx-auto text-muted-foreground/50" />
        <h3 className="text-lg font-semibold mt-4">{t('noTrafficInPeriodTitle')}</h3>
        <p className="text-sm text-muted-foreground mt-1 max-w-md mx-auto">
          {t('noTrafficInPeriodDescription', { range: rangeLabel })}
        </p>
        <div className="mt-4 flex justify-center gap-2">
          {onShowWeek && (
            <Button variant="outline" size="sm" onClick={onShowWeek}>
              {t('visits.showLast7Days')}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={onReset}>
            {t('showAllData')}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

// ─── Date range ─────────────

// The preset vocabulary is shared with the control that renders it (#713).
type DatePreset = DateRangePreset;

const DATE_PRESETS = ALL_DATE_PRESETS;

function getDateRange(preset: DatePreset, custom: { from: string; to: string }): TrafficDateWindow {
  if (preset === 'all') return {};
  if (preset === 'custom') {
    return {
      dateFrom: custom.from || undefined,
      dateTo: custom.to ? `${custom.to}T23:59:59.999Z` : undefined,
    };
  }
  if (preset === '24h') {
    const from = new Date();
    from.setHours(from.getHours() - 24);
    return { dateFrom: from.toISOString() };
  }
  const days = preset === '7d' ? 7 : preset === '30d' ? 30 : 90;
  const from = new Date();
  from.setDate(from.getDate() - days);
  return { dateFrom: from.toISOString() };
}

/** The page's `traffic` translator. */
type Translator = (key: string, values?: Record<string, string | number>) => string;

function getRangeSubLabel(
  preset: DatePreset,
  custom: { from: string; to: string },
  t: Translator,
): string {
  switch (preset) {
    case '24h':
      return t('range.24h');
    case '7d':
      return t('range.7d');
    case '30d':
      return t('range.30d');
    case '90d':
      return t('range.90d');
    case 'all':
      return t('kpis.allTime');
    case 'custom':
      if (custom.from && custom.to) return t('range.custom', { from: custom.from, to: custom.to });
      if (custom.from) return t('range.customFrom', { from: custom.from });
      if (custom.to) return t('range.customTo', { to: custom.to });
      return t('range.selected');
  }
}

function getTrendTitle(
  preset: DatePreset,
  custom: { from: string; to: string },
  t: Translator,
): string {
  switch (preset) {
    case '24h':
      return t('trend.titles.24h');
    case '7d':
      return t('trend.titles.7d');
    case '30d':
      return t('trend.titles.30d');
    case '90d':
      return t('trend.titles.90d');
    case 'all':
      return t('trend.titles.all');
    case 'custom':
      if (custom.from && custom.to) {
        return t('trend.titles.custom', { from: custom.from, to: custom.to });
      }
      return t('trend.titles.plain');
  }
}

// ─── Tabs ─────────────────────────────────────────────────────────────────────

/** One tab's sections, under the tabs; only the open tab's are drawn, and read. */
function TrafficTabPanel({ id, children }: { id: TrafficTab; children: ReactNode }) {
  const t = useTranslations('traffic.tabs');
  return (
    <div role="tabpanel" aria-label={t(id)} data-tab-panel={id} className="space-y-6">
      {children}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function TrafficPage() {
  const t = useTranslations('traffic');
  const brand = useBrandStore((s) => s.getActiveBrand());
  if (!brand) {
    return (
      <div className="flex flex-col justify-center items-center py-20 text-center">
        <h2 className="font-semibold text-lg">{t('noBrandTitle')}</h2>
        <p className="mt-1 text-muted-foreground text-sm">{t('noBrandDescription')}</p>
      </div>
    );
  }
  return <TrafficPageContent key={brand.id} brand={brand} />;
}

function TrafficPageContent({ brand }: { brand: Brand }) {
  const t = useTranslations('traffic');
  // The tag follows AI visitors to conversions once the brand turned them on (CE-017).
  const conversions = brand.conversionsEnabled ? (brand.conversionsConsent ?? 'wait') : null;
  const tCommon = useTranslations('common');
  const tVisits = useTranslations('traffic.visits');
  const tTrend = useTranslations('traffic.trend');
  const trendChartRef = useRef<HTMLDivElement>(null);
  const platformChartRef = useRef<HTMLDivElement>(null);
  const tChat = useTranslations('chatPanel.suggest');
  const tChatRange = useTranslations('chatPanel.range');
  const locale = useLocale();
  // The page opens on the member's last range, or the last 30 days (AT-017,
  // spec §3.01). This only renders in the browser, once the brand has loaded,
  // so the stored choice is read before the first load rather than after it.
  const [initialRange] = useState(() => readTrafficRange(browserStorage()));
  const [datePreset, setDatePreset] = useState<DatePreset>(initialRange.preset);
  const [customFrom, setCustomFrom] = useState(initialRange.from);
  const [customTo, setCustomTo] = useState(initialRange.to);
  useEffect(() => {
    writeTrafficRange(browserStorage(), { preset: datePreset, from: customFrom, to: customTo });
  }, [datePreset, customFrom, customTo]);
  const dateWindow = useMemo(
    () => getDateRange(datePreset, { from: customFrom, to: customTo }),
    [datePreset, customFrom, customTo],
  );
  const rangeSubLabel = getRangeSubLabel(datePreset, { from: customFrom, to: customTo }, t);
  const trendTitle = getTrendTitle(datePreset, { from: customFrom, to: customTo }, t);
  const [summary, setSummary] = useState<TrafficSummary | null>(null);
  const [trend, setTrend] = useState<TrafficTrendPoint[]>([]);
  const [trendView, setTrendView] = useState<'platforms' | 'google'>('platforms');
  // Bumped when Google queries are tracked, so the summary line counts again (AT-009).
  const [queriesRevision, setQueriesRevision] = useState(0);
  // Bumped when an AI-bot connection is made or revoked, so the sources
  // strip's card and the bot report read it again (AT-010, AT-011).
  const [botsRevision, setBotsRevision] = useState(0);
  const [logs, setLogs] = useState<TrafficLog[]>([]);
  const [logsTotal, setLogsTotal] = useState(0);
  const [logsPageviews, setLogsPageviews] = useState(0);
  const [isLoadingSummary, setIsLoadingSummary] = useState(true);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);
  // The range the summary and the visit list on screen answer, read or failed.
  const rangeKey = rangeKeyOf(dateWindow);
  const [summaryRange, setSummaryRange] = useState<string | null>(null);
  const [logsRange, setLogsRange] = useState<string | null>(null);
  // What feeds the page (AT-001); null while it loads.
  const [sources, setSources] = useState<TrafficSources | null>(null);
  // A failed read hides the strip and leaves the snippet code open, as before it.
  const [sourcesFailed, setSourcesFailed] = useState(false);
  const [codeOpen, setCodeOpen] = useState(false);
  const { canManage } = useUserRole();
  // The tab shown, kept in the address (?tab=pages): a link or a reload opens
  // it again, and a link to a section's anchor opens its tab. Read once, as
  // the range is: this renders only in the browser.
  const [tab, setTab] = useState<TrafficTab>(() =>
    typeof window === 'undefined'
      ? DEFAULT_TRAFFIC_TAB
      : trafficTabOf(window.location.search, window.location.hash),
  );
  const showTab = useCallback((next: TrafficTab) => {
    setTab(next);
    writeUrlParams({ tab: next }, { tab: DEFAULT_TRAFFIC_TAB });
  }, []);

  const loadSources = useCallback(async () => {
    try {
      setSources(await getTrafficSources(brand.id));
      setSourcesFailed(false);
    } catch (err) {
      console.error('Failed to load traffic sources:', err);
      setSourcesFailed(true);
    }
  }, [brand.id]);

  useEffect(() => {
    void loadSources();
  }, [loadSources]);

  // What the tabs read is kept while the page is open (traffic-read-cache.ts):
  // a connection or the AI bots changing forgets it, and so does leaving.
  useEffect(() => () => forgetTrafficReads(), []);
  const refreshSources = useCallback(() => {
    forgetTrafficReads();
    void loadSources();
  }, [loadSources]);
  const botsChanged = useCallback(() => {
    forgetTrafficReads();
    setBotsRevision((n) => n + 1);
  }, []);

  const [filters, setFilters] = useState<TrafficFilters>({ platform: '', search: '' });
  const [searchInput, setSearchInput] = useState(filters.search);
  const [page, setPage] = useState(0);
  // The Revenue ledger's ways to track revenue, hidden or not for the person on the brand.
  const ledgerSetup = useLedgerSetupHidden(brand.id);
  // The page as files (AT-015): the same range, and the visit list's filters.
  const exporter = useTrafficExport({
    brandId: brand.id,
    dateWindow,
    rangeLabel: rangeSubLabel,
    platform: filters.platform,
    search: filters.search,
  });

  useEffect(() => {
    const id = window.setTimeout(() => {
      setFilters((prevFilters) => {
        if (prevFilters.search === searchInput) {
          return prevFilters;
        }
        setPage(0);
        return {
          ...prevFilters,
          search: searchInput,
        };
      });
    }, 300);

    return () => window.clearTimeout(id);
  }, [searchInput]);

  // The reads run side by side (/api/traffic/read), so they can answer out of
  // order: 90d then 24h, or "pri" then "pricing". Only the latest request of
  // each loader sets state.
  const startSummary = useLatestRequest();
  const startLogs = useLatestRequest();

  const loadSummary = useCallback(async () => {
    const latest = startSummary();
    const range = rangeKeyOf(dateWindow);
    setIsLoadingSummary(true);
    try {
      const [s, t] = await Promise.all([
        getTrafficSummary(brand.id, dateWindow),
        getTrafficTrend(brand.id, dateWindow),
      ]);
      if (!latest()) return;
      setSummary(s);
      setTrend(t);
    } catch (err) {
      if (latest()) console.error('Failed to load traffic summary:', err);
    } finally {
      if (latest()) {
        setIsLoadingSummary(false);
        setSummaryRange(range);
      }
    }
  }, [brand.id, dateWindow, startSummary]);

  const loadLogs = useCallback(async () => {
    const latest = startLogs();
    const range = rangeKeyOf(dateWindow);
    setIsLoadingLogs(true);
    try {
      const result = await getTrafficLogs(brand.id, {
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
        platform: filters.platform || undefined,
        search: filters.search || undefined,
        dateFrom: dateWindow.dateFrom,
        dateTo: dateWindow.dateTo,
      });
      if (!latest()) return;
      setLogs(result.logs);
      setLogsTotal(result.total);
      setLogsPageviews(result.pageviews);
    } catch (err) {
      if (latest()) console.error('Failed to load traffic logs:', err);
    } finally {
      if (latest()) {
        setIsLoadingLogs(false);
        setLogsRange(range);
      }
    }
  }, [brand.id, page, filters.platform, filters.search, dateWindow, startLogs]);

  const handleFiltersChange = useCallback((patch: Partial<TrafficFilters>) => {
    setPage(0);
    setFilters((f) => ({ ...f, ...patch }));
  }, []);

  const handleDatePresetChange = useCallback((preset: DatePreset) => {
    setPage(0);
    setDatePreset(preset);
  }, []);

  const handleCustomFromChange = useCallback((value: string) => {
    setPage(0);
    setCustomFrom(value);
  }, []);

  const handleCustomToChange = useCallback((value: string) => {
    setPage(0);
    setCustomTo(value);
  }, []);

  // Apart, so a visit-list page or filter reads only the list.
  useEffect(() => {
    const id = window.setTimeout(() => void loadSummary(), 0);
    return () => window.clearTimeout(id);
  }, [loadSummary]);
  useEffect(() => {
    const id = window.setTimeout(() => void loadLogs(), 0);
    return () => window.clearTimeout(id);
  }, [loadLogs]);

  const primaryDomain = brand.domains.find((d) => d.isPrimary)?.domain ?? brand.domains[0]?.domain;
  // A brand never checked for the snippet is checked once as the page opens.
  const snippetChecking = useFirstSnippetCheck({
    brandId: brand.id,
    sources,
    domain: primaryDomain,
    onChecked: () => void loadSources(),
  });

  // A new range shows only the page's outline until the page and every section have
  // its data, rather than one range's numbers beside another's.
  const rangeGate = useRangeGate(
    rangeKey,
    summaryRange === rangeKey && logsRange === rangeKey && (sources !== null || sourcesFailed),
  );
  const rangeSkeleton = (
    <div className="space-y-6" role="status" aria-label={t('loadingRange')}>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4" aria-hidden>
        {[0, 1, 2, 3].map((i) => (
          <Card key={i}>
            <CardContent className="space-y-2">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-8 w-16" />
              <Skeleton className="h-3 w-3/4" />
            </CardContent>
          </Card>
        ))}
      </div>
      <Card aria-hidden>
        <CardContent className="space-y-4">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-64 w-full" />
        </CardContent>
      </Card>
    </div>
  );

  // No early skeleton for the first read: the gate shows it, and the open
  // tab's sections stay mounted behind it, so they read alongside the summary.
  const totalVisits = summary?.totalVisits ?? 0;
  // From the summary, not the selected range: while a new range loads, the
  // numbers on screen are still the previous range's.
  const comparable = summary?.hasPreviousPeriod ?? false;
  // Analytics isn't ready for this brand: the platform table's engagement
  // columns show "—", as the KPI cards do, and say what they need (AT-005,
  // §3.8b's partial note) — even with rows left from an earlier connection.
  const gaMissing =
    !sourcesFailed && sources !== null && googleSourceStatus(sources.ga) !== 'connected';
  // The trend's Google line reads Search Console once it has data, or when
  // the states couldn't be read, as the Google clicks card does; null while
  // they load (AT-008).
  const gscConnected = sources
    ? googleSourceStatus(sources.gsc) === 'connected'
    : sourcesFailed || null;

  // Where the tracking snippet stands (00433); null while the sources load or couldn't be read.
  const snippet = sources ? snippetStateOf(sources) : null;

  const isEmpty = totalVisits === 0 && logs.length === 0;
  const hasAnyData = summary?.hasAnyData ?? false;
  const trulyEmpty = isEmpty && !hasAnyData;

  // Where AI visitors convert (AT-014, spec §3.4b): Google Analytics' own
  // sessions, so it shows even when the snippet saw no visit in the range; a
  // thin range reads the last 30 days.
  const conversionsSection = (
    <ConversionsSection
      brandId={brand.id}
      dateWindow={dateWindow}
      rangeLabel={rangeSubLabel}
      source={sourcesFailed ? null : (sources?.ga ?? null)}
      domain={primaryDomain}
      canConnect={canManage}
      onConnected={refreshSources}
      pagesActions={<TableExport exporter={exporter} section="convertingPages" />}
      answersActions={<TableExport exporter={exporter} section="buyerAnswers" />}
    />
  );

  // The Revenue ledger (00612): what AI visitors brought, at the top of its
  // tab, above the two cards the tab held before, which stay as they were.
  const ledgerSection = (
    <RevenueLedgerSection
      brandId={brand.id}
      dateWindow={dateWindow}
      rangeLabel={rangeSubLabel}
      summary={summary}
      ga={sourcesFailed ? null : (sources?.ga ?? null)}
      canConnect={canManage}
      onConnected={refreshSources}
      conversionsEnabled={conversions !== null}
      setupHidden={ledgerSetup.hidden}
      onHideSetup={ledgerSetup.hide}
      exportActions={<TableExport exporter={exporter} section="ledger" />}
    />
  );

  // HubSpot's AI-sourced contacts, deals and revenue (#2140), after the conversions.
  const pipelineSection = (
    <AiPipelineSection brandId={brand.id} dateWindow={dateWindow} rangeLabel={rangeSubLabel} />
  );

  // Pages: which answers send visitors (AT-006), in the page's range. It
  // replaces "Pages AI engines aren't sending traffic to" (#719, AT-002),
  // whose list is now its No AI traffic tab, and reads the snippet,
  // Analytics, citations and the sitemap; without Analytics it says what's
  // partial rather than hiding.
  const pagesCard = (
    <PagesCard
      brandId={brand.id}
      dateWindow={dateWindow}
      rangeLabel={rangeSubLabel}
      domain={primaryDomain}
      analyticsMissing={gaMissing}
      actions={<TableExport exporter={exporter} section="pageStatus" />}
      brokenActions={<TableExport exporter={exporter} section="brokenLinks" />}
    />
  );

  // Google Search Console (AT-008, AT-009, spec §3.6): pages whose
  // impressions rose while their CTR fell, and the queries no tracked prompt
  // covers. Search Console's own data, so it shows even when the snippet saw
  // no visit in the range.
  const googleSection = (
    <GoogleSection
      brandId={brand.id}
      dateWindow={dateWindow}
      rangeLabel={rangeSubLabel}
      source={sourcesFailed ? null : (sources?.gsc ?? null)}
      domain={primaryDomain}
      canConnect={canManage}
      onConnected={refreshSources}
      canTrack={canManage}
      onQueriesTracked={() => {
        forgetTrafficReads();
        setQueriesRevision((n) => n + 1);
      }}
      pagesActions={<TableExport exporter={exporter} section="googlePages" />}
      queriesActions={<TableExport exporter={exporter} section="googleQueries" />}
    />
  );

  // AI bots reading the site (AT-011, spec §3.7): from the brand's own
  // Cloudflare or Vercel, so it shows even when the snippet saw no visit.
  const botsSection = (
    <BotsReportSection
      brandId={brand.id}
      dateWindow={dateWindow}
      // The bot counters are by UTC day, so 24 hours read yesterday and today.
      rangeLabel={datePreset === '24h' ? t('botReport.yesterdayAndToday') : rangeSubLabel}
      canConnect={canManage}
      revision={botsRevision}
      onChanged={botsChanged}
      typesActions={<TableExport exporter={exporter} section="bots" />}
      pagesActions={<TableExport exporter={exporter} section="botPages" />}
    />
  );

  // Chat's side panel sees the page (W1-08): its range and platform, the
  // platform whose visits moved most, and the two tables to ask about.
  const movedPlatform = movedPlatformOf(summary);
  useChatPageContext({
    dateRange: {
      from: datePreset === 'custom' ? customFrom : datePreset,
      to: datePreset === 'custom' ? customTo : null,
      label: rangeChipLabel(datePreset, { from: customFrom, to: customTo }, (key, values) =>
        tChatRange(key, values),
      ),
    },
    filters: [
      {
        key: 'platform',
        label: filters.platform ? getPlatformName(filters.platform) : tCommon('allPlatforms'),
        value: filters.platform,
      },
    ],
    suggestions: [
      ...(movedPlatform
        ? [
            tChat(movedPlatform.change < 0 ? 'trafficDrop' : 'trafficRise', {
              platform: movedPlatform.name,
            }),
          ]
        : []),
      tChat('trafficPages'),
      tChat('actions'),
    ],
    referenceables: [
      { type: 'table', id: 'traffic-platforms', label: t('chat.platformsTable') },
      { type: 'table', id: 'traffic-pages', label: t('chat.pagesTable') },
    ],
    // And what else it shows (the owner's plan, item 8): the visit list's search, and once
    // read, its visits on screen with how many match.
    view: trafficChatView(filters.search, isLoadingLogs ? null : { logs, total: logsTotal }),
  });

  // A range with no visits: said once on Overview, and on Visits in the list's place.
  const emptyState = trulyEmpty ? (
    <Card>
      <CardContent className="py-16 text-center">
        <Globe className="h-10 w-10 mx-auto text-muted-foreground/50" />
        <h3 className="text-lg font-semibold mt-4">{t('noDataTitle')}</h3>
        <p className="text-sm text-muted-foreground mt-1 max-w-md mx-auto">
          {snippet === 'not_detected' ? t('noDataDescriptionNoSnippet') : t('noVisitsDescription')}
        </p>
      </CardContent>
    </Card>
  ) : isEmpty ? (
    <NoTrafficForPeriod
      rangeLabel={rangeSubLabel}
      onReset={() => handleDatePresetChange('all')}
      onShowWeek={datePreset === '24h' ? () => handleDatePresetChange('7d') : undefined}
    />
  ) : null;

  const imageRange = rangeChipLabel(
    datePreset,
    {
      from: customFrom && formatWindowBound(customFrom, locale),
      to: customTo && formatWindowBound(customTo, locale),
    },
    (key, values) => tChatRange(key, values),
  );

  return (
    <CardImageScope range={imageRange} stale={isLoadingSummary}>
      <div className="space-y-6">
        {/* Header: the title and the site, the meter and Ask Chat at its end. */}
        <HeaderWithAiUsage>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
            <p className="text-muted-foreground text-sm">
              {primaryDomain ? `${primaryDomain} · ` : ''}
              {t('page.subtitle')}
            </p>
          </div>
        </HeaderWithAiUsage>

        {/* The tabs, and at their row's right the range (it applies to every
          tab) and Export, an icon named on hover (the redesign's header). */}
        <Tabs value={tab} onValueChange={(v) => showTab(v as TrafficTab)}>
          <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
            <TabsList
              variant="area"
              aria-label={t('tabs.label')}
              className="max-w-full justify-start overflow-x-auto"
            >
              {TRAFFIC_TABS.map((id) => (
                <TabsTrigger key={id} value={id} data-tab={id}>
                  {t(`tabs.${id}`)}
                </TabsTrigger>
              ))}
            </TabsList>
            {/* items-end: a custom range's From and To have their labels above. */}
            <div data-slot="traffic-actions" className="flex flex-wrap items-end gap-2">
              <DateRangeFilter
                value={datePreset}
                presets={DATE_PRESETS}
                onChange={handleDatePresetChange}
                from={customFrom}
                to={customTo}
                onFromChange={handleCustomFromChange}
                onToChange={handleCustomToChange}
                labelHidden
              />
              <ExportMenu exporter={exporter} />
              {/* The Revenue ledger's … menu: shows its ways to track revenue again. */}
              {tab === 'conversions' && (
                <LedgerSetupMenu
                  hidden={ledgerSetup.hidden}
                  onShow={ledgerSetup.show}
                  onHide={ledgerSetup.hide}
                />
              )}
            </div>
          </div>
        </Tabs>

        {!rangeGate.settled && rangeSkeleton}
        <RangeReadyProvider value={rangeGate.value}>
          {/* Kept mounted while hidden, so the open tab's sections read the new
            range side by side; laid out at full width, so charts measure
            right. Only the open tab's sections are drawn, and read. */}
          <div
            className={cn('space-y-6', !rangeGate.settled && 'invisible h-0 overflow-hidden')}
            aria-hidden={!rangeGate.settled || undefined}
          >
            {/* The Data sources strip's Install / Code opens it. */}
            <SnippetDialog
              trackingCode={brand.trackingCode}
              conversions={conversions}
              survey={brand.surveyEnabled}
              domain={primaryDomain}
              open={codeOpen}
              onOpenChange={setCodeOpen}
            />

            {tab === 'overview' && (
              <TrafficTabPanel id="overview">
                {!sourcesFailed && (
                  <SourcesStrip
                    brandId={brand.id}
                    sources={sources}
                    domain={primaryDomain}
                    snippetChecking={snippetChecking}
                    hasTrackingCode={Boolean(brand.trackingCode)}
                    canConnect={canManage}
                    onShowCode={() => setCodeOpen(true)}
                    onConnected={refreshSources}
                    botsRevision={botsRevision}
                    onBotsChanged={botsChanged}
                  />
                )}
                {/* The code stays open only while the snippet isn't seen on the site (F3, 00433). */}
                {(sourcesFailed || snippet === 'not_detected') && (
                  <SnippetBanner
                    trackingCode={brand.trackingCode}
                    conversions={conversions}
                    survey={brand.surveyEnabled}
                    check={
                      sources
                        ? {
                            brandId: brand.id,
                            domain: primaryDomain,
                            checkedAt: sources.snippetCheckedAt,
                            busy: snippetChecking,
                            onFound: () => void loadSources(),
                          }
                        : undefined
                    }
                  />
                )}

                {emptyState}
                {!isEmpty && (
                  <>
                    {/* KPI cards: two rows of four (AT-017, spec §3.2). */}
                    <TrafficKpis
                      brandId={brand.id}
                      rangeLabel={rangeSubLabel}
                      dateWindow={dateWindow}
                      preset={datePreset}
                      summary={summary}
                      summaryLoading={isLoadingSummary}
                      sources={sources}
                      sourcesFailed={sourcesFailed}
                      canConnect={canManage}
                      onConnected={refreshSources}
                      onRangeChange={handleDatePresetChange}
                      queriesRevision={queriesRevision}
                      conversionsOn={Boolean(brand.conversionsEnabled)}
                      valueActions={<TableExport exporter={exporter} section="aiValue" />}
                    />

                    {/* Charts row */}
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                      <Card className="lg:col-span-2">
                        <CardHeader className="pb-2">
                          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                            <div className="flex items-center gap-2">
                              <CardTitle className="font-medium text-sm">{trendTitle}</CardTitle>
                              {trendView === 'google' && (
                                <NeedsTag
                                  provider="google-search-console"
                                  connected={
                                    sources !== null &&
                                    googleSourceStatus(sources.gsc) === 'connected'
                                  }
                                />
                              )}
                            </div>
                            {/* By platform, or AI visits against Google clicks (AT-008, spec §3.3). */}
                            <div className="flex items-center gap-2">
                              <Tabs
                                value={trendView}
                                onValueChange={(v) => setTrendView(v as 'platforms' | 'google')}
                              >
                                <TabsList variant="line" aria-label={trendTitle}>
                                  <TabsTrigger value="platforms">
                                    {tTrend('tabs.platforms')}
                                  </TabsTrigger>
                                  <TabsTrigger value="google">{tTrend('tabs.google')}</TabsTrigger>
                                </TabsList>
                              </Tabs>
                              {(trendView === 'platforms' || gscConnected) && (
                                <CardImage
                                  card={
                                    trendView === 'google' ? 'ai-vs-google' : 'ai-traffic-trend'
                                  }
                                  chartRef={trendChartRef}
                                />
                              )}
                            </div>
                          </div>
                        </CardHeader>
                        <CardContent ref={trendChartRef} data-guide="traffic-trend">
                          {trendView === 'google' ? (
                            <GoogleTrendView
                              brandId={brand.id}
                              trend={trend}
                              rangeStart={dateWindow.dateFrom}
                              gscConnected={gscConnected}
                              onShowWeek={() => handleDatePresetChange('7d')}
                            />
                          ) : (
                            <ReferralTrendChart
                              data={trend}
                              analyticsDays={summary?.analyticsDays}
                            />
                          )}
                        </CardContent>
                      </Card>

                      <Card>
                        <CardHeader className="pb-2">
                          <div className="flex items-center justify-between gap-2">
                            <CardTitle className="text-sm font-medium">
                              {t('page.platformBreakdown')}
                            </CardTitle>
                            {(summary?.platformBreakdown.length ?? 0) > 0 && (
                              <CardImage card="ai-traffic-platforms" chartRef={platformChartRef} />
                            )}
                          </div>
                        </CardHeader>
                        <CardContent ref={platformChartRef}>
                          <PlatformBreakdownChart data={summary?.platformBreakdown ?? []} />
                        </CardContent>
                      </Card>
                    </div>

                    {/* Platform table: numeric cells never wrap (spec §3.2). */}
                    <Card>
                      <CardHeader className="pb-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1">
                            <CardTitle className="text-sm font-medium">
                              {t('page.referralsByPlatform')}
                            </CardTitle>
                            <AskAboutThis
                              reference={{
                                type: 'table',
                                id: 'traffic-platforms',
                                label: t('chat.platformsTable'),
                              }}
                            />
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <TableExport exporter={exporter} section="platforms" />
                            {(summary?.platformBreakdown.length ?? 0) > 0 && (
                              <CardImage card="ai-referrals" />
                            )}
                          </div>
                        </div>
                      </CardHeader>
                      <CardContent className="p-0">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead className="ps-6">{t('page.columns.platform')}</TableHead>
                              <TableHead className="text-end">{t('page.columns.visits')}</TableHead>
                              <TableHead className="text-end">{t('page.columns.change')}</TableHead>
                              {/* From Google Analytics (AT-005). */}
                              <TableHead className="text-end">{t('platforms.engaged')}</TableHead>
                              <TableHead className="text-end pe-6">
                                {t('platforms.keyEvents')}
                              </TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {platformTableRows(summary?.platformBreakdown ?? []).map((row) => (
                              <TableRow
                                key={`${row.platform}|${row.surface ?? ''}`}
                                className="hover:bg-muted/50"
                              >
                                <TableCell className="ps-6">
                                  {row.surface ? (
                                    // Part of its platform's row above (#1283).
                                    <span
                                      className="text-sm text-muted-foreground"
                                      title={t(`platforms.surfaceTips.${row.surface}`, {
                                        platform: getPlatformName(row.platform),
                                      })}
                                    >
                                      {t(`platforms.surfaceNames.${row.surface}`, {
                                        platform: getPlatformName(row.platform),
                                      })}
                                    </span>
                                  ) : (
                                    <span className="font-medium text-sm">
                                      {getPlatformName(row.platform)}
                                    </span>
                                  )}
                                </TableCell>
                                <TableCell
                                  className={cn(
                                    'text-end tabular-nums',
                                    row.surface ? 'text-muted-foreground' : 'font-semibold',
                                  )}
                                >
                                  {formatNumber(row.visits)}
                                </TableCell>
                                <TableCell className="text-end">
                                  <div className="flex justify-end">
                                    <DeltaBadge
                                      current={row.visits}
                                      previous={row.visitsPrev}
                                      comparable={comparable}
                                    />
                                  </div>
                                </TableCell>
                                <TableCell className="text-end">
                                  <EngagedCell analytics={gaMissing ? null : row.analytics} />
                                </TableCell>
                                <TableCell className="text-end pe-6">
                                  <KeyEventsCell analytics={gaMissing ? null : row.analytics} />
                                </TableCell>
                              </TableRow>
                            ))}
                            {summary && (
                              <PlatformCoverageRows
                                breakdown={summary.platformBreakdown}
                                total={summary.totalVisits}
                                snippet={snippet !== null && snippet !== 'not_detected'}
                              >
                                <DeltaBadge
                                  current={summary.totalVisits}
                                  previous={summary.totalVisitsPrev}
                                  comparable={comparable}
                                />
                              </PlatformCoverageRows>
                            )}
                          </TableBody>
                        </Table>
                        {gaMissing && <PlatformValueNote />}
                      </CardContent>
                    </Card>
                  </>
                )}
              </TrafficTabPanel>
            )}

            {tab === 'pages' && (
              <TrafficTabPanel id="pages">
                {/* Top landing pages, from the summary: only for a range with visits. */}
                {!isEmpty && (
                  <Card>
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1">
                          <CardTitle className="text-sm font-medium">
                            {t('page.topLandingPages')}
                          </CardTitle>
                          <AskAboutThis
                            reference={{
                              type: 'table',
                              id: 'traffic-pages',
                              label: t('chat.pagesTable'),
                            }}
                          />
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <TableExport exporter={exporter} section="pages" />
                          {(summary?.topPages.length ?? 0) > 0 && (
                            <CardImage card="ai-landing-pages" />
                          )}
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="p-0">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="ps-6">{t('page.columns.page')}</TableHead>
                            <TableHead className="text-end">{t('page.columns.visits')}</TableHead>
                            <TableHead className="text-end">{t('page.columns.change')}</TableHead>
                            {/* How often tracked AI answers cite the page (AT-006). */}
                            <TableHead className="text-end pe-6">
                              {t('pageList.columns.citedInAnswers')}
                            </TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {(summary?.topPages ?? []).map((row) => (
                            <TableRow key={row.url} className="hover:bg-muted/50">
                              <TableCell className="ps-6 max-w-[200px]">
                                <span className="font-mono text-xs text-muted-foreground line-clamp-1">
                                  {row.url}
                                </span>
                              </TableCell>
                              <TableCell className="text-end font-semibold tabular-nums text-sm">
                                {formatNumber(row.visits)}
                              </TableCell>
                              <TableCell className="text-end">
                                <div className="flex justify-end">
                                  <DeltaBadge
                                    current={row.visits}
                                    previous={row.visitsPrev}
                                    comparable={comparable}
                                  />
                                </div>
                              </TableCell>
                              <TableCell className="text-end pe-6 tabular-nums text-sm">
                                {formatNumber(row.citations)}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </CardContent>
                  </Card>
                )}
                {/* Shown whether the range has visits or not: it reads Analytics,
                  citations and the sitemap too. */}
                {pagesCard}
              </TrafficTabPanel>
            )}

            {tab === 'conversions' && (
              <TrafficTabPanel id="conversions">
                {ledgerSection}
                {/* Under the ledger: each changed page's AI revenue, 30 days before and after (00620). */}
                <ChangeRevenueCard brandId={brand.id} />
                {conversionsSection}
                {pipelineSection}
                <SurveyCard brand={brand} dateWindow={dateWindow} rangeLabel={rangeSubLabel} />
              </TrafficTabPanel>
            )}

            {tab === 'google' && <TrafficTabPanel id="google">{googleSection}</TrafficTabPanel>}

            {tab === 'bots' && <TrafficTabPanel id="bots">{botsSection}</TrafficTabPanel>}

            {tab === 'visits' && (
              <TrafficTabPanel id="visits">
                {isEmpty ? (
                  emptyState
                ) : (
                  /* Recent Visit Log with filtering and pagination */
                  <Card>
                    <CardHeader className="pb-3">
                      <div className="flex flex-col gap-3">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <LayoutList className="h-4 w-4 text-muted-foreground" />
                            <CardTitle className="text-sm font-medium">
                              {t('page.recentVisits')}
                            </CardTitle>
                          </div>
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            {logsTotal > 0 && (
                              <Badge variant="secondary" className="text-xs">
                                {tVisits('listTotal', {
                                  visits: logsTotal,
                                  pageviews: logsPageviews,
                                })}
                              </Badge>
                            )}
                            <TableExport exporter={exporter} section="visits" />
                            {!isLoadingLogs && logs.length > 0 && <CardImage card="ai-visits" />}
                          </div>
                        </div>
                        <div data-card-image="skip">
                          <TrafficFilterBar
                            filters={filters}
                            searchInput={searchInput}
                            onSearchInputChange={setSearchInput}
                            onChange={handleFiltersChange}
                            platforms={summary?.platformBreakdown.map((p) => p.platform) ?? []}
                            isLoading={isLoadingLogs}
                          />
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="p-0">
                      {isLoadingLogs ? (
                        <RowsLoading label={t('loadingRange')} className="px-4" />
                      ) : (filters.platform || filters.search) && logs.length === 0 ? (
                        <EmptyLogsState hasFilters={true} />
                      ) : logs.length === 0 ? (
                        <EmptyLogsState hasFilters={false} />
                      ) : (
                        <>
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead className="ps-6 w-[100px]">
                                  {t('page.columns.time')}
                                </TableHead>
                                <TableHead>{t('page.columns.platform')}</TableHead>
                                <TableHead>{t('page.columns.page')}</TableHead>
                                <TableHead className="text-end pe-6">
                                  {t('page.columns.country')}
                                </TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {logs.map((row) => (
                                <TableRow key={row.id} className="hover:bg-muted/50">
                                  <TableCell className="ps-6 text-xs text-muted-foreground whitespace-nowrap">
                                    {formatRelative(row.createdAt, tCommon)}
                                  </TableCell>
                                  <TableCell>
                                    <span className="text-sm">
                                      {getPlatformName(row.sourcePlatform ?? 'unknown')}
                                    </span>
                                  </TableCell>
                                  <TableCell>
                                    <div className="flex min-w-0 items-center gap-1.5">
                                      <span className="font-mono text-xs text-muted-foreground line-clamp-1">
                                        {(() => {
                                          try {
                                            return new URL(row.url).pathname;
                                          } catch {
                                            return row.url;
                                          }
                                        })()}
                                      </span>
                                      {/* A reload or a further link in the same visit (AT-003). */}
                                      {row.pageviews > 1 && (
                                        <span className="shrink-0 whitespace-nowrap rounded-full bg-muted px-1.5 text-[11px] font-medium leading-4 text-muted-foreground">
                                          {tVisits('rowPageviews', { count: row.pageviews })}
                                        </span>
                                      )}
                                    </div>
                                  </TableCell>
                                  <TableCell className="text-end pe-6">
                                    <span className="text-xs text-muted-foreground">
                                      {row.country ?? '—'}
                                    </span>
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                          {(() => {
                            const totalPages = Math.max(1, Math.ceil(logsTotal / PAGE_SIZE));
                            const clampedPage = Math.min(page, totalPages - 1);
                            const start = clampedPage * PAGE_SIZE;
                            const end = Math.min(start + PAGE_SIZE, logsTotal);
                            return (
                              <TablePager
                                page={clampedPage}
                                totalPages={totalPages}
                                total={logsTotal}
                                start={start}
                                end={end}
                                onPage={setPage}
                                isLoading={isLoadingLogs}
                              />
                            );
                          })()}
                          {/* What the list covers, and a wider range when it is a short one
                        (AT-017, spec §3.01). */}
                          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-6 pb-1 text-xs text-muted-foreground">
                            <span>
                              {tVisits('listRange', {
                                visits: logsTotal,
                                pageviews: logsPageviews,
                                range: rangeSubLabel,
                                preset:
                                  datePreset === 'custom' || datePreset === 'all'
                                    ? 'other'
                                    : 'last',
                              })}
                            </span>
                            {datePreset === '24h' && (
                              <button
                                type="button"
                                onClick={() => handleDatePresetChange('7d')}
                                className="font-medium text-foreground underline-offset-4 hover:underline"
                              >
                                {tVisits('showLast7Days')}
                              </button>
                            )}
                          </div>
                          <VisitListSourceNote analyticsDays={summary?.analyticsDays.length ?? 0} />
                          <p className="px-6 pb-4 text-xs text-muted-foreground">
                            {tVisits('listNote')}
                          </p>
                        </>
                      )}
                    </CardContent>
                  </Card>
                )}
              </TrafficTabPanel>
            )}
          </div>
        </RangeReadyProvider>
      </div>
    </CardImageScope>
  );
}
