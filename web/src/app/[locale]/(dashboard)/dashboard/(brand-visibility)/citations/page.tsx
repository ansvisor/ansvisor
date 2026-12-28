'use client';

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useCaughtErrorText, useServerErrorText } from '@/hooks/use-server-error';
import {
  Quote,
  Globe,
  ListOrdered,
  ArrowUp,
  ArrowDown,
  ExternalLink,
  Layers,
  Loader2,
  Info,
  Download,
  Search,
  X,
} from 'lucide-react';
import { CardImage, CardImageRow, CardImageScope } from '@/components/card-image';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { noteExport } from '@/lib/activity-log/note-transfer';
import { readUrlChoice, readUrlParam, writeUrlParams } from '@/lib/url-state';
import { useBrandStore } from '@/stores/use-brand-store';
import { AskAboutThis } from '@/components/chat/panel/ask-about-this';
import { useChatPageContext } from '@/components/chat/panel/chat-panel-context';
import { viewRows } from '@/lib/chat/page-view';
import { rangeChipLabel } from '@/lib/chat/page-context';
import { formatWindowBound } from '../insights/kpi-format';
import { formatRegionDisplay } from '@/lib/region';
import { isSiteAddress } from '@/lib/citations/normalize';
import { InfoTip } from '@/components/settings/info-tip';
import { Link } from '@/i18n/navigation';
import {
  CitationsFilterBar,
  SourceScopeFilter,
  DEFAULT_CITATIONS_FILTERS as DEFAULT_FILTERS,
  DATE_PRESETS,
  buildPlatformOptions,
  buildCitationDetailHref,
  getDateRange,
  getGroupedPlatformLabel,
  type CitationsUIFilters as UIFilters,
  type PlatformOption,
  type PromptOption,
} from '@/components/citations/filter-bar';
import {
  type CitationsFilters,
  type CitationsOverview,
  type CitationDomainRow,
  type CitationUrlRow,
  type CitationGaps,
  type CitationGapDomain,
  type CitationOutreach,
  type CitationYoutube,
  type CitationSocial,
  type CitationDecay,
  type CitationDecayPage,
  type CitationGoogleVsAi,
} from '@/lib/actions/citations';
import {
  brandHasCitations,
  getBrandFilterOptions,
  getBrandPrompts,
  getCitationClassTrend,
  getCitationGaps,
  getCitationOutreach,
  getCitationPositionSummary,
  getCitationsOverview,
  getCitationSocial,
  getCitationYoutube,
  getTopics,
  getYoutubeOwnMarks,
} from '@/lib/visibility-reads';
import type { YoutubeOwnState } from '@/lib/actions/youtube-own';
import { markOwnYoutube, youtubeSide, type YoutubeSide } from '@/lib/citations/youtube';
import type { CitationPositionSummary } from '@/lib/citation-position';
import { platformLabel } from '@/config/platform-labels';
import { isSingleModel, modelFamilies, modelFamilyValue } from '@/lib/model-families';
import { GoogleSheetsExport, type ExportTable } from '@/components/google-sheets-export';
import { toCsv } from '@/lib/csv';
import type { Topic } from '@/types';
import { inSourceScope } from '@/lib/citations/scope';
import {
  classDomains,
  classShares,
  classTrend,
  marketUgc,
  sourceClass,
  type ClassTrendDay,
  type SourceClass,
  type SourceClassShare,
} from '@/lib/citations/classes';
import {
  CategoryBadge,
  DomainFavicon,
  PlatformsCell,
  UsageBar,
} from '@/components/citations/source-cells';
import { PAGE_SIZE, TablePager, usePagination } from '@/components/table-pager';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { HeaderIconAction } from '@/components/layout/header-icon-action';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { RowsLoading } from '@/components/ui/rows-loading';
import { cn } from '@/lib/utils';
import { formatNumber } from '@/lib/format';
import { exportFileName } from '@/lib/white-label/export-name';
import { readKey } from '@/components/brand-visibility/read-cache';
import { AnswersArrivingNote } from '@/components/brand-visibility/answers-arriving-note';
import { ReadError } from '@/components/brand-visibility/read-error';
import {
  TabHeaderActions,
  useBrandRead,
  useBrandVisibilityShell,
} from '@/components/brand-visibility/shell-context';
import { CitationsSkeleton } from '@/components/brand-visibility/tab-skeleton';
import { CitationsSummaryLine } from './_summary-line';
import { DomainsTable, EmptyRows } from './_domains-table';
import { MarketUgcCard, SourceClassesCard } from './_source-classes';
import { OutreachListTab } from './_outreach-list';
import { YoutubeTab, type YoutubeView } from './_youtube-tab';
import { SocialTab, type SocialViewState } from './_social-tab';
import {
  groupRedditCommunities,
  OTHER_CHANNEL,
  channelName,
  socialChannelSummaries,
} from '@/lib/citations/social-channels';
import { DecayDrawer } from './_decay-drawer';
import { DecayTab } from './_decay-tab';
import { GoogleVsAiTab } from './_google-vs-ai-tab';

// ─── Constants ───────────────────────────────────────────────────────────────

/**
 * A read's filters as picked, for the tab's kept reads: a preset's dates
 * are worked out from the clock on each read, so only a custom range keeps
 * its own.
 */
function pickedOf(filters: CitationsFilters): CitationsFilters {
  if (filters.datePreset === 'custom') return filters;
  return { ...filters, dateFrom: undefined, dateTo: undefined };
}

// ─── Filter types ─────────────────────────────────────────────────────────────

// ─── Sub-components ───────────────────────────────────────────────────────────

// ─── Filter bar ───────────────────────────────────────────────────────────────

// ─── KPI Card ─────────────────────────────────────────────────────────────────

