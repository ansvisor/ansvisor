'use client';

import { startTransition, useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Link, useRouter } from '@/i18n/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useCaughtErrorText, useServerErrorText } from '@/hooks/use-server-error';
import { MetricBreakdownSheet, type BreakdownTab } from './_metric-breakdown-sheet';
import { FormulaDialog } from './_formula-dialog';
import { useBrandStore } from '@/stores/use-brand-store';
import { useMenuStateStore } from '@/stores/use-menu-state-store';
import { useFirstRun } from '@/hooks/use-first-run';
import { CardImageScope } from '@/components/card-image';
import { FirstRunEmptyState } from '@/components/first-run/first-run-empty-state';
import { AnswersArrivingNote } from '@/components/brand-visibility/answers-arriving-note';
import { useChatPageContext } from '@/components/chat/panel/chat-panel-context';
import { ReadError } from '@/components/brand-visibility/read-error';
import { readKey } from '@/components/brand-visibility/read-cache';
import {
  TabHeaderActions,
  useBrandRead,
  useBrandVisibilityShell,
} from '@/components/brand-visibility/shell-context';
import { OverviewSkeleton } from '@/components/brand-visibility/tab-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { noteExport } from '@/lib/activity-log/note-transfer';
import { OVERVIEW_DEFAULT_RANGE } from '@/lib/brand-visibility';
import { largestMove, rangeChipLabel } from '@/lib/chat/page-context';
import {
  type VisibilityRateTrendData,
  exportPromptResults,
  type InsightsData,
  type InsightsSection,
  type InsightsSummary,
  type TrackedPromptsKpi,
  type CompetitorComparisonData,
  type ShareOfVoiceData,
  type BreakdownFilters,
  type BreakdownMetric,
  type CoverageKpi,
} from '@/lib/actions/tracking';
import {
  getBrandChanges,
  getBrandFilterOptions,
  getInsightsData,
  getInsightsSections,
  getOpenActionCountsByKpi,
  getVisibilityGoal,
  getRivalSignals,
  getTopics,
} from '@/lib/visibility-reads';
import { autoRetryDelay, mergeInsightsSections } from '@/lib/insights-sections';
import { PLATFORM_LABELS } from '@/config/platform-labels';
import { isSingleModel, modelFamilies, modelFamilyValue, modelLabel } from '@/lib/model-families';
import { formatRegionDisplay } from '@/lib/region';
import { mentionsHref } from '@/lib/mentions-filters';
import { competitorsHref } from '@/lib/competitors/range';
import { rangePresetPhrase } from '@/lib/date-range-labels';
import type { BrandChangesResult } from '@/lib/actions/change-alerts';
import type { RivalSignalsResult } from '@/lib/actions/rival-alerts';
import type { Topic } from '@/types';
import { ALL_DATE_PRESETS, type DateRangePreset } from '@/components/filters/date-range-filter';
import { TabDateRange } from '@/components/brand-visibility/tab-date-range';
import { FilterSelect } from '@/components/brand-visibility/filter-select';
import { parseFunnelStage, type FunnelStage } from '@/lib/funnel-stages';
import { StageFilter } from './_stage-filter';
import type { BrandNote } from '@/lib/brand-notes';
import { getDateRange } from '@/lib/date-range';
import { AnswerExportMenu } from './_answer-export';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  BarChart3,
  CalendarX2,
  Plus,
  Play,
  Loader2,
  FlaskConical,
  Users,
  ArrowRight,
  RotateCw,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { usePlanContext } from '@/components/providers/plan-provider';
import { useBrandFreshness, useStaleDay } from '@/components/providers/brand-freshness-provider';
import { toast } from 'sonner';
import { readUrlChoice, readUrlParam, writeUrlParams } from '@/lib/url-state';
import { toCsv } from '@/lib/csv';
import { exportFileName } from '@/lib/white-label/export-name';
import type { PromptComparison } from '@/lib/insights-same-prompts';
import type { KpiSeriesDay } from '@/lib/insights-kpis';
import type { PlatformChange, PlatformTableRow } from '@/lib/insights-summary';
import { formatWindowBound } from './kpi-format';
import { KpiRows } from './_kpi-cards';
import { FirstMovesBand, useFirstMovesHidden } from './_first-moves';
import { FirstTimesCard, useFirstTimes } from './_first-times';
import { sincePeriod } from '@/lib/insights-first-moves';
import { PlatformTable } from './_platform-table';
import { RivalsCard } from './_rivals-card';
import { ShareOfVoiceCard } from './_share-of-voice-card';
import { DataHealthCard } from './_data-health';
import { MovesCard } from './_moves-card';
import type { DataHealthRun } from '@/lib/data-health';
import { Leaderboard } from './_leaderboard';
import { TrendCard } from './_trend-card';
import { FirstMeasurementCard } from './_first-measurement';
import { isFirstDays } from '@/lib/insights-first-days';
import { trendLines, type TrendMarkerData } from '@/lib/insights-trend';
import { TopicHeatmap } from './_topic-heatmap';
import {
  COMPARE_KINDS,
  type ComparedPeriods,
  type CompareKind,
  type CompareTo,
} from '@/lib/insights-compare';
import type { SamePromptComparison } from '@/lib/insights-same-prompts';
import { CompareFilter, ComparedLine, useCompared } from './_compare';
import { FunnelShareCard } from './_funnel-share';
import { useKeepInPlace } from './_keep-in-place';
import { funnelShare, hasStagedPrompts, type FunnelIntent } from '@/lib/insights-funnel';
import { Opportunities } from './_opportunities';
import { useOpportunities } from './_use-opportunities';
import type { TopicCompetitors } from '@/lib/insights-topics';
import { WhyChanged } from './_why-changed';
import { BusinessHubCard } from './_business-hub-card';
import { ValueCards, useValueCardsEarly } from './_value-cards';
import { Highlights } from './_highlights';
import type { WhyChanged as WhyChangedData } from '@/lib/insights-drivers';

// The alerts' reads: a failed one is an answer too, so the page stops keeping room for it.
const readRivalSignals = (brandId: string): Promise<RivalSignalsResult> =>
  getRivalSignals(brandId).catch(() => ({ ok: false }));
const readBrandChanges = (brandId: string): Promise<BrandChangesResult> =>
  getBrandChanges(brandId).catch(() => ({ ok: false }));

// ─── Filter Types ─────────────────────────────────────────────────────────────

// The preset vocabulary is shared with the control that renders it (#713), so
// a page cannot drift from the options it actually offers.
type DatePreset = DateRangePreset;

interface InsightsFilters {
  datePreset: DatePreset;
  dateFrom: string;
  dateTo: string;
  region: string;
  model: string;
  topic: string;
  /** The funnel stage; empty for all. */
  stage: FunnelStage | '';
  /** What the range is compared with (#4236), and a custom period's days. */
  compare: CompareKind;
  compareFrom: string;
  compareTo: string;
}

const DEFAULT_FILTERS: InsightsFilters = {
  // The last 24 hours: what the latest run found. Longer ranges are one
  // click away.
  datePreset: OVERVIEW_DEFAULT_RANGE,
  dateFrom: '',
  dateTo: '',
  region: '',
  model: '',
  topic: '',
  stage: '',
  compare: 'previous',
  compareFrom: '',
  compareTo: '',
};

/**
 * The filters as kept in the URL (#917): ?range=, plus ?from=/&to= for a
 * custom range, ?region=, ?model=, ?topic= and ?stage=. Defaults are left
 * out, and an unknown range falls back to the default, an unknown stage to all.
 * ?compare=year, or ?compare=custom with ?cfrom= and ?cto=, is the period
 * compared with (#4236).
 */