function KpiCard({
  title,
  value,
  sub,
  icon: Icon,
  delta,
  deltaTitle,
  hint,
  pending = false,
}: {
  title: string;
  value: string;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
  /** A change where up is better (Citation position: ranks moved up). */
  delta?: number | null;
  deltaTitle?: string;
  /** The card's breakdown, on hover. */
  hint?: string;
  /** The last filters' figure, while the new ones' is read. */
  pending?: boolean;
}) {
  return (
    <Card title={hint} aria-busy={pending || undefined} className={cn(pending && 'opacity-60')}>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1">
        <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
          {title}
        </CardTitle>
        <Icon className="h-3.5 w-3.5 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        <div className="flex items-baseline gap-2">
          <div className="text-3xl font-bold tabular-nums">{value}</div>
          {delta !== undefined && delta !== null && delta !== 0 && (
            <span
              className={cn(
                'inline-flex items-center text-xs font-medium tabular-nums',
                delta > 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400',
              )}
              title={deltaTitle}
              data-testid="kpi-delta"
            >
              {delta > 0 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
              {Math.abs(delta).toFixed(1)}
            </span>
          )}
        </div>
        <p className="text-xs mt-1 text-muted-foreground">{sub}</p>
      </CardContent>
    </Card>
  );
}

// ─── Tables ───────────────────────────────────────────────────────────────────

const UrlsTable = memo(function UrlsTable({
  rows,
  allRows,
  citations,
  page,
  onPage,
  filters,
  onResetFilters,
  hasAnyCitations,
  loadFailed,
  onRetry,
}: {
  rows: CitationUrlRow[];
  /** Every cited URL, as the tab counts them: only the most cited are read. */
  allRows: number;
  /** The citations of all of them, which the rows add up to. */
  citations: number;
  page: number;
  onPage: (p: number) => void;
  filters: UIFilters;
  onResetFilters: () => void;
  hasAnyCitations: boolean | null;
  loadFailed: boolean;
  onRetry: () => void;
}) {
  const t = useTranslations('citations.page');
  if (rows.length === 0)
    return (
      <EmptyRows
        isFiltered={filters.datePreset !== 'all'}
        datePreset={filters.datePreset}
        onShowAll={onResetFilters}
        hasAnyCitations={hasAnyCitations}
        loadFailed={loadFailed}
        onRetry={onRetry}
      />
    );

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const clampedPage = Math.min(page, totalPages - 1);
  const start = clampedPage * PAGE_SIZE;
  const end = Math.min(start + PAGE_SIZE, rows.length);
  const pageRows = rows.slice(start, end);

  return (
    <div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-[56px] text-xs">{t('columns.rank')}</TableHead>
            <TableHead className="text-xs">{t('columns.url')}</TableHead>
            <TableHead className="text-xs">{t('columns.platforms')}</TableHead>
            <TableHead className="text-xs">{t('columns.usage')}</TableHead>
            <TableHead className="text-end text-xs">
              {t('columns.citations')}
              <span
                data-slot="citations-total"
                className="block text-[11px] font-normal text-muted-foreground tabular-nums"
              >
                {t('columns.citationsTotal', { count: citations })}
              </span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {pageRows.map((row, i) => (
            <TableRow key={row.url}>
              <TableCell className="text-xs text-muted-foreground tabular-nums">
                {start + i + 1}
              </TableCell>
              <TableCell>
                <div className="flex items-start gap-2 min-w-0">
                  <DomainFavicon domain={row.domain} />
                  <div className="flex min-w-0 max-w-[480px] flex-col">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Link
                        href={buildCitationDetailHref(row.url, filters)}
                        className="truncate text-sm font-medium text-foreground hover:underline"
                        title={row.title || row.url}
                      >
                        {row.title || row.url}
                      </Link>
                      <a
                        href={row.url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="shrink-0 text-muted-foreground hover:text-foreground"
                        aria-label={t('openPage')}
                        title={t('openPageTitle')}
                      >
                        <ExternalLink className="h-3 w-3" />
                      </a>
                      {isSiteAddress(row.url) && (
                        <InfoTip label={t('siteOnly')} text={t('siteOnlyHint')} />
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <span className="truncate text-[11px] text-muted-foreground">
                        {row.domain}
                      </span>
                      <CategoryBadge category={row.category} />
                    </div>
                  </div>
                </div>
              </TableCell>
              <TableCell>
                <PlatformsCell models={row.models} />
              </TableCell>
              <TableCell>
                <UsageBar pct={row.usagePct} />
              </TableCell>
              <TableCell className="text-end text-xs tabular-nums">{row.totalCitations}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <TablePager
        page={clampedPage}
        totalPages={totalPages}
        total={rows.length}
        allRows={allRows}
        start={start}
        end={end}
        onPage={onPage}
      />
    </div>
  );
});

/** The search matched no site or page in the rows read. */
function NoSearchMatch({ query, onClear }: { query: string; onClear: () => void }) {
  const t = useTranslations('citations.page');
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <Search className="mb-3 h-8 w-8 text-muted-foreground/40" />
      <p className="text-sm font-medium">{t('searchNoMatch', { query })}</p>
      <Button variant="outline" size="sm" className="mt-4 text-xs" onClick={onClear}>
        {t('searchClear')}
      </Button>
    </div>
  );
}

// ─── Competitor Gaps (#300) ───────────────────────────────────────────────────

function StrengthBar({ value, max }: { value: number; max: number }) {
  const t = useTranslations('citations.page');
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <div
      className="h-1.5 w-20 rounded-full bg-muted overflow-hidden"
      title={t('strengthTitle', { pct })}
    >
      <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(6, pct)}%` }} />
    </div>
  );
}

function DomainCell({ domain }: { domain: string }) {
  const t = useTranslations('citations.page');
  return (
    <div className="flex items-center gap-2 min-w-0">
      <DomainFavicon domain={domain} />
      <span className="truncate text-sm font-medium">{domain}</span>
      <a
        href={`https://${domain}`}
        target="_blank"
        rel="noreferrer noopener"
        className="inline-flex items-center text-muted-foreground hover:text-foreground"
        aria-label={t('openDomain', { domain })}
      >
        <ExternalLink className="h-3 w-3" />
      </a>
    </div>
  );
}

function GapListTable({ rows }: { rows: CitationGapDomain[] }) {
  const t = useTranslations('citations.page');
  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <Layers className="h-8 w-8 text-muted-foreground/40 mb-3" />
        <p className="text-sm font-medium">{t('noGaps')}</p>
        <p className="mt-1 text-xs text-muted-foreground">{t('noGapsBody')}</p>
      </div>
    );
  }
  const max = rows[0]?.strength ?? 0;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="text-xs">{t('columns.domain')}</TableHead>
          <TableHead className="text-xs">{t('columns.sourceType')}</TableHead>
          <TableHead className="text-end text-xs">{t('columns.competitorAnswers')}</TableHead>
          <TableHead className="text-xs">{t('columns.whichCompetitors')}</TableHead>
          <TableHead className="text-xs">{t('columns.strength')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.domain}>
            <TableCell>
              <DomainCell domain={row.domain} />
            </TableCell>
            <TableCell>
              <CategoryBadge category={row.category} />
            </TableCell>
            <TableCell className="text-end text-xs tabular-nums">{row.competitorAnswers}</TableCell>
            <TableCell>
              <div className="flex flex-wrap gap-1">
                {row.competitors.map((c) => (
                  <Badge key={c} variant="outline" className="text-[10px] whitespace-nowrap">
                    {c}
                  </Badge>
                ))}
              </div>
            </TableCell>
            <TableCell>
              <StrengthBar value={row.strength} max={max} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function ByCompetitorView({
  gaps,
  competitorId,
  onSelect,
}: {
  gaps: CitationGaps;
  competitorId: string;
  onSelect: (id: string) => void;
}) {
  const t = useTranslations('citations.page');
  const rows = gaps.byCompetitor[competitorId] ?? [];
  const max = rows[0]?.strength ?? 0;

  if (gaps.competitors.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <Layers className="h-8 w-8 text-muted-foreground/40 mb-3" />
        <p className="text-sm font-medium">{t('noCompetitorData')}</p>
        <p className="mt-1 text-xs text-muted-foreground">{t('noCompetitorDataBody')}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2" data-card-image="skip">
        <span className="text-xs text-muted-foreground">{t('competitor')}</span>
        <Select
          value={competitorId}
          onValueChange={(v) => {
            if (v) onSelect(v);
          }}
        >
          <SelectTrigger
            className="h-8 w-56 text-xs"
            aria-label={t('competitor')}
            data-guide="gap-competitor"
          >
            <SelectValue placeholder={t('selectCompetitor')}>
              {(value) =>
                gaps.competitors.find((c) => c.id === value)?.name ?? t('selectCompetitor')
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {gaps.competitors.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {rows.length === 0 ? (
        <EmptyRows />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-xs">{t('columns.domain')}</TableHead>
              <TableHead className="text-xs">{t('columns.sourceType')}</TableHead>
              <TableHead className="text-end text-xs">{t('columns.answersFeeding')}</TableHead>
              <TableHead className="text-center text-xs">{t('columns.alsoCitesUs')}</TableHead>
              <TableHead className="text-xs">{t('columns.strength')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.domain}>
                <TableCell>
                  <DomainCell domain={row.domain} />
                </TableCell>
                <TableCell>
                  <CategoryBadge category={row.category} />
                </TableCell>
                <TableCell className="text-end text-xs tabular-nums">
                  {row.answersFeeding}
                </TableCell>
                <TableCell className="text-center">
                  <Badge
                    variant="outline"
                    className={cn(
                      'text-[10px] whitespace-nowrap',
                      row.alsoCitesUs
                        ? 'border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                        : 'text-muted-foreground',
                    )}
                  >
                    {row.alsoCitesUs ? t('yes') : t('no')}
                  </Badge>
                </TableCell>
                <TableCell>
                  <StrengthBar value={row.strength} max={max} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

function CompetitorGapsTab({
  loading,
  gaps,
  failed,
  onRetry,
  view,
  onViewChange,
  competitorId,
  onSelect,
}: {
  loading: boolean;
  gaps: CitationGaps | null;
  /** The gaps' read failed: said, with Retry, not an endless "Checking…". */
  failed: boolean;
  onRetry: () => void;
  /** List or By competitor, kept by the page so the exports carry what is shown. */
  view: 'list' | 'byCompetitor';
  onViewChange: (view: 'list' | 'byCompetitor') => void;
  competitorId: string;
  onSelect: (id: string) => void;
}) {
  const tBrandVisibility = useTranslations('brandVisibility.readError');
  const tLoading = useTranslations('brandVisibility');
  const t = useTranslations('citations.page');

  if (loading) {
    return <RowsLoading label={tLoading('loading')} toolbar />;
  }
  if (failed) {
    return (
      <ReadError
        compact
        className="border-0 shadow-none"
        title={tBrandVisibility('gaps')}
        onRetry={onRetry}
      />
    );
  }
  // Not read yet (the tab just opened): loading, as above.
  if (!gaps) {
    return <RowsLoading label={tLoading('loading')} toolbar />;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="inline-flex rounded-md border p-0.5 text-xs"
          role="group"
          aria-label={t('tabGaps')}
        >
          <button
            type="button"
            aria-pressed={view === 'list'}
            onClick={() => onViewChange('list')}
            className={cn(
              'rounded px-2.5 py-1 transition-colors',
              view === 'list'
                ? 'bg-muted font-medium text-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {t('gapList')}
          </button>
          <button
            type="button"
            aria-pressed={view === 'byCompetitor'}
            onClick={() => onViewChange('byCompetitor')}
            className={cn(
              'rounded px-2.5 py-1 transition-colors',
              view === 'byCompetitor'
                ? 'bg-muted font-medium text-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {t('byCompetitor')}
          </button>
        </div>
        <span
          className="inline-flex items-center gap-1 text-xs text-muted-foreground cursor-help"
          data-card-image="skip"
          title={t('gapMethodology')}
        >
          <Info className="h-3.5 w-3.5" /> {t('howItWorks')}
        </span>
      </div>

      {gaps.lowVisibility && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          {t('lowVisibility')}
        </div>
      )}

      {view === 'list' ? (
        <GapListTable rows={gaps.gapDomains} />
      ) : (
        <ByCompetitorView gaps={gaps} competitorId={competitorId} onSelect={onSelect} />
      )}
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

function triggerDownload(csv: string, filename: string) {
  const blob = new Blob([csv], {
    type: 'text/csv;charset=utf-8;',
  });

  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');

  link.href = url;
  link.download = filename;
  link.click();

  URL.revokeObjectURL(url);
}

const SOURCE_SCOPE_VALUES = ['own', 'competitors', 'third_party', 'all'] as const;

/** Top Sources' lists; the open one is kept in the address (?list=). */
const SOURCE_TABS = [
  'domains',
  'urls',
  'gaps',
  'outreach',
  'youtube',
  'social',
  'decay',
  'googleVsAi',
] as const;
type SourceTab = (typeof SOURCE_TABS)[number];

/** The tab's own tabs (owner, 26 Dec 2026): the sources table first, the figures beside it. */
const CITATIONS_VIEWS = ['sources', 'summary'] as const;
type CitationsView = (typeof CITATIONS_VIEWS)[number];

/** One cell's list for the Outreach CSV: an entry a line. */
const csvList = (values: string[]) => values.join('\n');

/**
 * The filters as kept in the URL (#917). The names match the ones the per-URL
 * detail page reads (buildCitationDetailHref): ?preset=, ?from=/&to= for a
 * custom range, ?platform=, ?region=, plus ?topic=, ?prompt= and ?scope=.
 * Defaults are left out; an unknown preset or scope falls back to the default.
 */
function filtersFromUrl(): UIFilters {
  const datePreset = readUrlChoice('preset', DATE_PRESETS, DEFAULT_FILTERS.datePreset);
  return {
    datePreset,
    dateFrom: datePreset === 'custom' ? readUrlParam('from') : '',
    dateTo: datePreset === 'custom' ? readUrlParam('to') : '',
    platform: readUrlParam('platform'),
    region: readUrlParam('region'),
    topic: readUrlParam('topic'),
    prompt: readUrlParam('prompt'),
    sourceScope: readUrlChoice('scope', SOURCE_SCOPE_VALUES, DEFAULT_FILTERS.sourceScope),
  };
}

function writeFiltersToUrl(f: UIFilters, query: string) {
  const custom = f.datePreset === 'custom';
  writeUrlParams(
    {
      preset: f.datePreset,
      from: custom ? f.dateFrom : null,
      to: custom ? f.dateTo : null,
      platform: f.platform,
      region: f.region,
      topic: f.topic,
      prompt: f.prompt,
      scope: f.sourceScope,
      q: query.trim() || null,
    },
    { preset: DEFAULT_FILTERS.datePreset, scope: DEFAULT_FILTERS.sourceScope },
  );
}

/**
 * Brand Visibility's Citations tab (was the Citations page): the domains and
 * URLs AI answers cite, under the tab's filters. Export CSV sits in the
 * shared header, beside Reports. Under the filters, a summary strip with
 * "Ask why in Chat" (the redesign), then the open view (?tab=): Sources, the
 * table, or Summary, the cards, Source classes and the markets' forums.
 */
export default function CitationsPage() {
  const t = useTranslations('citations');
  const tBrandVisibility = useTranslations('brandVisibility');
  const { cache, shown, arriving } = useBrandVisibilityShell();
  const tCommon = useTranslations('common');
  const locale = useLocale();
  const tChat = useTranslations('chatPanel.suggest');
  const tChatRange = useTranslations('chatPanel.range');
  const caughtError = useCaughtErrorText();
  const serverError = useServerErrorText();
  const { getActiveBrand } = useBrandStore();
  const brand = getActiveBrand();

  const [filters, setFilters] = useState<UIFilters>(DEFAULT_FILTERS);
  const [view, setView] = useState<CitationsView>('sources');
  // The pages AI cites first: the URLs say more at a glance than their domains.
  const [sourceTab, setSourceTab] = useState<SourceTab>('urls');
  // These three read their own lists, from the first time each is opened.
  const [outreachOpened, setOutreachOpened] = useState(false);
  const [youtubeOpened, setYoutubeOpened] = useState(false);
  const [socialOpened, setSocialOpened] = useState(false);
  // Read after mount (window isn't available during the server render); the
  // loads below wait for it so a linked view doesn't load the defaults first.
  const [urlRead, setUrlRead] = useState(false);
  // The Domains and URLs search (?q=): narrows the rows already read, a site
  // or a page by any part of its address (a URL's title too).
  const [query, setQuery] = useState('');
  useEffect(() => {
    setFilters(filtersFromUrl());
    setQuery(readUrlParam('q'));
    setView(readUrlChoice('tab', CITATIONS_VIEWS, 'sources'));
    const list = readUrlChoice('list', SOURCE_TABS, 'urls');
    setSourceTab(list);
    setOutreachOpened(list === 'outreach');
    setYoutubeOpened(list === 'youtube');
    setSocialOpened(list === 'social');
    setUrlRead(true);
  }, []);

  useEffect(() => {
    if (urlRead) writeFiltersToUrl(filters, query);
  }, [urlRead, filters, query]);
  useEffect(() => {
    if (urlRead) writeUrlParams({ tab: view, list: sourceTab }, { tab: 'sources', list: 'urls' });
  }, [urlRead, view, sourceTab]);
  const [data, setData] = useState<CitationsOverview | null>(null);
  // Whether the brand has any citations at all, as last checked.
  const [checked, setChecked] = useState<{ brandId: string; has: boolean } | null>(null);
  // The latest overview read failed: the tab says so, with Retry.
  const [loadFailed, setLoadFailed] = useState(false);
  // The "any citations at all" check failed; Retry runs it again.
  const [checkFailed, setCheckFailed] = useState(false);
  const [checkAttempt, setCheckAttempt] = useState(0);

  // Every cited domain arrives (the list isn't capped), so the scope is
  // applied here, and the Domains tab counts these rows rather than all of them.
  // The cards and the summary line count these; the search narrows only the table.
  const scopedDomainRows = (data?.rows ?? []).filter((row) =>
    inSourceScope(row.category, filters.sourceScope),
  );
  // Competitor Gaps, read with the overview: Source classes needs them for
  // its Gap class, and the Domains table to tell a gap from an earned site.
  const [gaps, setGaps] = useState<CitationGaps | null>(null);
  const [gapView, setGapView] = useState<'list' | 'byCompetitor'>('list');
  // The user's pick; falls back to the first competitor (derived, no effect) so
  // it stays valid when the gaps data changes under a filter switch.
  const [pickedCompetitor, setPickedCompetitor] = useState('');
  const gapCompetitorId = gaps?.competitors.some((c) => c.id === pickedCompetitor)
    ? pickedCompetitor
    : (gaps?.competitors[0]?.id ?? '');
  const [gapsLoading, setGapsLoading] = useState(false);
  // The brand and filters the overview and the gaps on screen were read for.
  const [dataFor, setDataFor] = useState<string | null>(null);
  const [gapsFor, setGapsFor] = useState<string | null>(null);
  const [gapsFailed, setGapsFailed] = useState(false);
  // Retry on Competitor Gaps or Source classes reads them again.
  const [gapsAttempt, setGapsAttempt] = useState(0);
  const gapSet = useMemo(() => new Set((gaps?.gapDomains ?? []).map((gap) => gap.domain)), [gaps]);
  // The source class picked on Source classes (plan item 05): narrows the
  // Domains table, as the search does, and not the cards above it.
  const [classFilter, setClassFilter] = useState<SourceClass | null>(null);
  const needle = query.trim().toLowerCase();
  const filteredDomainRows = scopedDomainRows.filter(
    (row) =>
      (!needle || row.domain.toLowerCase().includes(needle)) &&
      (!classFilter || sourceClass(row.category, gapSet.has(row.domain)) === classFilter),
  );

  // The server already scoped these (#745). This is kept for the moment
  // between picking a scope and the refetch landing, when `data` still holds
  // the previous scope's rows — without it the table would show the old scope
  // under the new one's name. Once the fresh rows arrive it filters nothing.
  const filteredUrlRows = (data?.urlRows ?? []).filter(
    (urlRow) =>
      inSourceScope(urlRow.category, filters.sourceScope) &&
      (!needle ||
        urlRow.url.toLowerCase().includes(needle) ||
        (urlRow.title ?? '').toLowerCase().includes(needle)),
  );

  // Pagination — resets to page 0 whenever any filter or the search changes
  const filterKey = JSON.stringify({ ...filters, q: needle, sourceClass: classFilter });
  const domainPager = usePagination(filteredDomainRows.length, filterKey);
  const urlPager = usePagination(filteredUrlRows.length, filterKey);
  const [isLoading, setIsLoading] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [availablePlatforms, setAvailablePlatforms] = useState<PlatformOption[]>([]);
  const [availableRegions, setAvailableRegions] = useState<string[]>([]);
  // The platform asked for is always one of the choices: the dropdown drops a
  // value it doesn't list, and the choices come from the rows read, so a
  // family partly answered in the window, or a link's, would go unasked.
  const platformChoices = useMemo<PlatformOption[]>(
    () =>
      !filters.platform || availablePlatforms.some((p) => p.value === filters.platform)
        ? availablePlatforms
        : [
            ...availablePlatforms,
            { value: filters.platform, label: getGroupedPlatformLabel(filters.platform) },
          ],
    [availablePlatforms, filters.platform],
  );
  const isRefetching = isLoading && data !== null;

  const activeBrandId = brand?.id ?? null;

  // The filters' topics and prompts, read once the URL is, beside the
  // overview's read (they are fetches, run side by side), and kept for the
  // brand: the other tabs read the same topics.
  const readFor = urlRead ? activeBrandId : null;
  const keptTopics = useBrandRead('topics', readFor, getTopics);
  const keptPrompts = useBrandRead('prompts', readFor, getBrandPrompts);
  const topics = useMemo<Topic[]>(() => keptTopics ?? [], [keptTopics]);
  const prompts = useMemo<PromptOption[]>(
    () => (keptPrompts ?? []).map((r) => ({ id: r.id, text: r.text })),
    [keptPrompts],
  );
  // "Any citations at all": this brand's last check, or the one kept from before.
  const hasCitationsKey = activeBrandId ? readKey('hasCitations', activeBrandId) : null;
  const hasAnyCitations =
    checked && checked.brandId === activeBrandId
      ? checked.has
      : hasCitationsKey
        ? (cache.get<boolean>(hasCitationsKey) ?? null)
        : null;

  // Shared scoping filters (date / platform / region / topic / prompt). The
  // domain-list flags below don't apply to Competitor Gaps, so keeping them out
  // of this memo means toggling them doesn't refetch the Gaps tab.
  const gapFilters = useMemo<CitationsFilters>(() => {
    const { dateFrom, dateTo } = getDateRange(filters.datePreset, {
      from: filters.dateFrom,
      to: filters.dateTo,
    });
    return {
      datePreset: filters.datePreset,
      dateFrom,
      dateTo,
      platforms: filters.platform ? [filters.platform] : undefined,
      regions: filters.region ? [filters.region] : undefined,
      topicIds: filters.topic ? [filters.topic] : undefined,
      promptIds: filters.prompt ? [filters.prompt] : undefined,
    };
  }, [
    filters.datePreset,
    filters.dateFrom,
    filters.dateTo,
    filters.platform,
    filters.region,
    filters.topic,
    filters.prompt,
  ]);

  // The URL list is capped, so its scope has to be applied in the query rather
  // than to what came back (#745) — which means changing the scope refetches
  // the overview. Kept separate from gapFilters above so Competitor Gaps, which
  // the scope does not apply to, still doesn't refetch when it changes.
  const overviewFilters = useMemo<CitationsFilters>(
    () => ({ ...gapFilters, sourceScope: filters.sourceScope }),
    [gapFilters, filters.sourceScope],
  );

  // Each load claims a generation. The effect's cleanup bumps the counter, so
  // a response arriving after the filters changed — or after the user left the
  // page — can recognise itself as stale instead of writing state or toasting.
  const loadGen = useRef(0);
  // The single models already read as their family (modelFamilyValue): each
  // asks the brand's models once.
  const familyRead = useRef(new Set<string>());

  // The overview on screen, from a read or from what the tab kept.
  const showOverview = useCallback(
    (overview: CitationsOverview) => {
      setData(overview);

      // Surface filter options from the observed models/regions.
      const platformOptions = buildPlatformOptions(overview.rows);
      setAvailablePlatforms((prev) =>
        Array.from(
          new Map(
            [...prev, ...platformOptions].map((platform) => [platform.value, platform]),
          ).values(),
        ).sort((a, b) => a.label.localeCompare(b.label) || a.value.localeCompare(b.value)),
      );
      if (overview.availableRegions.length > 0) {
        setAvailableRegions((prev) =>
          Array.from(new Set([...prev, ...overview.availableRegions])).sort((a, b) =>
            a.localeCompare(b),
          ),
        );
      }
      shown();
    },
    [shown],
  );

  const loadData = useCallback(async () => {
    if (!activeBrandId) {
      setIsLoading(false);
      return;
    }
    const gen = ++loadGen.current;
    const stale = () => loadGen.current !== gen;

    // The same brand and filters read before (this tab opened again, or a
    // range picked again): on screen at once, read again quietly. Kept by
    // the range picked, not its dates, which move with the clock.
    const key = readKey('citationsOverview', activeBrandId, pickedOf(overviewFilters));
    const kept = cache.get<CitationsOverview>(key);
    if (kept) {
      showOverview(kept);
      setDataFor(key);
    }
    setIsLoading(!kept);
    setLoadFailed(false);
    // A platform from an address can be one model of a family (Chat's link,
    // platform=chatgpt-web): it reads as its family, as the dropdown sets it,
    // so the numbers are those of picking ChatGPT there. The rows below are
    // filtered, so the brand's models are asked for.
    const asked = overviewFilters.platforms?.[0] ?? '';
    if (isSingleModel(asked) && !familyRead.current.has(asked)) {
      familyRead.current.add(asked);
      const family = await cache
        .read(readKey('filterOptions', activeBrandId), () => getBrandFilterOptions(activeBrandId))
        .then((options) => modelFamilyValue(asked, modelFamilies(options.models)))
        .catch(() => asked);
      if (stale()) return;
      familyRead.current.add(family);
      if (family !== asked) {
        // The filters change, and the load they start reads the family.
        setFilters((f) => ({ ...f, platform: family }));
        return;
      }
    }
    try {
      const overview = await getCitationsOverview(activeBrandId, overviewFilters);
      cache.set(key, overview);
      if (stale()) return;
      showOverview(overview);
      setDataFor(key);
    } catch (err) {
      // Leaving the page aborts the in-flight request. That rejection is not a
      // failure worth reporting — and the toast is global, so it would surface
      // on whichever page the user navigated to. Nor is a quiet read's under
      // kept figures: they stay.
      if (stale() || kept) return;
      console.error('[citations] load failed', err);
      setLoadFailed(true);
      toast.error(serverError(err, t('page.loadFailedToast')));
    } finally {
      if (!stale()) setIsLoading(false);
    }
  }, [activeBrandId, overviewFilters, cache, showOverview, serverError, t]);

  useEffect(() => {
    if (!urlRead) return;
    loadData();
    // Invalidate whatever is in flight when the filters change or the page
    // unmounts, so a slow earlier response can't overwrite newer data.
    //
    // The exhaustive-deps warning about reading a ref in cleanup doesn't apply
    // here: this ref is a counter, not a node, and a value that moved on since
    // the effect ran is exactly what we want to invalidate — incrementing is
    // correct whether the last load came from this effect or from a Retry.
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps
      loadGen.current++;
    };
  }, [loadData, urlRead]);

  // The "any citations at all" check, read once the URL is, beside the
  // overview's read, and kept for the brand.
  useEffect(() => {
    if (!activeBrandId || !urlRead || !hasCitationsKey) return;

    let active = true;

    brandHasCitations(activeBrandId)
      .then((result) => {
        cache.set(hasCitationsKey, result);
        if (!active) return;
        setChecked({ brandId: activeBrandId, has: result });
      })
      .catch((err) => {
        // A check kept from before stays.
        if (!active || cache.get(hasCitationsKey) !== undefined) return;
        console.error('[citations] brandHasCitations failed', err);
        setCheckFailed(true);
        toast.error(serverError(err, t('page.checkFailedToast')));
      });

    return () => {
      active = false;
    };
  }, [activeBrandId, urlRead, checkAttempt, hasCitationsKey, cache, serverError, t]);

  // Retry: the overview again, and the "any citations" check if it failed.
  const retry = useCallback(() => {
    void loadData();
    if (checkFailed) {
      setCheckFailed(false);
      setCheckAttempt((n) => n + 1);
    }
  }, [loadData, checkFailed]);

  // Competitor Gaps, read where they show: on Summary (Source classes shows
  // their share), on their own tab and under a class picked on Domains, and
  // again when the shared scoping filters change. Uses
  // `gapFilters` (not `apiFilters`) so the domain-list flags don't trigger a
  // no-op refetch.
  const needsGaps = view === 'summary' || sourceTab === 'gaps' || classFilter !== null;
  useEffect(() => {
    if (!activeBrandId || !urlRead || !needsGaps) return;
    let cancelled = false;
    // Read before for these filters (a range picked again): shown at once,
    // and read again quietly, as the overview is.
    const key = readKey('citationGaps', activeBrandId, pickedOf(gapFilters));
    const kept = cache.get<CitationGaps>(key);
    if (kept) {
      setGaps(kept);
      setGapsFor(key);
    }
    setGapsLoading(!kept);
    setGapsFailed(false);
    getCitationGaps(activeBrandId, gapFilters)
      .then((res) => {
        cache.set(key, res);
        if (cancelled) return;
        setGaps(res);
        setGapsFor(key);
      })
      .catch(() => {
        // Said as a failed read, with Retry: not an endless "Checking…".
        // Gaps kept from before stay.
        if (!cancelled && !kept) setGapsFailed(true);
      })
      .finally(() => {
        if (!cancelled) setGapsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeBrandId, gapFilters, urlRead, needsGaps, gapsAttempt, cache]);

  // The Outreach list (growth plan items 13–14): read once its tab is first
  // opened, then again when the shared scoping filters change (the source
  // scope doesn't apply to it, as to Competitor Gaps). A list read before
  // for the same brand and filters shows at once and is read again quietly.
  const [outreach, setOutreach] = useState<CitationOutreach | null>(null);
  const [outreachLoading, setOutreachLoading] = useState(false);
  const [outreachFailed, setOutreachFailed] = useState(false);
  const [outreachAttempt, setOutreachAttempt] = useState(0);
  useEffect(() => {
    if (!activeBrandId || !urlRead || !outreachOpened) return;
    let cancelled = false;
    const key = readKey('citationOutreach', activeBrandId, pickedOf(gapFilters));
    const kept = cache.get<CitationOutreach>(key);
    if (kept) setOutreach(kept);
    setOutreachLoading(!kept);
    setOutreachFailed(false);
    getCitationOutreach(activeBrandId, gapFilters)
      .then((res) => {
        cache.set(key, res);
        if (!cancelled) setOutreach(res);
      })
      .catch(() => {
        // Said as a failed read, with Retry; a list kept from before stays.
        if (!cancelled && !kept) setOutreachFailed(true);
      })
      .finally(() => {
        if (!cancelled) setOutreachLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeBrandId, gapFilters, urlRead, outreachOpened, outreachAttempt, cache]);
  const outreachRows = outreach?.rows ?? [];
  const outreachPager = usePagination(outreachRows.length, JSON.stringify(gapFilters));

  // Citations › YouTube (#3535): read once its tab is first opened, then
  // again when the shared scoping filters change, as the Outreach list.
  const [youtube, setYoutube] = useState<CitationYoutube | null>(null);
  const [youtubeLoading, setYoutubeLoading] = useState(false);
  const [youtubeFailed, setYoutubeFailed] = useState(false);
  const [youtubeAttempt, setYoutubeAttempt] = useState(0);
  const [youtubeView, setYoutubeView] = useState<YoutubeView>('videos');
  useEffect(() => {
    if (!activeBrandId || !urlRead || !youtubeOpened) return;
    let cancelled = false;
    const key = readKey('citationYoutube', activeBrandId, pickedOf(gapFilters));
    const kept = cache.get<CitationYoutube>(key);
    if (kept) setYoutube(kept);
    setYoutubeLoading(!kept);
    setYoutubeFailed(false);
    getCitationYoutube(activeBrandId, gapFilters)
      .then((res) => {
        cache.set(key, res);
        if (!cancelled) setYoutube(res);
      })
      .catch(() => {
        // Said as a failed read, with Retry; a list kept from before stays.
        if (!cancelled && !kept) setYoutubeFailed(true);
      })
      .finally(() => {
        if (!cancelled) setYoutubeLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeBrandId, gapFilters, urlRead, youtubeOpened, youtubeAttempt, cache]);
  // The brand's own videos and channel (00696), read with the tab; a failed
  // read shows every video as another channel's, with nothing to change.
  const [youtubeOwn, setYoutubeOwn] = useState<{
    brandId: string;
    state: YoutubeOwnState;
  } | null>(null);
  const [youtubeSideView, setYoutubeSideView] = useState<YoutubeSide>('all');
  useEffect(() => {
    if (!activeBrandId || !youtubeOpened) return;
    let cancelled = false;
    getYoutubeOwnMarks(activeBrandId)
      .then((state) => {
        if (!cancelled) setYoutubeOwn({ brandId: activeBrandId, state });
      })
      .catch(() => {
        if (!cancelled) setYoutubeOwn(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeBrandId, youtubeOpened]);
  const youtubeOwnState = youtubeOwn?.brandId === activeBrandId ? youtubeOwn.state : null;
  const youtubeOwned = useMemo(
    () => (youtube ? markOwnYoutube(youtube, youtubeOwnState) : null),
    [youtube, youtubeOwnState],
  );
  const youtubeVideos = useMemo(
    () => youtubeSide(youtubeOwned?.videos ?? [], youtubeSideView),
    [youtubeOwned, youtubeSideView],
  );
  const youtubePages = useMemo(
    () => youtubeSide(youtubeOwned?.pages ?? [], youtubeSideView),
    [youtubeOwned, youtubeSideView],
  );
  const youtubePager = usePagination(
    youtubeVideos.length,
    JSON.stringify([gapFilters, youtubeSideView]),
  );
  // Citations › Social (#3647): each channel's figures from the domains the
  // overview read (no read of its own); its posts, trends and shares read
  // once the tab is first opened, then again when the scoping filters or the
  // cited channels' domains change. Not while the overview is reading, so
  // new filters read once, with their own domains.
  const socialChannels = useMemo(() => socialChannelSummaries(data?.rows ?? []), [data]);
  const socialChannelMap = useMemo(
    () => Object.fromEntries(socialChannels.map((c) => [c.id, c.domains])),
    [socialChannels],
  );
  const socialChannelsKey = JSON.stringify(socialChannelMap);
  const [social, setSocial] = useState<CitationSocial | null>(null);
  const [socialLoading, setSocialLoading] = useState(false);
  const [socialFailed, setSocialFailed] = useState(false);
  const [socialAttempt, setSocialAttempt] = useState(0);
  const [socialView, setSocialView] = useState<SocialViewState>({
    view: 'channels',
    channel: 'reddit',
    postView: 'posts',
  });
  useEffect(() => {
    if (!activeBrandId || !urlRead || !socialOpened || isLoading) return;
    let cancelled = false;
    const key = readKey('citationSocial', activeBrandId, pickedOf(gapFilters), socialChannelsKey);
    const kept = cache.get<CitationSocial>(key);
    if (kept) setSocial(kept);
    setSocialLoading(!kept);
    setSocialFailed(false);
    getCitationSocial(activeBrandId, gapFilters, JSON.parse(socialChannelsKey))
      .then((res) => {
        cache.set(key, res);
        if (!cancelled) setSocial(res);
      })
      .catch(() => {
        // Said as a failed read, with Retry; a list kept from before stays.
        if (!cancelled && !kept) setSocialFailed(true);
      })
      .finally(() => {
        if (!cancelled) setSocialLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    activeBrandId,
    gapFilters,
    urlRead,
    socialOpened,
    socialAttempt,
    socialChannelsKey,
    isLoading,
    cache,
  ]);
  const socialPosts = useMemo(
    () => (social?.posts ?? []).filter((p) => p.channel === socialView.channel),
    [social, socialView.channel],
  );

  // Citations › Decay (#3648): the tab reads its own list; kept here for the export.
  const [decay, setDecay] = useState<CitationDecay | null>(null);
  const [decayPage, setDecayPage] = useState<CitationDecayPage | null>(null);
  // Citations › Google vs AI (#3481): read by the tab; kept here for the export and Chat.
  const [googleVsAi, setGoogleVsAi] = useState<CitationGoogleVsAi | null>(null);

  const openSourceTab = (tab: SourceTab) => {
    if (tab === 'outreach') setOutreachOpened(true);
    if (tab === 'youtube') setYoutubeOpened(true);
    if (tab === 'social') setSocialOpened(true);
    setSourceTab(tab);
  };

  const totals = data?.totals;
  // Source classes (plan item 05): over every cited domain, whatever the
  // scope, once the gaps their Gap class needs are read for these filters.
  // Both for the filters picked: one of them alone would class the new
  // range's sites by the old range's gaps, and read the trend for them.
  const classesRead =
    dataFor === readKey('citationsOverview', activeBrandId, pickedOf(overviewFilters)) &&
    gapsFor === readKey('citationGaps', activeBrandId, pickedOf(gapFilters));
  const shares = useMemo(
    () => (classesRead && data && gaps ? classShares(data.rows, gapSet) : null),
    [classesRead, data, gaps, gapSet],
  );
  // Who AI cites over time (00651): the classes' split day by day over the
  // 30 days ending with the range, with the domains classified as above.
  // Read on Summary, the view that draws it.
  const trendDomains = useMemo(
    () =>
      view === 'summary' && classesRead && data && gaps ? classDomains(data.rows, gapSet) : null,
    [view, classesRead, data, gaps, gapSet],
  );
  const [classTrendRead, setClassTrendRead] = useState<{
    key: string;
    trend: ClassTrendDay[] | null;
  } | null>(null);
  const classTrendKey = trendDomains
    ? JSON.stringify([activeBrandId, gapFilters, trendDomains])
    : null;
  useEffect(() => {
    if (!activeBrandId || !trendDomains || !classTrendKey) return;
    let cancelled = false;
    const key = readKey('citationClassTrend', activeBrandId, pickedOf(gapFilters));
    const kept = cache.get<ClassTrendDay[] | null>(key);

    if (kept !== undefined) setClassTrendRead({ key: classTrendKey, trend: kept });
    getCitationClassTrend(activeBrandId, gapFilters, trendDomains)
      .then((read) => {
        const trend = read ? classTrend(read.days, read.dayTo) : null;
        cache.set(key, trend);
        if (!cancelled) setClassTrendRead({ key: classTrendKey, trend });
      })
      // A trend that can't be read leaves the card without it.
      .catch(
        () =>
          !cancelled &&
          kept === undefined &&
          setClassTrendRead({ key: classTrendKey, trend: null }),
      );
    return () => {
      cancelled = true;
    };
  }, [activeBrandId, gapFilters, trendDomains, classTrendKey, cache]);
  // Undefined while it is read.
  const classTrendDays =
    classTrendKey && classTrendRead?.key === classTrendKey ? classTrendRead.trend : undefined;
  // What Source classes last showed for the brand. New filters' shares wait
  // for the overview and then the gaps, and their trend for both: meanwhile
  // the card keeps the last ones, dimmed. Emptied and filled again, it moved
  // the sources under it up and down twice.
  const [lastClasses, setLastClasses] = useState<{
    brandId: string | null;
    shares: SourceClassShare[];
    trend: ClassTrendDay[] | null | undefined;
  } | null>(null);
  const keptClasses = lastClasses?.brandId === activeBrandId ? lastClasses : null;
  const shownShares = shares ?? keptClasses?.shares ?? null;
  const shownTrend = classTrendDays === undefined ? keptClasses?.trend : classTrendDays;
  const classesPending =
    shownShares !== shares || (shares !== null && shownTrend !== classTrendDays);
  // Adjust-state-during-render: remembered as they are shown.
  if (
    shares &&
    (keptClasses === null || keptClasses.shares !== shares || keptClasses.trend !== shownTrend)
  ) {
    setLastClasses({ brandId: activeBrandId, shares, trend: shownTrend });
  }
  // Citation position (#3646): where the brand's site ranks among the
  // answers' sources, over the same filters; the source scope doesn't apply.
  // Read on Summary, where its card is.
  const positionKey = JSON.stringify([activeBrandId, gapFilters]);
  const [positionRead, setPositionRead] = useState<{
    key: string;
    brandId: string;
    summary: CitationPositionSummary | null;
  } | null>(null);
  useEffect(() => {
    if (!activeBrandId || !urlRead || view !== 'summary') return;
    let cancelled = false;
    const key = readKey('citationPosition', activeBrandId, pickedOf(gapFilters));
    const kept = cache.get<CitationPositionSummary>(key);

    if (kept) setPositionRead({ key: positionKey, brandId: activeBrandId, summary: kept });
    getCitationPositionSummary(activeBrandId, gapFilters)
      .then((summary) => {
        cache.set(key, summary);
        if (!cancelled) setPositionRead({ key: positionKey, brandId: activeBrandId, summary });
      })
      // A position that can't be read shows —, never fails the page.
      .catch(
        () =>
          !cancelled &&
          !kept &&
          setPositionRead({ key: positionKey, brandId: activeBrandId, summary: null }),
      );
    return () => {
      cancelled = true;
    };
  }, [activeBrandId, urlRead, view, gapFilters, positionKey, cache]);
  // The last filters' position stays, dimmed, while the new ones' is read.
  const citationPosition = positionRead?.brandId === activeBrandId ? positionRead.summary : null;
  const positionPending = citationPosition !== null && positionRead?.key !== positionKey;
  // The forums and review sites of the markets answered from, or the brand's own.
  const markets = useMemo(
    () =>
      marketUgc(
        [...new Set([...availableRegions, ...(brand?.region ? [brand.region] : [])])],
        data?.rows ?? [],
      ),
    [availableRegions, brand?.region, data],
  );
  // A class lists its sites on Domains, in a scope that holds them; Gap opens
  // Competitor Gaps, which lists them with the competitors they cite. Both are
  // on Sources; the chip beside the search clears the class there.
  const pickClass = (picked: SourceClass) => {
    setView('sources');
    if (picked === 'gap') {
      setClassFilter(null);
      openSourceTab('gaps');
      return;
    }
    setClassFilter(picked);
    openSourceTab('domains');
    const fits =
      picked === 'yours' ? 'own' : picked === 'competitor' ? 'competitors' : 'third_party';
    if (filters.sourceScope !== 'all' && filters.sourceScope !== fits) {
      setFilters((f) => ({ ...f, sourceScope: 'all' }));
    }
  };
  // Within the selected scope, as the URL count under it; the search doesn't change it.
  const domainsInScope = scopedDomainRows.length;
  // Number(): the compiler then knows a plain number, which `kpis` can depend on.
  const citationsInScope = Number(scopedDomainRows.reduce((n, row) => n + row.totalCitations, 0));
  const kpis = useMemo(
    () => [
      {
        title: t('kpiTotalCitations'),
        value: totals ? formatNumber(citationsInScope) : '—',
        sub: t('kpiTotalCitationsSub', {
          results: totals?.results ?? 0,
        }),
        icon: Quote,
      },
      {
        title: t('kpiUniqueDomains'),
        value: totals ? formatNumber(domainsInScope) : '—',
        sub: t('kpiUniqueDomainsSub', {
          urls: totals?.urls ?? 0,
        }),
        icon: Globe,
      },
      {
        title: t('kpiAvgPerResult'),
        value: !totals
          ? '—'
          : totals.results > 0
            ? (citationsInScope / totals.results).toFixed(1)
            : '0.0',
        sub: t('kpiAvgPerResultSub'),
        icon: Layers,
      },
      {
        title: t('kpiCitationPosition'),
        value:
          citationPosition?.avg !== null && citationPosition?.avg !== undefined
            ? `#${citationPosition.avg.toFixed(1)}`
            : '—',
        sub:
          citationPosition && citationPosition.answers > 0
            ? t('kpiCitationPositionSub', { count: citationPosition.answers })
            : t('kpiCitationPositionNone'),
        icon: ListOrdered,
        pending: positionPending,
        delta: citationPosition?.delta ?? null,
        deltaTitle:
          citationPosition?.previous !== null && citationPosition?.previous !== undefined
            ? t('kpiCitationPositionPrevious', { position: citationPosition.previous.toFixed(1) })
            : undefined,
        hint: citationPosition?.platforms
          .filter((p) => p.avg !== null)
          .map((p) =>
            t('kpiCitationPositionPlatform', {
              platform: platformLabel(p.platform),
              position: p.avg!.toFixed(1),
              count: p.answers,
            }),
          )
          .join('\n'),
      },
    ],
    [totals, domainsInScope, citationsInScope, citationPosition, positionPending, t],
  );

  // The rows and columns both exports carry: CSV and Google Sheets.
  const exportTable = useCallback((): ExportTable => {
    if (sourceTab === 'domains' && data) {
      return {
        headers: ['domain', 'category', 'total_citations', 'results_citing', 'usage_pct', 'models'],
        rows: filteredDomainRows.map((r) => ({
          domain: r.domain,
          category: r.category,
          total_citations: r.totalCitations,
          results_citing: r.resultsCiting,
          usage_pct: r.usagePct,
          models: r.models.join(', '),
        })),
      };
    }
    if (sourceTab === 'urls' && data) {
      return {
        headers: [
          'url',
          'domain',
          'category',
          'title',
          'total_citations',
          'results_citing',
          'usage_pct',
        ],
        rows: filteredUrlRows.map((r) => ({
          url: r.url,
          domain: r.domain,
          category: r.category,
          title: r.title ?? '',
          total_citations: r.totalCitations,
          results_citing: r.resultsCiting,
          usage_pct: r.usagePct,
        })),
      };
    }
    if (sourceTab === 'gaps' && gaps) {
      // By competitor: the one picked, as the table shows it.
      if (gapView === 'byCompetitor') {
        return {
          headers: ['domain', 'category', 'answers_feeding', 'also_cites_brand', 'strength'],
          rows: (gaps.byCompetitor[gapCompetitorId] ?? []).map((g) => ({
            domain: g.domain,
            category: g.category,
            answers_feeding: g.answersFeeding,
            also_cites_brand: g.alsoCitesUs,
            strength: g.strength,
          })),
        };
      }
      return {
        headers: ['domain', 'category', 'competitor_answers', 'competitors', 'strength'],
        rows: gaps.gapDomains.map((g) => ({
          domain: g.domain,
          category: g.category,
          competitor_answers: g.competitorAnswers,
          competitors: g.competitors.join('; '),
          strength: g.strength,
        })),
      };
    }
    if (sourceTab === 'outreach' && outreach) {
      // Every listed site with its pages' addresses (20 at most, an
      // address a line) and its prompts, so the list works as is in a
      // spreadsheet. Only what the answers cite: no contact details.
      return {
        headers: [
          'domain',
          'category',
          'answers',
          'last_seen',
          'competitors',
          'page_count',
          'page_urls',
          'prompt_count',
          'prompts',
        ],
        rows: outreach.rows.map((r) => ({
          domain: r.domain,
          category: r.category,
          answers: r.answers,
          last_seen: r.lastSeen ? r.lastSeen.slice(0, 10) : '',
          competitors: r.competitors.join('; '),
          page_count: r.pageCount,
          page_urls: csvList(r.pages.map((page) => page.url)),
          prompt_count: r.promptCount,
          prompts: csvList(r.prompts.map((prompt) => prompt.text)),
        })),
      };
    }
    if (sourceTab === 'youtube' && youtube) {
      // The view on screen: the videos, with every address folded into each,
      // or the pages without a video.
      if (youtubeView === 'pages') {
        return {
          headers: [
            'url',
            'title',
            'channel',
            'ours',
            'total_citations',
            'results_citing',
            'models',
          ],
          rows: youtubePages.map((p) => ({
            url: p.url,
            title: p.title,
            channel: p.channel ?? '',
            ours: p.own,
            total_citations: p.citations,
            results_citing: p.answers,
            models: p.models.join(', '),
          })),
        };
      }
      return {
        headers: [
          'video_id',
          'url',
          'title',
          'short',
          'ours',
          'total_citations',
          'results_citing',
          'models',
          'cited_urls',
        ],
        rows: youtubeVideos.map((v) => ({
          video_id: v.videoId,
          url: v.url,
          title: v.title,
          short: v.isShort,
          ours: !!v.own,
          total_citations: v.citations,
          results_citing: v.answers,
          models: v.models.join(', '),
          cited_urls: csvList(v.urls),
        })),
      };
    }
    if (sourceTab === 'social' && social) {
      // The view on screen: the channels side by side, or one channel's
      // posts, Reddit's communities or the channel's pages.
      const channelLabel = (id: string) =>
        id === OTHER_CHANNEL ? t('page.social.otherCommunities') : (channelName(id as never) ?? id);
      if (socialView.view === 'channels') {
        return {
          headers: [
            'channel',
            'total_citations',
            'results_citing',
            'citations_last_30_days',
            'citations_previous_30_days',
            'answers_naming_brand_pct',
            'domains',
          ],
          rows: socialChannels.map((c) => {
            const share = social.shares?.[c.id];
            const trend = social.trends?.[c.id];
            return {
              channel: channelLabel(c.id),
              total_citations: c.citations,
              results_citing: c.answers,
              citations_last_30_days: trend?.last ?? '',
              citations_previous_30_days: trend?.previous ?? '',
              answers_naming_brand_pct:
                share && share.answers > 0
                  ? Math.min(100, Math.round((share.brand / share.answers) * 100))
                  : '',
              domains: c.domains.join(', '),
            };
          }),
        };
      }
      if (socialView.postView === 'communities' && socialView.channel === 'reddit') {
        const { communities } = groupRedditCommunities(social.posts, social.pages);
        return {
          headers: ['community', 'total_citations', 'results_citing', 'threads', 'top_thread'],
          rows: communities.map((c) => ({
            community: `r/${c.name}`,
            total_citations: c.citations,
            results_citing: c.answers,
            threads: c.posts.length,
            top_thread: c.posts[0]?.url ?? '',
          })),
        };
      }
      if (socialView.postView === 'pages') {
        return {
          headers: ['url', 'title', 'profile', 'total_citations', 'results_citing', 'models'],
          rows: social.pages
            .filter((p) => p.channel === socialView.channel)
            .map((p) => ({
              url: p.url,
              title: p.title,
              profile: p.label ?? '',
              total_citations: p.citations,
              results_citing: p.answers,
              models: p.models.join(', '),
            })),
        };
      }
      return {
        headers: [
          'channel',
          'url',
          'title',
          'community',
          'short_link',
          'total_citations',
          'results_citing',
          'models',
          'cited_urls',
        ],
        rows: socialPosts.map((p) => ({
          channel: channelLabel(p.channel),
          url: p.url,
          title: p.title,
          community: p.community ? `r/${p.community}` : '',
          short_link: p.isShort,
          total_citations: p.citations,
          results_citing: p.answers,
          models: p.models.join(', '),
          cited_urls: csvList(p.urls),
        })),
      };
    }
    if (sourceTab === 'decay' && decay) {
      return {
        headers: [
          'url',
          'title',
          'owner',
          'status',
          'peak_day',
          'peak_week_citations',
          'last_cited',
          'latest_week_citations',
          'decline_pct',
          'days',
        ],
        rows: decay.pages.map((p) => ({
          url: p.url,
          title: p.title ?? '',
          owner: p.owner === 'competitor' ? (p.competitor ?? 'competitor') : p.owner,
          status: p.status,
          peak_day: p.peakDay,
          peak_week_citations: p.peakCitations,
          last_cited: p.lastCited,
          latest_week_citations: p.nowCitations,
          decline_pct: Math.round(p.decline * 100),
          days: p.days,
        })),
      };
    }
    if (sourceTab === 'googleVsAi' && googleVsAi) {
      return {
        headers: [
          'url',
          'title',
          'label',
          'google_position',
          'google_clicks',
          'google_impressions',
          'ai_citations',
          'ai_answers',
          'ai_platforms',
          'day_from',
          'day_to',
        ],
        rows: googleVsAi.pages.map((p) => ({
          url: p.url,
          title: p.title ?? '',
          label: p.label,
          google_position: p.google?.position ?? '',
          google_clicks: p.google?.clicks ?? '',
          google_impressions: p.google?.impressions ?? '',
          ai_citations: p.ai.citations,
          ai_answers: p.ai.answers,
          ai_platforms: p.ai.platforms,
          day_from: googleVsAi.window?.dayFrom ?? '',
          day_to: googleVsAi.window?.dayTo ?? '',
        })),
      };
    }
    throw new Error('No export for this tab.');
  }, [
    social,
    socialView,
    socialChannels,
    socialPosts,
    t,
    decay,
    googleVsAi,
    youtube,
    youtubeView,
    youtubeVideos,
    youtubePages,
    sourceTab,
    data,
    gaps,
    gapView,
    gapCompetitorId,
    outreach,
    filteredDomainRows,
    filteredUrlRows,
  ]);

  const handleExportCsv = useCallback(async () => {
    if (!brand) return;

    setIsExporting(true);

    try {
      const { rows, headers } = exportTable();
      const date = new Date().toISOString().slice(0, 10);
      triggerDownload(
        toCsv(rows, headers),
        await exportFileName(`${brand.slug ?? 'brand'}_citations_${sourceTab}_${date}.csv`),
      );
      noteExport(brand.id, 'citations', 'csv', rows.length);
    } catch (err) {
      toast.error(caughtError(err, t('page.exportFailed')));
    } finally {
      setIsExporting(false);
    }
  }, [brand, exportTable, sourceTab, caughtError, t]);

  // Chat's side panel sees the page (W1-08): its dates and filters, the
  // source cited most, and the sources table to ask about.
  const scopeLabel = {
    all: tCommon('sourceAll'),
    own: tCommon('sourceBrand'),
    competitors: tCommon('sourceCompetitors'),
    third_party: tCommon('sourceThirdParty'),
  }[filters.sourceScope];
  const topSource = data?.rows.reduce<CitationDomainRow | null>(
    (best, row) => (!best || row.totalCitations > best.totalCitations ? row : best),
    null,
  );
  // The summary strip's top source: within the source choice, as the Domains table ranks them.
  const topInScope = scopedDomainRows.reduce<CitationDomainRow | null>(
    (best, row) => (!best || row.totalCitations > best.totalCitations ? row : best),
    null,
  );
  const topicName = topics.find((topic) => topic.id === filters.topic)?.name;
  const promptText = prompts.find((prompt) => prompt.id === filters.prompt)?.text;
  // And what else it shows (the owner's plan, item 8): the open tab, and once read, the page of
  // domains or URLs on screen, by their domain or address, with how many the table has.
  const tabRows =
    sourceTab === 'domains' && data
      ? {
          rows: viewRows(filteredDomainRows.slice(domainPager.start, domainPager.end), (row) => ({
            ref: row.domain,
            label: row.domain,
          })),
          total: filteredDomainRows.length,
        }
      : sourceTab === 'urls' && data
        ? {
            rows: viewRows(filteredUrlRows.slice(urlPager.start, urlPager.end), (row) => ({
              ref: row.url,
              label: row.title || row.url,
            })),
            total: filteredUrlRows.length,
          }
        : sourceTab === 'gaps' && gaps
          ? {
              rows: viewRows(gaps.gapDomains, (row) => ({ ref: row.domain, label: row.domain })),
              total: gaps.gapDomains.length,
            }
          : sourceTab === 'outreach' && outreach
            ? {
                rows: viewRows(
                  outreachRows.slice(outreachPager.start, outreachPager.end),
                  (row) => ({ ref: row.domain, label: row.domain }),
                ),
                total: outreach.total,
              }
            : sourceTab === 'youtube' && youtube
              ? {
                  rows: viewRows(
                    youtubeVideos.slice(youtubePager.start, youtubePager.end),
                    (row) => ({ ref: row.url, label: row.title || row.url }),
                  ),
                  total: youtubeVideos.length,
                }
              : sourceTab === 'social' && social
                ? socialView.view === 'channels'
                  ? {
                      rows: viewRows(socialChannels, (row) => ({
                        ref: row.id,
                        label:
                          row.id === OTHER_CHANNEL
                            ? t('page.social.otherCommunities')
                            : (channelName(row.id) ?? row.id),
                      })),
                      total: socialChannels.length,
                    }
                  : {
                      rows: viewRows(socialPosts.slice(0, 25), (row) => ({
                        ref: row.url,
                        label: row.title || row.url,
                      })),
                      total: socialPosts.length,
                    }
                : sourceTab === 'googleVsAi' && googleVsAi
                  ? {
                      rows: viewRows(googleVsAi.pages.slice(0, 25), (row) => ({
                        ref: row.url,
                        // The figures beside the page, so Chat can answer "why not cited?".
                        label: `${row.title || row.url} · ${row.label} · Google position ${
                          row.google?.position ?? 'none'
                        }, ${row.google?.clicks ?? 0} clicks · ${row.ai.citations} AI citations`,
                      })),
                      total: googleVsAi.pages.length,
                    }
                  : {};
  useChatPageContext(
    brand
      ? {
          pageName: tBrandVisibility('pageName.citations'),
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
              label: filters.platform
                ? (availablePlatforms.find((p) => p.value === filters.platform)?.label ??
                  getGroupedPlatformLabel(filters.platform))
                : tCommon('allPlatforms'),
              value: filters.platform,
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
            ...(filters.prompt && promptText
              ? [{ key: 'prompt', label: promptText, value: filters.prompt }]
              : []),
            { key: 'sources', label: scopeLabel, value: filters.sourceScope },
          ],
          suggestions: [
            ...(topSource && topSource.totalCitations > 0
              ? [tChat('citedMost', { domain: topSource.domain })]
              : []),
            tChat('citeRivals'),
            tChat('actions'),
          ],
          referenceables: [{ type: 'table', id: 'citations-sources', label: t('sourcesTitle') }],
          view: view === 'summary' ? { tab: view } : { tab: sourceTab, ...tabRows },
        }
      : null,
  );

  // The open tab has nothing read to export or save as a picture yet.
  const sourceUnread =
    isLoading ||
    ((sourceTab === 'domains' || sourceTab === 'urls') && (loadFailed || !data)) ||
    (sourceTab === 'gaps' && (gapsLoading || gapsFailed || !gaps)) ||
    (sourceTab === 'outreach' && (outreachLoading || outreachFailed || !outreach)) ||
    (sourceTab === 'youtube' && (youtubeLoading || youtubeFailed || !youtube)) ||
    (sourceTab === 'social' && (socialLoading || socialFailed || !social)) ||
    (sourceTab === 'decay' && !decay) ||
    (sourceTab === 'googleVsAi' && !googleVsAi?.pages.length);
  const exportDisabled = isExporting || sourceUnread;

  if (!brand) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <Globe className="h-10 w-10 text-muted-foreground/40 mb-3" />
        <h2 className="text-lg font-semibold">{t('noBrandTitle')}</h2>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">{t('noBrandDescription')}</p>
      </div>
    );
  }

  // The Sources card's picture: only of a tab that has rows to show.
  const sourceRows =
    sourceTab === 'decay'
      ? decay?.pages.length
      : sourceTab === 'gaps' && gapView === 'byCompetitor'
        ? gaps?.byCompetitor[gapCompetitorId]?.length
        : sourceTab === 'youtube' && youtubeView === 'pages'
          ? youtubePages.length
          : tabRows.total;
  const sourcesShown = !sourceUnread && (sourceRows ?? 0) > 0;
  const imageRange = rangeChipLabel(
    filters.datePreset,
    {
      from: filters.dateFrom && formatWindowBound(filters.dateFrom, locale),
      to: filters.dateTo && formatWindowBound(filters.dateTo, locale),
    },
    (key, values) => tChatRange(key, values),
  );
  // What the tab's own picker or period says beside the page's range: the
  // competitor, the social channel, Search Console's last 28 days.
  const channel = socialChannels.find((c) => c.id === socialView.channel) ?? socialChannels[0];
  const sourcePick =
    sourceTab === 'gaps' && gapView === 'byCompetitor'
      ? gaps?.competitors.find((c) => c.id === gapCompetitorId)?.name
      : sourceTab === 'social' && socialView.view === 'posts' && channel
        ? channel.id === OTHER_CHANNEL
          ? t('page.social.otherCommunities')
          : (channelName(channel.id) ?? channel.id)
        : null;
  const sourceRange =
    sourceTab === 'googleVsAi' && googleVsAi?.window
      ? `${formatWindowBound(googleVsAi.window.dayFrom, locale)} – ${formatWindowBound(googleVsAi.window.dayTo, locale)}`
      : [sourcePick, imageRange].filter(Boolean).join(' · ');

  return (
    <CardImageScope range={imageRange} stale={isRefetching}>
      <div className="space-y-6">
        {/* This tab's Export CSV, an icon named on hover in the shared header
          beside Reports. */}
        <TabHeaderActions>
          <GoogleSheetsExport
            key={brand.id}
            brandId={brand.id}
            view="citations"
            table={exportTable}
            disabled={exportDisabled}
          />
          <HeaderIconAction label={tCommon('exportCsv')}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={tCommon('exportCsv')}
              aria-busy={isExporting || undefined}
              className="text-muted-foreground"
              onClick={handleExportCsv}
              disabled={exportDisabled}
            >
              {isExporting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
            </Button>
          </HeaderIconAction>
        </TabHeaderActions>

        <Tabs value={view} onValueChange={(v) => setView(v as CitationsView)}>
          <TabsList variant="sub" aria-label={t('tabs.label')}>
            {CITATIONS_VIEWS.map((id) => (
              <TabsTrigger key={id} value={id}>
                {t(`tabs.${id}`)}
              </TabsTrigger>
            ))}
          </TabsList>

          <div className="mt-4 space-y-6">
            <CitationsFilterBar
              filters={filters}
              onChange={(patch) => setFilters((f) => ({ ...f, ...patch }))}
              topics={topics}
              prompts={prompts}
              platforms={platformChoices}
              regions={availableRegions}
            />

            {/* Until the first read is back the tab is loading, never empty. A
          failed read says so, with Retry: not "—" cards over "(0)" tabs, nor
          the last filters' figures under the new ones. */}
            {isLoading && data === null ? (
              <CitationsSkeleton bars={false} view={view} />
            ) : loadFailed || data === null ? (
              <ReadError title={tBrandVisibility('readError.citations')} onRetry={retry} />
            ) : (
              <div className="relative">
                {isRefetching && (
                  <div className="absolute inset-0 z-10 flex items-start justify-center rounded-lg bg-background/50 pt-32">
                    <div className="flex items-center rounded-md border bg-background p-2.5 shadow-sm">
                      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                    </div>
                  </div>
                )}
                <div className={cn('space-y-6', isRefetching && 'opacity-60')}>
                  {/* No citation in the period while a run brings answers in: the
                zeros under it are on their way, not the brand's figures. */}
                  {arriving && totals && totals.citations === 0 && <AnswersArrivingNote />}
                  {totals && (
                    <CitationsSummaryLine
                      citations={citationsInScope}
                      allCitations={totals.citations}
                      results={totals.results}
                      domains={domainsInScope}
                      topSource={topInScope}
                    />
                  )}
                  <TabsContent value="summary" className="space-y-6">
                    <CardImageRow
                      card="citation-figures"
                      className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
                    >
                      {kpis.map((k) => (
                        <KpiCard key={k.title} {...k} />
                      ))}
                    </CardImageRow>

                    {totals && totals.citations > 0 && (
                      <SourceClassesCard
                        shares={shownShares}
                        pending={!isRefetching && classesPending}
                        failed={gapsFailed}
                        onRetry={() => setGapsAttempt((n) => n + 1)}
                        selected={classFilter}
                        onSelect={pickClass}
                        trend={shownTrend}
                      />
                    )}

                    {markets.length > 0 && <MarketUgcCard markets={markets} />}
                  </TabsContent>

                  <TabsContent value="sources">
                    <Card>
                      <CardHeader>
                        <div className="flex items-center gap-1">
                          <CardTitle className="text-base">{t('sourcesTitle')}</CardTitle>
                          <AskAboutThis
                            reference={{
                              type: 'table',
                              id: 'citations-sources',
                              label: t('sourcesTitle'),
                            }}
                          />
                          {sourcesShown && (
                            <CardImage
                              card="citation-sources"
                              range={sourceRange}
                              className="ms-auto"
                            />
                          )}
                        </div>
                      </CardHeader>
                      <CardContent>
                        {/* Only Domains and URLs are scoped by it — Competitor Gaps,
                  the Outreach list and Source Types read the same data
                  whatever it says — so it appears with those two rather than
                  standing over all five claiming to narrow them. */}
                        {(sourceTab === 'domains' || sourceTab === 'urls') && (
                          <div className="mb-4 flex flex-wrap items-center gap-3">
                            <SourceScopeFilter
                              value={filters.sourceScope}
                              onChange={(sourceScope) => {
                                // A class picked before is seldom in the new scope, and its chip
                                // is hidden on URLs: Domains would count none with no reason.
                                setClassFilter(null);
                                setFilters((f) => ({ ...f, sourceScope }));
                              }}
                            />
                            {sourceTab === 'domains' && classFilter && (
                              <Button
                                variant="secondary"
                                size="sm"
                                data-class-filter={classFilter}
                                className="h-9 gap-1.5"
                                aria-label={t('classes.clear', {
                                  name: t(`classes.names.${classFilter}`),
                                })}
                                onClick={() => setClassFilter(null)}
                              >
                                {t('classes.showing', { name: t(`classes.names.${classFilter}`) })}
                                <X className="h-3.5 w-3.5" aria-hidden />
                              </Button>
                            )}
                            <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
                              <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                              <Input
                                type="search"
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                placeholder={t('page.searchPlaceholder')}
                                aria-label={t('page.searchPlaceholder')}
                                className="h-9 ps-9 text-sm"
                              />
                            </div>
                          </div>
                        )}
                        <Tabs
                          value={sourceTab}
                          onValueChange={(v) => openSourceTab(v as SourceTab)}
                        >
                          {/* The tabs wrap onto a second line on a narrow card rather
                      than run past its edge, where Social was cut and Decay
                      hidden (owner, 24 Dec 2026). */}
                          <TabsList
                            data-slot="source-tabs"
                            className="max-w-full flex-wrap justify-start group-data-horizontal/tabs:h-auto *:h-[25px] *:flex-none"
                          >
                            <TabsTrigger value="domains">
                              {/* The scope's domains, as the table lists them; All counts every one. */}
                              {t('tabDomains')} ({filteredDomainRows.length})
                            </TabsTrigger>
                            <TabsTrigger value="urls">
                              {/* All of them, or under a search the matches among those listed. */}
                              {t('tabUrls')} (
                              {needle ? filteredUrlRows.length : (data?.totals.urls ?? 0)})
                            </TabsTrigger>
                            <TabsTrigger value="gaps">{t('page.tabGaps')}</TabsTrigger>
                            <TabsTrigger value="outreach">{t('page.tabOutreach')}</TabsTrigger>
                            <TabsTrigger value="youtube">{t('page.tabYoutube')}</TabsTrigger>
                            <TabsTrigger value="social">{t('page.tabSocial')}</TabsTrigger>
                            <TabsTrigger value="decay">{t('decay.tab')}</TabsTrigger>
                            <TabsTrigger value="googleVsAi">{t('googleVsAi.tab')}</TabsTrigger>
                          </TabsList>
                          {/* keepMounted: data is already in memory, so mount these panels
                    once and make switching a pure CSS visibility toggle (#299).
                    Competitor Gaps mounts when opened; its rows are read with
                    the overview, for Source classes. */}
                          <TabsContent value="domains" keepMounted className="mt-4">
                            {needle && filteredDomainRows.length === 0 ? (
                              <NoSearchMatch query={query.trim()} onClear={() => setQuery('')} />
                            ) : (
                              <DomainsTable
                                rows={filteredDomainRows}
                                brandId={activeBrandId ?? ''}
                                onAdded={loadData}
                                page={domainPager.page}
                                onPage={domainPager.setPage}
                                filters={filters}
                                onResetFilters={() =>
                                  setFilters({
                                    ...DEFAULT_FILTERS,
                                    datePreset: 'all',
                                    sourceScope: 'all',
                                  })
                                }
                                hasAnyCitations={hasAnyCitations}
                                loadFailed={checkFailed}
                                onRetry={retry}
                              />
                            )}
                          </TabsContent>
                          <TabsContent value="urls" keepMounted className="mt-4">
                            {needle && filteredUrlRows.length === 0 ? (
                              <NoSearchMatch query={query.trim()} onClear={() => setQuery('')} />
                            ) : (
                              <UrlsTable
                                rows={filteredUrlRows}
                                allRows={needle ? filteredUrlRows.length : (data?.totals.urls ?? 0)}
                                citations={
                                  needle
                                    ? filteredUrlRows.reduce((n, r) => n + r.totalCitations, 0)
                                    : citationsInScope
                                }
                                page={urlPager.page}
                                onPage={urlPager.setPage}
                                filters={filters}
                                onResetFilters={() =>
                                  setFilters({
                                    ...DEFAULT_FILTERS,
                                    datePreset: 'all',
                                    sourceScope: 'all',
                                  })
                                }
                                hasAnyCitations={hasAnyCitations}
                                loadFailed={checkFailed}
                                onRetry={retry}
                              />
                            )}
                          </TabsContent>
                          <TabsContent value="gaps" className="mt-4">
                            <CompetitorGapsTab
                              loading={gapsLoading}
                              gaps={gaps}
                              view={gapView}
                              onViewChange={setGapView}
                              competitorId={gapCompetitorId}
                              onSelect={setPickedCompetitor}
                              failed={gapsFailed}
                              onRetry={() => setGapsAttempt((n) => n + 1)}
                            />
                          </TabsContent>
                          <TabsContent value="outreach" className="mt-4">
                            <OutreachListTab
                              loading={outreachLoading}
                              outreach={outreach}
                              failed={outreachFailed}
                              onRetry={() => setOutreachAttempt((n) => n + 1)}
                              page={outreachPager.page}
                              totalPages={outreachPager.totalPages}
                              start={outreachPager.start}
                              end={outreachPager.end}
                              onPage={outreachPager.setPage}
                            />
                          </TabsContent>
                          <TabsContent value="youtube" className="mt-4">
                            <YoutubeTab
                              brandId={activeBrandId ?? ''}
                              filters={gapFilters}
                              loading={youtubeLoading}
                              youtube={youtube}
                              videos={youtubeVideos}
                              pages={youtubePages}
                              allVideos={youtubeOwned?.videos ?? []}
                              own={youtubeOwnState}
                              onOwnChange={(state) =>
                                activeBrandId && setYoutubeOwn({ brandId: activeBrandId, state })
                              }
                              side={youtubeSideView}
                              onSideChange={setYoutubeSideView}
                              failed={youtubeFailed}
                              onRetry={() => setYoutubeAttempt((n) => n + 1)}
                              view={youtubeView}
                              onViewChange={setYoutubeView}
                              page={youtubePager.page}
                              totalPages={youtubePager.totalPages}
                              start={youtubePager.start}
                              end={youtubePager.end}
                              onPage={youtubePager.setPage}
                            />
                          </TabsContent>
                          <TabsContent value="social" className="mt-4">
                            <SocialTab
                              brandId={activeBrandId ?? ''}
                              filters={gapFilters}
                              loading={socialLoading}
                              social={social}
                              failed={socialFailed}
                              onRetry={() => setSocialAttempt((n) => n + 1)}
                              channels={socialChannels}
                              totalCitations={totals?.citations ?? 0}
                              state={socialView}
                              onState={setSocialView}
                              onOpenYoutube={() => openSourceTab('youtube')}
                              brandName={brand.name}
                              brandNames={[brand.name, ...(brand.aliases ?? [])]}
                            />
                          </TabsContent>
                          <TabsContent value="decay" className="mt-4">
                            <DecayTab
                              brandId={activeBrandId ?? ''}
                              filters={gapFilters}
                              onLoaded={setDecay}
                              onOpenPage={setDecayPage}
                            />
                            <DecayDrawer
                              brandId={activeBrandId ?? ''}
                              filters={gapFilters}
                              page={decayPage}
                              onClose={() => setDecayPage(null)}
                            />
                          </TabsContent>
                          <TabsContent value="googleVsAi" className="mt-4">
                            <GoogleVsAiTab
                              brandId={activeBrandId ?? ''}
                              filters={gapFilters}
                              onLoaded={setGoogleVsAi}
                            />
                          </TabsContent>
                        </Tabs>
                      </CardContent>
                    </Card>
                  </TabsContent>
                </div>
              </div>
            )}
          </div>
        </Tabs>
      </div>
    </CardImageScope>
  );
}