function filtersFromUrl(): InsightsFilters {
  const datePreset = readUrlChoice<DatePreset>(
    'range',
    ALL_DATE_PRESETS as readonly DatePreset[],
    DEFAULT_FILTERS.datePreset,
  );
  // Old links' ?compare= ("Same prompts" off) is none of these: the previous period.
  const compare = readUrlChoice<CompareKind>('compare', COMPARE_KINDS, 'previous');
  return {
    datePreset,
    dateFrom: datePreset === 'custom' ? readUrlParam('from') : '',
    dateTo: datePreset === 'custom' ? readUrlParam('to') : '',
    region: readUrlParam('region'),
    model: readUrlParam('model'),
    topic: readUrlParam('topic'),
    stage: parseFunnelStage(readUrlParam('stage')) ?? '',
    compare,
    compareFrom: compare === 'custom' ? readUrlParam('cfrom') : '',
    compareTo: compare === 'custom' ? readUrlParam('cto') : '',
  };
}

/** What the read compares with; null for the previous period, or while a custom one lacks a day. */
function compareToOf(f: InsightsFilters): CompareTo | null {
  if (f.compare === 'year') return { kind: 'year' };
  if (f.compare !== 'custom' || !f.compareFrom || !f.compareTo) return null;
  return { kind: 'custom', dayFrom: f.compareFrom, dayTo: f.compareTo };
}

function writeFiltersToUrl(f: InsightsFilters) {
  const custom = f.datePreset === 'custom';
  writeUrlParams(
    {
      range: f.datePreset,
      from: custom ? f.dateFrom : null,
      to: custom ? f.dateTo : null,
      region: f.region,
      model: f.model,
      topic: f.topic,
      stage: f.stage,
      compare: f.compare,
      cfrom: f.compare === 'custom' ? f.compareFrom : null,
      cto: f.compare === 'custom' ? f.compareTo : null,
    },
    { range: DEFAULT_FILTERS.datePreset, compare: DEFAULT_FILTERS.compare },
  );
}

/** An Overview read as the tab shows it, kept for the brand and filters it was read with. */
interface OverviewRead {
  insights: InsightsData;
  /** The window and filters the figures were read with (the breakdown panel explains those). */
  loadedFilters: BreakdownFilters;
}

/** The read on screen, with what it was read with: its failed sections are read again with the same. */
interface ShownRead {
  key: string;
  filters: InsightsFilters;
  opts: Parameters<typeof getInsightsData>[1];
  read: OverviewRead;
}

const INSIGHT_EXPORT_HEADERS = [
  'created_at',
  'prompt',
  'topic',
  'platform',
  'model',
  'region',
  'mention_count',
  'citation_count',
  'visibility_score',
  'sentiment',
  'citation_urls',
  'competitor_mentions',
];

// ─── Filter Bar ───────────────────────────────────────────────────────────────

/** An AI model filter's name: its provider family's, as the filter shows it. */
function modelName(value: string): string {
  return modelLabel(value.split(',')[0]);
}

/** The AI model filter: in the page's filters, and again on the cards far below them. */
function ModelFilter({
  value,
  models,
  onChange,
}: {
  value: string;
  models: string[];
  onChange: (model: string) => void;
}) {
  const t = useTranslations('common');
  return (
    <FilterSelect
      label={t('aiModel')}
      value={value}
      allLabel={t('allPlatforms')}
      options={models.map((m) => ({ value: m, label: modelName(m) }))}
      display={modelName}
      onChange={onChange}
    />
  );
}

/**
 * The Overview's filters (the redesign): the date range on Visibility's tabs
 * row (TabDateRange), a custom range's dates, the funnel stage and the
 * compact Topic, Region and AI model buttons here, under the tabs.
 */
function FilterBar({
  filters,
  onChange,
  availableRegions,
  availableModels,
  availableTopics,
}: {
  filters: InsightsFilters;
  onChange: (f: InsightsFilters) => void;
  availableRegions: string[];
  availableModels: string[];
  availableTopics: Topic[];
}) {
  const t = useTranslations('common');
  const locale = useLocale();
  const set = (patch: Partial<InsightsFilters>) => onChange({ ...filters, ...patch });

  return (
    <div className="flex flex-wrap items-end gap-2" data-guide="insights-filters">
      <TabDateRange
        value={filters.datePreset}
        presets={ALL_DATE_PRESETS as readonly DatePreset[]}
        onChange={(datePreset) => set({ datePreset })}
        from={filters.dateFrom}
        to={filters.dateTo}
        onFromChange={(dateFrom) => set({ dateFrom })}
        onToChange={(dateTo) => set({ dateTo })}
      />

      <CompareFilter
        value={filters.compare}
        from={filters.compareFrom}
        to={filters.compareTo}
        onChange={(next) => set(next)}
      />

      <StageFilter value={filters.stage} onChange={(stage) => set({ stage })} />

      {/* Topic filter */}
      {availableTopics.length > 0 && (
        <FilterSelect
          label={t('topic')}
          value={filters.topic}
          allLabel={t('allTopics')}
          options={availableTopics.map((topic) => ({ value: topic.id, label: topic.name }))}
          display={(id) => availableTopics.find((topic) => topic.id === id)?.name ?? t('allTopics')}
          onChange={(topic) => set({ topic })}
        />
      )}

      {/* Region filter */}
      <FilterSelect
        label={t('region')}
        value={filters.region}
        allLabel={t('allRegions')}
        options={availableRegions.map((r) => ({ value: r, label: formatRegionDisplay(r, locale) }))}
        display={(r) => formatRegionDisplay(r, locale)}
        onChange={(region) => set({ region })}
      />

      {/* Model filter: each value is a comma-separated slug list, a provider family. */}
      <ModelFilter
        value={filters.model}
        models={availableModels}
        onChange={(model) => set({ model })}
      />
    </div>
  );
}

// ─── Empty State ──────────────────────────────────────────────────────────────

const TRACKED_HREF = '/dashboard/prompts/tracked';
const WAITING_HREF = '/dashboard/prompts/tracked?status=waiting';

function EmptyState({
  onRunPrompts,
  isRunning,
  isCloud,
}: {
  /** Run all: admins and managers only (a run spends the plan's tracking). */
  onRunPrompts?: () => void;
  isRunning: boolean;
  isCloud: boolean;
}) {
  const t = useTranslations('insights');
  // The menu's last read counts the brand's prompts waiting for room on the
  // plan (asked for an admin or a manager): those, not new ones, are the way on.
  const activeBrandId = useBrandStore((s) => s.activeBrandId);
  const waiting = useMenuStateStore((s) =>
    s.read && s.read.brandId === activeBrandId ? (s.read.state?.waitingPrompts ?? 0) : 0,
  );
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <BarChart3 className="h-12 w-12 text-muted-foreground/40 mb-4" />
      <h2 className="text-lg font-semibold">{t('page.noDataTitle')}</h2>
      {/* On the cloud the daily run asks the prompts; there is no Run button to press. */}
      <p className="text-muted-foreground text-sm mt-1 max-w-md">
        {isCloud ? t('page.noDataBodyCloud') : t('page.noDataBody')}
      </p>
      {isCloud && waiting > 0 && (
        <p className="text-muted-foreground text-sm mt-2 max-w-md">
          {t('page.noDataWaiting', { count: waiting })}
        </p>
      )}
      {isCloud && (
        <Link
          href={waiting > 0 ? WAITING_HREF : TRACKED_HREF}
          className={cn(buttonVariants(), 'mt-6 gap-2')}
        >
          {waiting > 0 ? <ArrowRight className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          {waiting > 0 ? t('page.seeWaiting') : t('page.addPrompts')}
        </Link>
      )}
      {!isCloud && onRunPrompts && (
        <Button onClick={onRunPrompts} disabled={isRunning} className="mt-6 gap-2">
          {isRunning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
          {t('runPromptsNow')}
        </Button>
      )}
    </div>
  );
}

function NoDataForPeriod({ datePreset, onReset }: { datePreset: DatePreset; onReset: () => void }) {
  const t = useTranslations('insights.page');
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <CalendarX2 className="h-10 w-10 text-muted-foreground/40 mb-3" />
      <h3 className="text-base font-semibold">{t('noResults', { period: datePreset })}</h3>
      <p className="text-muted-foreground text-sm mt-1 max-w-sm">{t('otherPeriods')}</p>
      <Button variant="outline" size="sm" className="mt-4" onClick={onReset}>
        {t('showAll')}
      </Button>
    </div>
  );
}

// ─── No Competitors Teaser ────────────────────────────────────────────────────

/**
 * Shown in place of the Competitor Comparison section when the brand has no
 * tracked competitors yet (#507). Gives users a clear path to
 * /dashboard/competitors so the head-to-head feature is discoverable even
 * before any competitors are added. It opens on the Overview's range.
 */
function NoCompetitorsTeaser({ href }: { href: string }) {
  const t = useTranslations('insights.page');
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-muted-foreground/30 p-8 text-center">
      <Users className="h-8 w-8 text-muted-foreground/40" />
      <div>
        <p className="text-sm font-medium text-foreground">{t('noCompetitorsTitle')}</p>
        <p className="mt-0.5 max-w-xs text-xs text-muted-foreground">{t('noCompetitorsBody')}</p>
      </div>
      <Link
        href={href}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-primary underline-offset-2 hover:underline"
      >
        {t('headToHead')}
        <ArrowRight className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

/**
 * Brand Visibility's Overview tab (was the Answer Engine Insights page). The
 * header, the run line, Run All and the run's bands are the shared layout's
 * (components/brand-visibility/shell.tsx); a run there brings this tab's
 * figures in as they arrive (`refreshes`).
 */
export default function InsightsPage() {
  const t = useTranslations('insights');
  const tBrandVisibility = useTranslations('brandVisibility');
  const tCommon = useTranslations('common');
  const tChat = useTranslations('chatPanel.suggest');
  const tChatRange = useTranslations('chatPanel.range');
  const tPlatforms = useTranslations('insights.platforms');
  const tLeaderboard = useTranslations('insights.leaderboard');
  const tFunnel = useTranslations('insights.funnel');
  const tCompareWith = useTranslations('insights.compareWith');
  const tAnswerExport = useTranslations('insights.answerExport');
  const caughtError = useCaughtErrorText();
  const serverError = useServerErrorText();
  const router = useRouter();
  const { isCloud } = usePlanContext();
  const locale = useLocale();
  const brand = useBrandStore((s) => s.getActiveBrand());
  const brands = useBrandStore((s) => s.brands);
  const setActiveBrand = useBrandStore((s) => s.setActiveBrand);
  // The export's e-mail links here with ?exports=<brand>: switch to that
  // brand once, when it is one of the person's, and open My exports.
  const [exportsLink, setExportsLink] = useState<'list' | null>(null);
  const exportsLinkRead = useRef(false);
  useEffect(() => {
    if (exportsLinkRead.current || brands.length === 0) return;
    exportsLinkRead.current = true;
    const named = new URLSearchParams(window.location.search).get('exports');
    if (!named || !brands.some((b) => b.id === named)) return;
    setActiveBrand(named);
    setExportsLink('list');
  }, [brands, setActiveBrand]);
  // A brand whose figures are old (paused, or no run for 36 hours): shown
  // dated, with no change, no "since yesterday" and no next goal.
  const freshness = useBrandFreshness();
  const staleDay = useStaleDay();
  const stale = freshness.stale ? { day: staleDay, paused: freshness.paused } : null;
  const {
    refreshes,
    isRunning,
    arriving,
    runAll,
    openSinglePrompt,
    reportRunWindow,
    reportData,
    cache,
    shown,
  } = useBrandVisibilityShell();
  // The brand's first run while it goes on: the run's band above says it
  // all, so no empty state under it.
  const firstRun = useFirstRun();
  const [summary, setSummary] = useState<InsightsSummary | null>(null);
  const [trackedPrompts, setTrackedPrompts] = useState<TrackedPromptsKpi | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  // The latest read failed: the tab says so, with Retry, rather than an
  // empty state or the last filters' figures under the new ones.
  const [loadFailed, setLoadFailed] = useState(false);
  // Sections whose own read failed, standing in empty: said, not shown as "none".
  const [failedSections, setFailedSections] = useState<InsightsSection[]>([]);
  // The last finished run, for Data health's 24-hour view; undefined until read.
  const [runWindow, setRunWindow] = useState<DataHealthRun | null | undefined>(undefined);
  // A new brand's value cards wait lower on the page until day 15 or its
  // first completed action (lib/insights-value-cards.ts).
  const earlyDay = useValueCardsEarly(brand?.id ?? '', brand?.createdAt, brand?.isDemo);
  // Its first times in AI (#3849), read again once a run ends.
  const firstTimes = useFirstTimes(
    brand?.id ?? '',
    brand?.isDemo,
    Boolean(firstRun) || Boolean(arriving),
  );
  // The failed sections are being read again (by themselves a moment after
  // they failed, or on Retry): they show as loading, and say they failed only
  // if that read fails too.
  const [retrying, setRetrying] = useState(false);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => clearTimeout(retryTimer.current ?? undefined), []);
  const shownRead = useRef<ShownRead | null>(null);
  // retrySections, for the timer loadData sets (it is declared below loadData).
  const retrySectionsRef = useRef<() => Promise<void>>(async () => {});
  const [filters, setFilters] = useState<InsightsFilters>(DEFAULT_FILTERS);
  const [hasAnyData, setHasAnyData] = useState<boolean | null>(null);
  const [competitorData, setCompetitorData] = useState<CompetitorComparisonData | null>(null);
  const [rateTrend, setRateTrend] = useState<VisibilityRateTrendData | null>(null);
  const [sovData, setSovData] = useState<ShareOfVoiceData | null>(null);
  const [comparison, setComparison] = useState<PromptComparison | null>(null);
  const [coverage, setCoverage] = useState<CoverageKpi | null>(null);
  const [kpiSeries, setKpiSeries] = useState<KpiSeriesDay[] | null>(null);
  const [platformChanges, setPlatformChanges] = useState<PlatformChange[] | null>(null);
  const [platforms, setPlatforms] = useState<PlatformTableRow[] | null>(null);
  const [whyChanged, setWhyChanged] = useState<WhyChangedData | null>(null);
  const [trendMarkers, setTrendMarkers] = useState<TrendMarkerData | null>(null);
  const [topicCompetitors, setTopicCompetitors] = useState<TopicCompetitors[] | null>(null);
  const [funnelIntents, setFunnelIntents] = useState<FunnelIntent[] | null>(null);
  const [funnelPrevious, setFunnelPrevious] = useState<FunnelIntent[] | null>(null);
  // The periods compared, when one was chosen (#4236), and their totals on the prompts both share.
  const [periods, setPeriods] = useState<ComparedPeriods | null>(null);
  const [samePrompts, setSamePrompts] = useState<SamePromptComparison | null>(null);
  const compared = useCompared(filters.compare, periods, samePrompts);
  const [breakdownMetric, setBreakdownMetric] = useState<BreakdownMetric | null>(null);
  const [breakdownTab, setBreakdownTab] = useState<BreakdownTab | undefined>(undefined);
  // The window and filters the cards were last loaded with (the 24h view
  // anchored to its tracking run): the breakdown panel explains those exact
  // numbers rather than recomputing "now" on every render (VIS-001).
  const [loadedFilters, setLoadedFilters] = useState<BreakdownFilters>();
  const [isExporting, setIsExporting] = useState(false);
  // Suggestions tracked on Opportunities since the page loaded (they leave
  // the first moves too), and the item Review & track there asked for.
  const [handledSuggestions, setHandledSuggestions] = useState<ReadonlySet<string>>(new Set());
  const [reviewRequest, setReviewRequest] = useState<{ key: string; n: number } | null>(null);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  // The single models already read as their family (modelFamilyValue): each
  // asks the brand's models once.
  const familyRead = useRef(new Set<string>());

  // The filters are read from the URL after mount (window isn't available
  // during the server render), and the first load waits for them.
  const [urlRead, setUrlRead] = useState(false);
  useEffect(() => {
    const fromUrl = filtersFromUrl();
    filtersRef.current = fromUrl;
    setFilters(fromUrl);
    setUrlRead(true);
  }, []);

  useEffect(() => {
    if (urlRead) writeFiltersToUrl(filters);
  }, [urlRead, filters]);

  // Keyed on the id, not the brand object: the store hands out a new object
  // for the same brand, and a new loadData re-runs the load effect below.
  const brandId = brand?.id;
  // Whether "What to do first" is folded on this brand (as it starts, until the
  // person opens it), read with the page's data.
  const firstMoves = useFirstMovesHidden(brandId);
  // The brand's open actions by KPI, for the cards' "N open actions" (a
  // failed read shows none). Read once a brand, not on every filter.
  const openActions = useBrandRead('openActions', brandId, getOpenActionCountsByKpi);
  // The alerts above the cards, read beside the figures rather than once they
  // show: coming after them, they pushed the whole page down.
  const rivalSignals = useBrandRead('rivalSignals', brandId, readRivalSignals);
  const brandChanges = useBrandRead('brandChanges', brandId, readBrandChanges);
  // The brand's goal with a date (#4235): the whole brand's, whatever the
  // filters; read again once it is changed, or a run brings answers in.
  const [goalVersion, setGoalVersion] = useState(0);
  const brandGoal = useBrandRead(
    'visibilityGoal',
    brandId,
    getVisibilityGoal,
    refreshes + goalVersion,
  );
  // Another brand's last run is not this one's: forget it until the read says.
  const [runWindowBrand, setRunWindowBrand] = useState(brandId);
  if (runWindowBrand !== brandId) {
    setRunWindowBrand(brandId);
    setRunWindow(undefined);
  }

  // The figures on screen, from a read or from what the tab kept. Only a
  // fresh read tells the header about the run and the brand's answers: kept
  // figures may be older than what the run line already knows.
  const show = useCallback(
    ({ insights, loadedFilters: read }: OverviewRead, { fresh }: { fresh: boolean }) => {
      if (fresh) {
        if (insights.trackingWindow) reportRunWindow(insights.trackingWindow);
        reportData({
          hasData: insights.hasAnyData,
          lastCheckedAt: insights.summary.lastCheckedAt ?? null,
        });
      }
      setLoadFailed(false);
      setFailedSections(insights.failedSections ?? []);
      setRunWindow(
        insights.trackingWindow
          ? {
              runDays: insights.trackingWindow.runDays ?? null,
              lastRunAt: insights.trackingWindow.lastRunAt,
              answersUntil: insights.trackingWindow.anchored?.dateTo ?? null,
            }
          : null,
      );
      setLoadedFilters(read);
      const trend = insights.trend;
      setRateTrend(trend && trend.points.length > 0 ? trend : null);
      setSummary(insights.summary);
      setTrackedPrompts(insights.trackedPrompts);
      setCompetitorData(insights.competitors.brands.length > 1 ? insights.competitors : null);
      setSovData(insights.sov.byPlatform.length > 0 ? insights.sov : null);
      setComparison(insights.comparison);
      setCoverage(insights.coverage);
      setKpiSeries(insights.kpiSeries);
      setPlatformChanges(insights.platformChanges);
      setPlatforms(insights.platforms);
      setWhyChanged(insights.whyChanged);
      setTrendMarkers(insights.trendMarkers);
      setTopicCompetitors(insights.topicCompetitors);
      setFunnelIntents(insights.funnelShare ?? null);
      setFunnelPrevious(insights.funnelSharePrevious ?? null);
      setHasAnyData(insights.hasAnyData);
      setPeriods(insights.compared ?? null);
      setSamePrompts(insights.samePromptComparison ?? null);
      shown();
    },
    [reportRunWindow, reportData, shown],
  );

  // Each load claims a generation: a read that lands after a newer one was
  // sent (new filters, Retry) is not shown over it.
  const loadGen = useRef(0);
  const loadData = useCallback(
    async (overrideFilters?: InsightsFilters, { silent = false } = {}) => {
      if (!brandId) return;
      const gen = ++loadGen.current;
      const stale = () => gen !== loadGen.current;
      // A newer read than a pending read of the failed sections: it decides what failed.
      clearTimeout(retryTimer.current ?? undefined);
      setRetrying(false);
      if (!silent) {
        setIsLoading(true);
        // Retry, or new filters: loading again, not failed.
        setLoadFailed(false);
      }
      // Quiet: a run's refresh, or figures kept from the last time already on screen.
      let quiet = silent;
      try {
        let f = overrideFilters ?? filtersRef.current;
        // A model from an address can be one slug of a family (Chat's link,
        // model=chatgpt-web): it reads as its family, as the dropdown sets
        // it, so the numbers are those of picking ChatGPT there.
        if (isSingleModel(f.model) && !familyRead.current.has(f.model)) {
          familyRead.current.add(f.model);
          const asked = f.model;
          const family = await cache
            .read(readKey('filterOptions', brandId), () => getBrandFilterOptions(brandId))
            .then((options) => modelFamilyValue(asked, modelFamilies(options.models)))
            .catch(() => asked);
          if (stale()) return;
          familyRead.current.add(family);
          if (family !== asked) {
            f = { ...f, model: family };
            filtersRef.current = f;
            setFilters(f);
          }
        }
        const { dateFrom, dateTo, days } = getDateRange(f.datePreset, {
          from: f.dateFrom,
          to: f.dateTo,
        });

        const filterOpts = {
          model: f.model || undefined,
          region: f.region || undefined,
          topicId: f.topic || undefined,
          stage: f.stage || undefined,
          dateFrom,
          dateTo,
          // Whole-day window → the aggregate actions answer from the daily
          // rollups (00066). Absent for 24h, whose anchored window above is
          // timestamp-shaped and stays on the raw path.
          days,
          // Changes compare only the prompts answered in both periods
          // (VIS-002), so adding prompts doesn't inflate them.
          samePrompts: true,
        };
        const compareTo = compareToOf(f);

        const hasFilters = Boolean(
          f.datePreset !== 'all' || f.model || f.region || f.topic || f.stage,
        );

        // The same brand and filters read before (this tab opened again, or
        // a range picked again): on screen at once, read again quietly.
        const key = readKey('overview', brandId, f);
        const kept = cache.get<OverviewRead>(key);
        const opts = {
          ...filterOpts,
          checkUnfiltered: hasFilters,
          anchor24h: f.datePreset === '24h',
          ...(compareTo ? { compareTo } : {}),
        };
        if (kept) {
          shownRead.current = { key, filters: f, opts, read: kept };
          startTransition(() => {
            show(kept, { fresh: false });
            setIsLoading(false);
          });
          quiet = true;
        }

        // Everything the figures need — summary, competitors, SoV, KPIs and
        // the trend chart — runs in one server-side Promise.all (#313), and
        // "has any data" comes from a cheap count. The filters' choices,
        // the topics and the Opportunities card are their own reads, sent
        // beside this one (below), as is the run line's.
        // The 24h preset is anchored to the last completed tracking run
        // (00044) so the morning refresh can't flash "no results" while
        // today's run streams in; the action resolves that window itself.
        // The trend chart follows the same window as every other number.
        const insights = await getInsightsData(brandId, opts);
        if (stale()) return;
        const anchored = insights.trackingWindow?.anchored;
        const read: OverviewRead = {
          insights,
          loadedFilters: {
            ...filterOpts,
            dateFrom: anchored?.dateFrom ?? filterOpts.dateFrom,
            dateTo: anchored?.dateTo ?? filterOpts.dateTo,
            ...(insights.compared ? { previousDays: insights.compared.prev } : {}),
          },
        };
        cache.set(key, read);
        shownRead.current = { key, filters: f, opts, read };
        // Drawn a piece at a time: the whole tab's cards and charts in one go
        // held the page up for 2 s on 90 days (production, 26 Dec 2026).
        startTransition(() => {
          show(read, { fresh: true });
          setIsLoading(false);
        });
        // A section whose read failed (most often a read that took too long)
        // is read once more by itself, a moment later, before the page says
        // so: a customer rarely presses Retry. Only the failed sections are
        // read, and after 2 to 3.5 seconds, so a busy database isn't asked
        // for the whole page again by every open tab at once.
        if ((insights.failedSections?.length ?? 0) > 0) {
          setRetrying(true);
          retryTimer.current = setTimeout(() => {
            if (!stale()) void retrySectionsRef.current();
          }, autoRetryDelay());
        }
      } catch (err) {
        if (stale()) return;
        setIsLoading(false);
        if (!quiet) {
          // The read's route keeps the server's error in its log, so there
          // is nothing more actionable to say than this.
          toast.error(serverError(err, t('page.loadFailed')));
          // Not "No tracking data yet", nor the last filters' figures: the
          // tab says the read failed, with Retry (Brand Visibility).
          setLoadFailed(true);
        } else {
          // Silent refreshes fire every ~10s while a tracking job runs; a
          // transient 5xx or network blip there shouldn't pop a red toast —
          // the next poll will retry and the user sees nothing. Nor does a
          // quiet read under kept figures: they stay.
          console.warn('[insights] silent refresh failed', err);
        }
      }
    },
    [brandId, cache, show, serverError, t],
  );

  // Read the sections on screen that failed again, by themselves, with the
  // read's own filters; the rest stay as they are. A newer read (new filters,
  // Retry of the tab, a run's refresh) supersedes it.
  const retrySections = useCallback(async () => {
    const last = shownRead.current;
    const asked = last?.read.insights.failedSections ?? [];
    if (!brandId || !last || asked.length === 0) return;
    const gen = ++loadGen.current;
    const stale = () => gen !== loadGen.current;
    clearTimeout(retryTimer.current ?? undefined);
    setRetrying(true);
    try {
      const sections = await getInsightsSections(brandId, last.opts, asked);
      if (stale()) return;
      // A run finished in between: the 24h window moved, so the page is read again.
      const ranBefore = last.read.insights.trackingWindow?.lastRunAt ?? null;
      if ((sections.trackingWindow?.lastRunAt ?? null) !== ranBefore) {
        void loadData(last.filters, { silent: true });
        return;
      }
      const read: OverviewRead = {
        ...last.read,
        insights: mergeInsightsSections(last.read.insights, asked, sections, {
          samePrompts: last.opts.samePrompts !== false,
        }),
      };
      cache.set(last.key, read);
      shownRead.current = { ...last, read };
      show(read, { fresh: false });
    } catch (err) {
      // They stay as they were: failed, with Retry.
      if (!stale()) console.warn('[insights] reading the failed sections again failed', err);
    } finally {
      if (!stale()) setRetrying(false);
    }
  }, [brandId, cache, show, loadData]);
  retrySectionsRef.current = retrySections;

  // The brand's filter choices, topics and Opportunities card: their own
  // reads, sent beside the figures' and kept for the brand, so a filter
  // change doesn't ask for them again. The choices are read again as a run
  // brings answers in (a new engine or country shows up); the card while the
  // brand's first suggestions are being written.
  const readFor = urlRead ? brandId : null;
  const filterOptions = useBrandRead('filterOptions', readFor, getBrandFilterOptions, refreshes);
  const topics = useBrandRead('topics', readFor, getTopics);
  const opportunities = useOpportunities(readFor);
  const availableRegions = useMemo(
    () => [...(filterOptions?.regions ?? [])].sort((a, b) => a.localeCompare(b)),
    [filterOptions],
  );
  // Different ChatGPT versions ("gpt-5-3-mini" + "gpt-5-5") collapse into
  // one "ChatGPT" filter option, stored as `slugA,slugB` so the server
  // filters the whole family with .in() via applyModelFilter().
  const availableModels = useMemo(
    () => modelFamilies(filterOptions?.models ?? []).sort((a, b) => a.localeCompare(b)),
    [filterOptions],
  );
  const availableTopics = useMemo<Topic[]>(() => topics ?? [], [topics]);
  // Share of funnel: its stages and their change, with the competitors' names the leaderboard shows.
  const funnel = useMemo(() => {
    if (!funnelIntents) return null;
    const share = funnelShare(funnelIntents, funnelPrevious);
    return hasStagedPrompts(share) ? share : null;
  }, [funnelIntents, funnelPrevious]);
  const competitorNames = useMemo(
    () =>
      Object.fromEntries(
        (competitorData?.brands ?? []).flatMap((b) =>
          b.competitorId ? [[b.competitorId, b.name] as const] : [],
        ),
      ),
    [competitorData],
  );

  // A brand switch clears the brand-specific filters (not the funnel stage,
  // the same for every brand). Not on the first brand, so filters linked in
  // the URL survive the initial load.
  const filteredBrandRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!brand?.id) return;
    if (filteredBrandRef.current && filteredBrandRef.current !== brand.id) {
      const next = { ...filtersRef.current, region: '', model: '', topic: '' };
      filtersRef.current = next;
      setFilters(next);
    }
    filteredBrandRef.current = brand.id;
  }, [brand?.id]);

  useEffect(() => {
    if (urlRead) loadData();
  }, [loadData, urlRead]);

  // A run the header started or saw (Run All, the daily run, a teammate's)
  // brings answers in: read again, quietly, as they arrive and when it ends.
  const seenRefreshes = useRef(refreshes);
  useEffect(() => {
    if (refreshes === seenRefreshes.current) return;
    seenRefreshes.current = refreshes;
    if (urlRead) loadData(undefined, { silent: true });
  }, [refreshes, urlRead, loadData]);

  const handleFilterChange = (newFilters: InsightsFilters) => {
    setFilters(newFilters);
    loadData(newFilters);
  };

  // The AI model filter on a card far down the page (owner, 29 Dec 2026): it
  // filters the whole tab, and the card stays where it is on the screen.
  const holdInPlace = useKeepInPlace(isLoading);
  const lowerCards = useRef<HTMLDivElement>(null);
  const cardModelFilter =
    availableModels.length > 1 || filters.model ? (
      <div className="min-w-0" data-card-image="skip" data-slot="card-model-filter">
        <ModelFilter
          value={filters.model}
          models={availableModels}
          onChange={(model) => {
            holdInPlace(lowerCards.current);
            handleFilterChange({ ...filters, model });
          }}
        />
      </div>
    ) : null;

  // The tab's read failed: read it all again.
  const retry = () => loadData();
  // Some sections' reads failed: read only those again, as the page does by itself.
  const retryFailedSections = () => void retrySections();

  const handleExportCsv = useCallback(async () => {
    if (!brand) return;
    setIsExporting(true);
    try {
      const f = filtersRef.current;
      const { dateFrom, dateTo } = getDateRange(f.datePreset, {
        from: f.dateFrom,
        to: f.dateTo,
      });
      const filterOpts = {
        model: f.model || undefined,
        region: f.region || undefined,
        topicId: f.topic || undefined,
        stage: f.stage || undefined,
        dateFrom,
        dateTo,
      };

      const { results: allResults, isCapped } = await exportPromptResults(brand.id, filterOpts);

      const rows: Record<string, string | number>[] = allResults.map((r) => ({
        created_at: r.createdAt,
        prompt: r.promptText,
        topic: r.topicName ?? '',
        platform: PLATFORM_LABELS[r.platform] ?? r.platform,
        model: r.modelUsed ?? '',
        region: r.region ?? '',
        mention_count: r.mentionCount,
        citation_count: r.citationCount,
        visibility_score: r.visibilityScore,
        sentiment: r.sentiment,
        citation_urls: r.citations.map((c) => c.url).join(', '),
        competitor_mentions:
          r.competitorMentions?.map((c) => `${c.name}:${c.mention_count}`).join(', ') ?? '',
      }));

      if (isCapped) {
        rows.push({
          created_at: 'WARNING',
          prompt: 'Export capped at 50,000 rows',
          topic: '',
          platform: '',
          model: '',
          region: '',
          mention_count: 0,
          citation_count: 0,
          visibility_score: 0,
          sentiment: '',
          citation_urls: '',
          competitor_mentions: '',
        });
        toast.warning(t('page.exportCapped'));
      }

      // No sentiment column when staff turned the brand's sentiment off (00622).
      const headers =
        brand.sentimentEnabled === false
          ? INSIGHT_EXPORT_HEADERS.filter((header) => header !== 'sentiment')
          : INSIGHT_EXPORT_HEADERS;
      const csv = toCsv(rows, headers);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const date = new Date().toISOString().slice(0, 10);
      const slug = brand.slug ?? 'brand';

      link.href = url;
      link.download = await exportFileName(`${slug}_insights_${date}.csv`);
      link.click();

      URL.revokeObjectURL(url);
      // Without the line that says the file was cut short.
      noteExport(brand.id, 'answers', 'csv', isCapped ? rows.length - 1 : rows.length);
    } catch (err) {
      toast.error(caughtError(err, t('page.exportFailed')));
    } finally {
      setIsExporting(false);
    }
  }, [brand, caughtError, t]);

  // Chat's side panel sees the page (W1-08): its dates and filters, the
  // platform that moved most, and the tables to ask about.
  const moved = largestMove(platforms?.filter((row) => row.status === 'ok'));
  const topicName = availableTopics.find((topic) => topic.id === filters.topic)?.name;
  useChatPageContext(
    brand
      ? {
          pageName: tBrandVisibility('title'),
          dateRange: {
            from: filters.datePreset === 'custom' ? filters.dateFrom : filters.datePreset,
            to: filters.datePreset === 'custom' ? filters.dateTo : null,
            label: rangeChipLabel(
              filters.datePreset,
              { from: filters.dateFrom, to: filters.dateTo },
              (key, values) => tChatRange(key, values),
            ),
          },
          filters: [
            {
              key: 'platform',
              label: filters.model ? modelName(filters.model) : tCommon('allPlatforms'),
              value: filters.model,
            },
            ...(filters.region
              ? [
                  {
                    key: 'region',
                    label: formatRegionDisplay(filters.region, locale),
                    value: filters.region,
                  },
                ]
              : []),
            ...(filters.topic && topicName
              ? [{ key: 'topic', label: topicName, value: filters.topic }]
              : []),
            ...(filters.stage
              ? [
                  {
                    key: 'stage',
                    label: tFunnel('stageLabel', {
                      name: tFunnel(`stage.${filters.stage}.name`),
                      code: tFunnel(`stage.${filters.stage}.code`),
                    }),
                    value: filters.stage,
                  },
                ]
              : []),
          ],
          suggestions: [
            ...(moved
              ? [
                  tChat(moved.change < 0 ? 'visibilityDrop' : 'visibilityRise', {
                    platform: moved.name,
                  }),
                ]
              : []),
            tChat('competitorGained'),
            tChat('actions'),
          ],
          referenceables: [
            { type: 'table', id: 'visibility-by-platform', label: tPlatforms('title') },
            { type: 'table', id: 'visibility-leaderboard', label: tLeaderboard('title') },
          ],
        }
      : null,
  );

  // The tab's own actions, in the shared header beside Reports: Formulas
  // and this tab's Export CSV. They need no data to show.
  const headerActions = (
    <TabHeaderActions>
      <FormulaDialog />
      <AnswerExportMenu
        brandId={brand?.id ?? ''}
        filters={{
          model: filters.model || undefined,
          region: filters.region || undefined,
          topicId: filters.topic || undefined,
          stage: filters.stage || undefined,
        }}
        filterLabels={[
          filters.model ? modelName(filters.model) : tCommon('allPlatforms'),
          filters.region ? formatRegionDisplay(filters.region, locale) : tCommon('allRegions'),
          (filters.topic && topicName) || tCommon('allTopics'),
          filters.stage
            ? tFunnel('stageLabel', {
                name: tFunnel(`stage.${filters.stage}.name`),
                code: tFunnel(`stage.${filters.stage}.code`),
              })
            : tAnswerExport('filters.allStages'),
        ]}
        quickExporting={isExporting}
        onQuickCsv={handleExportCsv}
        openFor={exportsLink}
      />
    </TabHeaderActions>
  );

  // Until the first read is back the tab is loading, never empty.
  if (!brand || (isLoading && !summary)) {
    return (
      <>
        {headerActions}
        <OverviewSkeleton />
      </>
    );
  }

  const filterBar = (
    <FilterBar
      filters={filters}
      onChange={handleFilterChange}
      availableRegions={availableRegions}
      availableModels={availableModels}
      availableTopics={availableTopics}
    />
  );

  // The read failed or timed out: say so, with Retry. Not "No tracking data
  // yet" (nothing said there was none), and not the last filters' figures
  // under the new filters. No figures and no read on its way is the same.
  if (loadFailed || !summary) {
    return (
      <div className="space-y-6">
        {headerActions}
        {filterBar}
        <ReadError title={tBrandVisibility('readError.overview')} onRetry={retry} />
      </div>
    );
  }

  const noResults = !summary || summary.totalResults === 0;

  // First load renders the skeleton (summary is still null); once data has
  // ever arrived, a reload from a filter change is a "refetch" — the stale
  // content stays visible under the overlay instead of flashing a skeleton.
  const isRefetching = isLoading && summary !== null;

  const trulyEmpty = noResults && hasAnyData === false;

  // The brand's first times in AI (#3849), with its answers or while they arrive.
  const firstTimesCard = (
    <FirstTimesCard
      key={`first-times-${brand.id}`}
      brandId={brand.id}
      brandName={brand.name}
      createdAt={brand.createdAt}
      state={firstTimes}
      arriving={noResults || Boolean(firstRun)}
    />
  );

  if (trulyEmpty) {
    return (
      <div className="space-y-6">
        {headerActions}
        {/* While the first run, or another, goes on, the page says its data is on the way. */}
        {firstRun ? (
          <FirstRunEmptyState run={firstRun} />
        ) : arriving ? (
          <AnswersArrivingNote />
        ) : (
          <EmptyState onRunPrompts={runAll} isRunning={isRunning} isCloud={isCloud} />
        )}
        {(firstRun || arriving) && firstTimesCard}
        {!isCloud && openSinglePrompt && (
          <div className="flex justify-center">
            <Button variant="outline" onClick={openSinglePrompt} className="gap-2">
              <FlaskConical className="h-4 w-4" />
              {t('page.testSingle')}
            </Button>
          </div>
        )}
      </div>
    );
  }

  // The trend's subtitle (VIS-007): "Visibility · last 30 days"; old figures' 24h, their day.
  const trendRangeLabel =
    filters.datePreset === 'custom'
      ? t('trend.range.custom', {
          from: formatWindowBound(filters.dateFrom, locale),
          to: formatWindowBound(filters.dateTo, locale),
        })
      : filters.datePreset === '24h' && staleDay
        ? t('trend.range.lastData', { date: staleDay })
        : t(`trend.range.${filters.datePreset}`);
  // Old figures moved against nothing new: no platform's change, no "why it changed".
  const platformRows = stale
    ? platforms?.map((row) => ({ ...row, change: null, worst: false }))
    : platforms;
  const shownWhyChanged = stale ? null : whyChanged;
  // A brand's first days (its answers don't cover 3 days yet; the owner's
  // mockup, 17 Dec 2026): the comparison with competitors comes first, the
  // trend card shows the first measurement as bars, and nothing shows a change.
  // Old figures are said as such instead.
  const firstDays =
    !stale &&
    isFirstDays({
      createdAt: brand.createdAt,
      isDemo: brand.isDemo,
      trendDays: rateTrend ? rateTrend.points.map((p) => p.day) : null,
    });

  // The notes after a write, on screen and in what the tab keeps, so coming
  // back to the page doesn't show the list from before it.
  const handleNotesChange = (notes: BrandNote[]) => {
    setTrendMarkers((current) => current && { ...current, notes });
    const at = shownRead.current;
    const kept = at?.read.insights.trendMarkers;
    if (!at || !kept) return;
    const read = {
      ...at.read,
      insights: { ...at.read.insights, trendMarkers: { ...kept, notes } },
    };
    shownRead.current = { ...at, read };
    cache.set(at.key, read);
  };

  const handleResetFilters = () => {
    const resetFilters = { ...DEFAULT_FILTERS };
    setFilters(resetFilters);
    loadData(resetFilters);
  };

  // A section whose own read failed stands in empty: it says so instead.
  // While the page reads them again by itself, they show as loading.
  const competitorsFailed = !retrying && failedSections.includes('competitors');
  const trendFailed = !retrying && failedSections.includes('trend');
  const competitorsPending = retrying && failedSections.includes('competitors');
  const trendPending = retrying && failedSections.includes('trend');
  const otherSectionsFailed =
    !retrying && failedSections.some((section) => section !== 'competitors' && section !== 'trend');
  // Topics vs competitors' columns: the trend's lines, so it needs the trend's points.
  const heatmapColumns =
    rateTrend && rateTrend.points.length > 0 && topicCompetitors && topicCompetitors.length > 0
      ? trendLines(rateTrend.entities, rateTrend.points, rateTrend.pinned).map((line) => ({
          key: line.key,
          name: line.name,
        }))
      : null;

  // Competitor Comparison. A failed read of it is not "no competitors".
  const comparisonRow = competitorsPending ? (
    <Skeleton data-slot="insights-section-retrying" className="h-72 w-full rounded-xl" />
  ) : competitorsFailed ? (
    <ReadError
      compact
      title={tBrandVisibility('readError.competitors')}
      onRetry={retryFailedSections}
    />
  ) : competitorData ? (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
      {/* First days: the first measurement next to the competitors, from the leaderboard's figures. */}
      {firstDays ? (
        <FirstMeasurementCard className="lg:col-span-3" brands={competitorData.brands} />
      ) : trendPending ? (
        <Skeleton
          data-slot="insights-section-retrying"
          className="h-72 w-full rounded-xl lg:col-span-3"
        />
      ) : trendFailed ? (
        <ReadError
          compact
          className="lg:col-span-3"
          title={tBrandVisibility('readError.trend')}
          onRetry={retryFailedSections}
        />
      ) : (
        <TrendCard
          className="lg:col-span-3"
          brandId={brand.id}
          data={rateTrend}
          markers={trendMarkers}
          rangeLabel={trendRangeLabel}
          answers={summary?.totalResults}
          onPinnedChange={(pinned) => setRateTrend((current) => current && { ...current, pinned })}
          onNotesChange={handleNotesChange}
          goal={brandGoal ?? null}
          onGoalChange={() => setGoalVersion((n) => n + 1)}
          comparedName={compared?.name ?? null}
        />
      )}

      <Leaderboard
        className="lg:col-span-2"
        brands={competitorData.brands}
        providerRows={competitorData.providerRows}
        platforms={platforms}
        answers={summary?.totalResults}
        stale={stale !== null}
        firstDays={firstDays}
        competitorsHref={(competitorId) =>
          competitorsHref(
            { range: filters.datePreset, from: filters.dateFrom, to: filters.dateTo },
            competitorId,
          )
        }
      />
    </div>
  ) : (
    <NoCompetitorsTeaser
      href={competitorsHref({
        range: filters.datePreset,
        from: filters.dateFrom,
        to: filters.dateTo,
      })}
    />
  );

  // The cards' dates, for their pictures; old figures' 24h, their day.
  const imageRange =
    filters.datePreset === '24h' && staleDay
      ? t('trend.range.lastData', { date: staleDay })
      : rangeChipLabel(
          filters.datePreset,
          {
            from: filters.dateFrom && formatWindowBound(filters.dateFrom, locale),
            to: filters.dateTo && formatWindowBound(filters.dateTo, locale),
          },
          (key, values) => tChatRange(key, values),
        );

  return (
    <CardImageScope range={imageRange} stale={isRefetching}>
      <div className="space-y-6">
        {headerActions}

        <div className="space-y-2">
          {filterBar}
          {filters.compare !== 'previous' && (
            <ComparedLine
              compared={compared}
              allTime={filters.datePreset === 'all'}
              pending={isRefetching}
            />
          )}
        </div>

        {/* Refetch overlay: on a filter/date change the previous window's data
          stays mounted (no skeleton — that's first-load only), so without a
          signal the user reads stale numbers as the new period's. Dim the
          content and float a spinner over it; the overlay also swallows
          clicks so a stale card can't be interacted with. The filter bar
          stays outside, so switching presets mid-load keeps working. */}
        <div className="relative">
          {isRefetching && (
            <div className="absolute inset-0 z-10 flex items-start justify-center rounded-lg bg-background/50 pt-32">
              <div className="sticky top-32 flex items-center rounded-md border bg-background p-2.5 shadow-sm">
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              </div>
            </div>
          )}
          <div className={cn('space-y-6', isRefetching && 'opacity-60')}>
            {noResults && firstRun ? (
              <>
                <FirstRunEmptyState run={firstRun} />
                {firstTimesCard}
              </>
            ) : noResults && arriving ? (
              // A run brings this period's answers in: not "no data".
              <AnswersArrivingNote />
            ) : noResults ? (
              <NoDataForPeriod datePreset={filters.datePreset} onReset={handleResetFilters} />
            ) : (
              <>
                {/* Some sections' own reads failed: they are left out or say so, and Retry reads them again. */}
                {otherSectionsFailed && (
                  <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
                  >
                    <span>{tBrandVisibility('readError.sections')}</span>
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-2"
                      onClick={retryFailedSections}
                    >
                      <RotateCw className="h-3.5 w-3.5" aria-hidden />
                      {tBrandVisibility('readError.retry')}
                    </Button>
                  </div>
                )}

                {/* What to do first (the owner's mockup, 1 Dec 2026): the next goal, the
                  summary line (VIS-006) as "Since yesterday", and up to three moves, from
                  what the page already read. Folded, as it starts, the summary line alone.
                  Left out while the page compares with a period the person chose (#4236): they
                  are about what just changed. */}
                {filters.compare === 'previous' && (
                  <Highlights
                    key={`highlights-${brand.id}`}
                    brandId={brand.id}
                    rivals={rivalSignals}
                    changes={brandChanges}
                    platforms={platformRows}
                    rangeLabel={rangePresetPhrase(filters.datePreset, tCommon)}
                  >
                    <FirstMovesBand
                      brandId={brand.id}
                      period={sincePeriod(filters.datePreset)}
                      rangeLabel={rangePresetPhrase(filters.datePreset, tCommon)}
                      filtered={Boolean(
                        filters.topic || filters.region || filters.model || filters.stage,
                      )}
                      trend={rateTrend}
                      competitors={competitorData}
                      comparison={comparison}
                      platformChanges={platformChanges}
                      answers={summary?.totalResults}
                      platforms={platforms}
                      topics={topicCompetitors}
                      opportunities={opportunities ?? null}
                      handled={handledSuggestions}
                      onReview={(key) =>
                        setReviewRequest((last) => ({ key, n: (last?.n ?? 0) + 1 }))
                      }
                      hidden={firstMoves.hidden}
                      onHide={firstMoves.hide}
                      onShow={firstMoves.show}
                      stale={stale}
                      firstDays={firstDays}
                    />
                  </Highlights>
                )}

                {/* In a brand's first days, the comparison comes first (item 8). */}
                {firstDays && comparisonRow}

                {/* KPI cards (VIS-003): four larger ones, then five smaller. */}
                <div data-tour="visibility" className="rounded-xl">
                  <KpiRows
                    summary={summary!}
                    trend={rateTrend}
                    trendPending={trendPending}
                    trackedPrompts={trackedPrompts}
                    coverage={coverage}
                    sov={sovData}
                    competitors={competitorData}
                    comparison={comparison}
                    series={kpiSeries}
                    onBreakdown={(metric, tab) => {
                      setBreakdownTab(tab);
                      setBreakdownMetric(metric);
                    }}
                    onNavigate={(path) => router.push(path)}
                    mentionsHref={mentionsHref({
                      range: filters.datePreset,
                      from: filters.dateFrom,
                      to: filters.dateTo,
                      region: filters.region,
                      topic: filters.topic,
                    })}
                    openActions={openActions ?? null}
                    stale={stale}
                    firstDays={firstDays}
                    platform={filters.model ? modelName(filters.model) : null}
                    compared={compared}
                    onAllPlatforms={() => handleFilterChange({ ...filters, model: '' })}
                  />
                </div>

                {!firstDays && comparisonRow}

                {/* Your first times in AI, then the value cards: under the figures. */}
                {firstTimesCard}

                {/* What Ansvisor did this month (Plan v3 item 4) and what it earned you
                  (item 5), under the metric cards and the trend (the owner, 29 Dec
                  2026); two columns once the page is wide enough; each can be hidden. Past a
                  brand's first days they start as one heading (the owner, 21 Dec 2026). */}
                {earlyDay === null && (
                  <ValueCards
                    key={`value-cards-${brand.id}`}
                    brandId={brand.id}
                    brandName={brand.name}
                    createdAt={brand.createdAt}
                    startHidden
                  />
                )}

                {/* You vs. rivals, per metric and AI platform (owner's mockup, 21 Dec 2026). */}
                {!firstDays && competitorData && competitorData.brands.length > 1 && (
                  <RivalsCard
                    data={competitorData}
                    entities={rateTrend?.entities ?? []}
                    brandId={brand.id}
                    filters={filters}
                    run={runWindow}
                  />
                )}

                {/* AI share of voice: donut, trend and leaderboard (owner's mockup, 21 Dec 2026). */}
                {!firstDays && competitorData && competitorData.brands.length > 1 && (
                  <ShareOfVoiceCard
                    brands={competitorData.brands}
                    sov={sovData}
                    entities={rateTrend?.entities ?? []}
                    comparedName={compared?.name ?? null}
                  />
                )}

                {/* By AI platform (VIS-008) and Why it changed (VIS-009), side by side as in the mockup.
                  Beside them, the ChatGPT Business Hub card: its own read, shown only once
                  the brand has Business Hub numbers (BUSINESS_HUB_ENABLED). */}
                {(platformRows && platformRows.length > 0) || shownWhyChanged ? (
                  <div className="flex flex-wrap gap-4">
                    {platformRows && platformRows.length > 0 && (
                      <PlatformTable className="min-w-0 flex-[1_1_520px]" rows={platformRows} />
                    )}
                    {shownWhyChanged && (
                      <WhyChanged
                        className="min-w-0 flex-[1_1_420px]"
                        data={shownWhyChanged}
                        comparedNote={
                          compared && tCompareWith('cardNoData', { period: compared.name })
                        }
                        onOpenBreakdown={(tab) => {
                          setBreakdownTab(tab);
                          setBreakdownMetric('visibility');
                        }}
                      />
                    )}
                    <BusinessHubCard
                      key={`business-hub-${brand.id}`}
                      className="min-w-0 flex-[1_1_420px]"
                      brandId={brand.id}
                    />
                  </div>
                ) : (
                  <BusinessHubCard key={`business-hub-${brand.id}`} brandId={brand.id} />
                )}

                {/* Data health, under By AI platform: expected vs received answers per platform,
                  over the page's window, region and topic. Its own read. */}
                <DataHealthCard
                  key={`data-health-${brand.id}`}
                  brandId={brand.id}
                  filters={filters}
                  run={runWindow}
                />

                {/* A new brand's value cards, lower on the page until they fill (see earlyDay). */}
                {earlyDay !== null && (
                  <ValueCards
                    key={`value-cards-${brand.id}`}
                    brandId={brand.id}
                    brandName={brand.name}
                    createdAt={brand.createdAt}
                  />
                )}

                {/* Share of funnel (plan 03) beside Topics vs competitors (VIS-010),
                    which fills down to the funnel's bottom. */}
                {(funnel || heatmapColumns) && (
                  <div ref={lowerCards} className="flex flex-wrap items-start gap-4">
                    {funnel && (
                      <FunnelShareCard
                        className="min-w-0 flex-[1_1_340px] lg:max-w-md"
                        share={funnel}
                        names={competitorNames}
                        filter={cardModelFilter}
                        compared={compared !== null}
                      />
                    )}
                    {heatmapColumns && topicCompetitors && (
                      <TopicHeatmap
                        className="min-w-0 flex-[2_1_560px]"
                        topics={topicCompetitors}
                        columns={heatmapColumns}
                        filter={cardModelFilter}
                      />
                    )}
                  </div>
                )}

                {/* Lost and won prompts (owner, 2026-12-21): a summary in place of the Lost
                  tab; each half opens Tracked Prompts on that filter. Its own read. */}
                <MovesCard key={`moves-${brand.id}`} brandId={brand.id} filters={filters} />

                {/* Opportunities (VIS-011), under the map: stored suggestions, not period-scoped. */}
                {opportunities && (
                  <Opportunities
                    brandId={brand.id}
                    suggestions={opportunities.suggestions}
                    trackedTopicIds={opportunities.trackedTopicIds}
                    topics={topicCompetitors}
                    entities={rateTrend?.entities ?? null}
                    contentUsage={opportunities.contentUsage}
                    onTracked={(count) =>
                      setTrackedPrompts(
                        (current) =>
                          current && { ...current, quotaUsed: current.quotaUsed + count },
                      )
                    }
                    onHandled={(ids) =>
                      setHandledSuggestions((handled) => new Set([...handled, ...ids]))
                    }
                    openRequest={reviewRequest}
                    firstListPending={opportunities.firstListPending}
                  />
                )}
              </>
            )}
          </div>
        </div>

        {/* Metric Breakdown Drilldown */}
        <MetricBreakdownSheet
          brandId={brand.id}
          metric={breakdownMetric}
          onOpenChange={(open) => {
            if (!open) setBreakdownMetric(null);
          }}
          // Mentions are counts: only the previous period, of the same length, compares them there.
          filters={
            breakdownMetric === 'visibility'
              ? loadedFilters
              : loadedFilters && { ...loadedFilters, previousDays: undefined }
          }
          initialTab={breakdownTab}
        />
      </div>
    </CardImageScope>
  );
}
