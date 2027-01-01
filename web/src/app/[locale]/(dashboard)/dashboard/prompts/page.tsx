'use client';

import {
  Fragment,
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
  type CSSProperties,
} from 'react';
import { useFormatter, useLocale, useNow, useTranslations } from 'next-intl';
import { useFailureToast } from '@/hooks/use-failure-toast';
import { useServerErrorText } from '@/hooks/use-server-error';
import { useElementHeight } from '@/hooks/use-element-height';
import { useStuck } from '@/hooks/use-stuck';
import { useSearchParams } from 'next/navigation';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { noteExport } from '@/lib/activity-log/note-transfer';
import { PROMPTS_BASE, sectionFor, sectionFromPath } from '@/lib/prompts-routes';
import dynamic from 'next/dynamic';
import { Skeleton } from '@/components/ui/skeleton';

import { QueryFanoutTab } from './_fanout-tab';
// The Topics tab loads as its own chunk, only when it is shown, so it
// adds nothing to the other tabs' first load.
const TopicsTab = dynamic(() => import('./_topics-tab').then((m) => m.TopicsTab), {
  ssr: false,
  loading: () => <Skeleton className="h-64 w-full" />,
});
import {
  PromptUsageCards,
  countByStatus,
  locationQuotaFromUsage,
  locationsWarning,
  planEnded,
  planUsageHref,
  promptStatus,
  usePromptUsage,
  type PromptStatus,
  type PromptStatusFilter,
} from './_usage-cards';
import {
  LocationFilter,
  LocationsWarningLine,
  PlanEndedLine,
  PromptsExportButton,
  PromptsMoreMenu,
  PromptsTabs,
  usePromptListCounts,
} from './_prompts-header';
import { CardImage, CardImageScope } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CollapsedSearch } from '@/components/ui/collapsed-search';
import { FocusModeButton } from '@/components/prompts/focus-mode-button';
import { useFocusWide, useTableFocus } from '@/lib/prompts/table-focus';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { CompetitionBars } from '@/components/ui/competition-bars';
import { WORK_STATUS_ORDER, WorkStatusBadge } from '@/components/prompts/work-status';
import {
  AIProviderAvatar,
  getAIProviderDisplayName,
  resolveAIProvider,
  type AIProviderKey,
} from '@/components/ai-provider-avatar';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { PromptBoard } from '@/components/prompts/prompt-board';
import { PROMPT_LAYOUTS, type PromptLayout } from '@/lib/prompt-board';
import {
  FileUp,
  Library,
  MapPin,
  MessageSquarePlus,
  SquareKanban,
  Table2,
  type LucideIcon,
} from 'lucide-react';

/** Each view's icon on the Table · Locations · Board switch. */
const LAYOUT_ICONS: Record<PromptLayout, LucideIcon> = {
  table: Table2,
  locations: MapPin,
  board: SquareKanban,
};

/** The ways to add prompts in the Add prompt window, each with its icon. */
const ADD_MODES = [
  { value: 'single', icon: MessageSquarePlus },
  { value: 'bulk', icon: FileUp },
  { value: 'library', icon: Library },
] as const;
import { BulkImportPrompts } from '@/components/prompts/bulk-import-prompts';
import { LibraryImportPrompts } from '@/components/prompts/library-import-prompts';
import { createPromptSimilarityIndex } from '@/lib/prompt-similarity';
import { AddTopicLink, TopicFirstNotice } from '@/components/prompts/topic-first';
import { isNoTopics } from '@/lib/topics-required';
import { promptKey } from '@/lib/prompt-import';
import { ExtensionSlot } from '@/components/extensions/extension-slot';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { setPromptWorkStatus, type PromptWorkStatus } from '@/lib/actions/prompt-workflow';
import {
  TrendingUp,
  AlertCircle,
  BarChart3,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  X,
  ArrowUp,
  ArrowDown,
  MoreHorizontal,
  Pause,
  Repeat,
  Play,
  Lightbulb,
  FilePlus,
  FileText,
  RotateCw,
  FolderInput,
  MessageSquareText,
  Sparkles,
  Check,
  ListChecks,
} from 'lucide-react';
import { NewContentDialog, type DialogPreset } from '@/components/content/new-content-dialog';
import { getDraftForPrompt } from '@/lib/actions/content-drafts';
import { contentEditorPath } from '@/lib/content/drafts';
import { siteTypeOf } from '@/lib/content/page-types';
import { GOLD_BUTTON } from '@/components/ui/selected';
import { cn } from '@/lib/utils';
import { forgetReads, peekRead, readKey, rememberRead } from '@/lib/read-cache';
import { pausedRangePreset } from '@/lib/brand-freshness';
import { useBrandFreshness } from '@/components/providers/brand-freshness-provider';
import { rangePresetPhrase } from '@/lib/date-range-labels';
import {
  opensPositionsPanel,
  positionCellKind,
  type PlatformDot,
  type PlatformDotState,
  type PromptPositionCell,
} from '@/lib/prompt-position-summary';
import { useBrandStore } from '@/stores/use-brand-store';
import { FIRST_RUN_ROWS_POLL_MS, onFirstRunFinished, useFirstRun } from '@/hooks/use-first-run';
import { AddChoice } from '@/components/prompts/add-choice';
import { FirstResultsLine } from '@/components/prompts/first-results-line';
import { countRivalLeads, type RivalLead } from '@/lib/rival-leads';
import { unsteadyByPrompt, type UnsteadyPrompts } from '@/lib/unsteady-prompts';
import { getFirstResults } from '@/lib/actions/first-results';
import {
  FIRST_RESULTS_POLL_MS,
  fixFirst,
  inFirstDays,
  rangeAnswers,
  type FirstResults,
  type PromptLeader,
} from '@/lib/first-results';
import { useJustIn } from '@/hooks/use-just-in';
import { useRangeRivals } from '@/hooks/use-range-rivals';
import { useRunProgress } from '@/hooks/use-run-progress';
import { fillDone, fillProgress, platformFill } from '@/lib/first-run-fill';
import { FirstRunEmptyState } from '@/components/first-run/first-run-empty-state';
import { TodayRunStrip } from '@/components/first-run/today-run-strip';
import { AskAboutThis } from '@/components/chat/panel/ask-about-this';
import { useChatPageContext } from '@/components/chat/panel/chat-panel-context';
import { rangeChipLabel } from '@/lib/chat/page-context';
import { formatWindowBound } from '../(brand-visibility)/insights/kpi-format';
import { viewRows, type ChatPageView } from '@/lib/chat/page-view';
import { getVolumeAnalysisStatus, type VolumeAnalysisStatus } from '@/lib/actions/volumes';
import {
  deletePrompt,
  deletePrompts,
  importPrompts,
  setPromptActive,
  setPromptsActive,
  updatePrompt,
  type LocationQuota,
} from '@/lib/actions/prompt';
import type { CitationPositionSummary } from '@/lib/citation-position';
import { platformLabel } from '@/config/platform-labels';
import {
  readPromptCitationPositions,
  readPromptOrigins,
  readPromptMoves,
  readRivalLeads,
  readPromptPlatformFigures,
  readPromptsPageData,
  readPromptVolumes,
  readPromptVolumeStatus,
  SERVER_PAGING_OVER,
  VOLUME_READ_RETRIES,
} from '@/lib/prompts-reads';
import {
  needsVolumes,
  type PromptRosterSummary,
  type PromptTableQuery,
} from '@/lib/prompt-table-page';
import {
  expectsServerPaging,
  rememberServerPaging,
  tableQueryKey,
  useServerMatching,
  useServerPromptTexts,
  useServerTablePage,
  type Query as ServerTableQuery,
  type ServerTableSource,
} from './_server-table';
import { Checkbox } from '@/components/ui/checkbox';
import { useUserRole } from '@/hooks/use-user-role';
import { useWaitingForSpotToast } from '@/components/prompts/waiting-for-spot';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { isNoPlan } from '@/lib/billing/no-plan';
import {
  MODEL_GROUPS,
  ALL_MODELS,
  PROMPT_SCRAPER_GROUPS,
  PROMPT_SCRAPERS,
  PROMPT_RANGE_PRESETS,
  DEFAULT_PROMPT_RANGE_PRESET,
  isPromptRangePreset,
  resolvePromptRange,
  type PromptRangePreset,
} from '@/config/prompt-options';
import { DateRangeFilter } from '@/components/filters/date-range-filter';
// Through /api/visibility/read, as the Visibility tabs read it: a fetch, beside the table's.
import { getBrandFilterOptions } from '@/lib/visibility-reads';
import { formatRegionDisplay, regionLabel } from '@/lib/region';
import { SuggestionsTab } from './_suggestions-tab';
import { brandLocation, useAllowedEngines } from './_prompt-defaults';
import { TrackNowLine, askedAtOnce, useTrackNow, DailyRunLine } from './_track-now';
import { getPromptUsage, isPromptLimitReached } from '@/lib/prompt-usage';
import { getTopics } from '@/lib/actions/topic';
import type { PromptVisibilitySummary } from '@/lib/actions/tracking';
import type { PromptVolume, Prompt, Topic } from '@/types';
import { toast } from 'sonner';
import { useTrashUndo } from '@/hooks/use-trash-undo';
import {
  getContentUsage,
  getGenerationJobStatus,
  getOpenSuggestionForPrompt,
  suggestContentForPrompt,
} from '@/lib/actions/content';
import { hasContentQuota, type ContentUsage } from '@/lib/content-usage';
import { suggestForPrompt } from '@/lib/content-job';
import {
  allSelected,
  bulkSuggestBlock,
  bulkSuggestSummary,
  deleteInBatches,
  PROMPT_DELETE_BATCH,
  runInTurn,
  toggleAll,
} from '@/lib/prompt-bulk-actions';
import { GoogleSheetsExport, type ExportTable } from '@/components/google-sheets-export';
import { toCsv } from '@/lib/csv';
import { formatRelative } from '@/lib/format-relative';
import { frictionFlow } from '@/lib/friction-events';
import {
  firstSortDir,
  isAllPromptsSortKey,
  type AllPromptsSortKey,
  type SortDir,
} from './prompt-sort';
import { BulkActionBar } from './_bulk-action-bar';
import { resumeQuota } from './_resume-quota';
import { FilterOverflow } from './_filter-overflow';
import { TagFilter } from './_tag-filter';
import { PlatformFilter } from './_platform-filter';
import { SourceCell, usePromptOriginText } from './_source-cell';
import { RivalFilter, type PickedRival } from './_rival-filter';
import { SourceFilter } from './_source-filter';
import {
  countOrigins,
  originPrompts,
  type PromptOriginId,
  type PromptOrigins,
} from '@/lib/prompt-origin';
import { AddColumnButton, ColumnsPanel, type NamedColumns } from './_columns-panel';
import { FilterText, filterTriggerClass } from './_filter-trigger';
import { VisibilityChange } from './_visibility-change';
import { VisibilityScore } from './_visibility-score';
import { PlanLimitButtons, PlanUpgradeButton } from './_plan-limit-buttons';
import { PromptLimitDialog } from './_prompt-limit-dialog';
import { ImprovingLink, useImprovingPrompts } from './_improving-link';
import { WaitingBanner, oldestWaiting } from './_waiting-banner';
import {
  LocationMatrix,
  LocationPending,
  clearLocationMatrixCache,
  loadLocationMatrix,
} from './_location-matrix';
import { AddLocationsDialog, type AddLocationsPreset } from './_add-locations-dialog';
import { FindReplaceDialog } from './_find-replace-dialog';
import { ChangeTopicDialog } from './_change-topic-dialog';
import { BulkTagsDialog, type BulkTagsPreset } from './_bulk-tags-dialog';
import { WhileOpen } from '@/components/ui/while-open';
import { WindowedTableBody } from '@/components/ui/windowed-table-body';
import { PromptsTableLoading } from './_table-loading';
import { TableWidths, useTableWidths } from './_table-widths';
import type { RunProgress } from '@/lib/run-progress';
import { TODAY_COLUMN, TodayCell } from './_today-cell';
import { UnsteadyLabel } from './_unsteady-label';
import { FrequencyDialog } from './_frequency-dialog';
import { weeklyDayDate } from '@/lib/weekly-tracking';
import { BulkPlatformsDialog, type BulkPlatformsPreset } from './_bulk-platforms-dialog';
import type { SlotMeter } from '@/lib/prompt-usage-summary';
import type { PromptTableViews } from '@/lib/actions/prompt-table-views';
import { useReadyViews, type ReadyViewsState } from '@/components/saved-views/use-ready-views';
import { SavedViewLine, type SaveProps } from '@/components/saved-views/saved-view-line';
import { SavedViewsMenu } from '@/components/saved-views/saved-views-menu';
import { useSavedViews } from '@/components/saved-views/use-saved-views';
import {
  EMPTY_PROMPT_VIEW,
  promptViewFilters,
  promptViewState,
  withoutGone,
  type PromptViewState,
  READY_PROMPT_VIEWS,
  READY_VIEW_IDS,
  readyViewState,
  type ReadyPromptView,
} from '@/lib/prompt-saved-views';
import { sameFilters, type SavedView } from '@/lib/saved-views';
import type { ImprovingAction } from '@/lib/improve-outcome';
import {
  effectiveView,
  parseLocationColumn,
  pendingColumn,
  readColumnsView,
  sameView,
  visibleColumns,
  type PromptColumnId,
  type PromptColumnsView,
} from '@/lib/prompt-table-columns';
import { stageOfIntent } from '@/lib/funnel-stages';
import { moveSets, movesPeriodForDays, type PromptMoves } from '@/lib/prompt-moves';
import type { LostPeriod } from '@/lib/lost-prompts';
import {
  PERFORMANCE_FILTERS,
  activeSortOf,
  countPerformance,
  isBehind,
  isLatenessOrder,
  isMoveFilter,
  orderPrompts,
  performanceFilterOf,
  performancePrompts,
  searchPrompts,
  stagePrompts,
  tagOptionsOf,
  type PerformanceFilter,
  type FrequencyFilter,
} from '@/lib/prompt-table';
import { STAGE_FILTERS, stageSummaries, type StageFilter } from '@/lib/prompt-stage-filter';
import {
  countPlatforms,
  includedPlatformsOf,
  platformFigures,
  platformFilterLabel,
  platformFilterOf,
  platformOptions,
  platformPrompts,
  type PlatformFigureRows,
} from '@/lib/prompt-platform-filter';
import {
  awaitsFirstAnswers,
  matrixLocations,
  metricValue,
  type PromptLocationMatrix,
} from '@/lib/prompt-location-matrix';
import { readUrlChoice, writeUrlParams } from '@/lib/url-state';
import { promptsTableState } from './table-state';
import { formatDate, formatNumber, intlLocaleOf } from '@/lib/format';
import { promptDemandDetails, type PromptDemandDetail } from '@/lib/prompt-demand-level';
import { usePagination, usePageSize, TablePager } from '@/components/table-pager';
import { PromptPositionsSheet } from '@/components/prompts/prompt-positions-sheet';
import { isRowOwnClick } from '@/lib/row-click';
import { promptAnswersHref } from '@/lib/prompt-answers-link';
import {
  ClampedText,
  ClampedTextPreview,
  ClampedTextTooltip,
  createClampedTextHandle,
  useTextCut,
  type ClampedTextHandle,
} from '@/components/prompts/clamped-text';
import {
  DemandCardTooltip,
  DemandCell,
  createDemandCardHandle,
} from '@/components/prompts/demand-bars';
import {
  panelRangeFromTable,
  parsePositionsRange,
  positionsUrlParams,
  type PositionsRange,
} from '@/lib/positions-range';
import { viewerTimeZone } from '@/lib/time-zone';
import { exportFileName } from '@/lib/white-label/export-name';
import { saveBlob } from '@/lib/download';
import { HeaderWithAiUsage } from '@/components/ai-usage/ai-usage-meter';
import { PromptsInfo } from './_prompts-guide';
import { SEGMENT_ON, SEGMENT_OFF } from '@/components/ui/segmented';
import { ColHead, InfoTip, SortableHead } from './_column-heads';

/**
 * CSV headers. The window-scoped columns carry the selected range in their
 * name (`runs_7d`, `runs_90d`, `runs_24h`, `runs_custom`) rather than a
 * hardcoded `_30d`, so an export taken at a different range can't be misread
 * as 30-day data. At the default range the header row is byte-identical to
 * what it has always been.
 */
const promptExportHeaders = (suffix: string) => [
  'text',
  'topic_id',
  'category',
  'platforms',
  'models',
  'regions',
  'is_active',
  'created_at',
  // High, medium or low (lib/prompt-demand-level.ts): no AI volume number
  // leaves the app (owner, 2026-12-14).
  'demand',
  'intent',
  `ai_visibility_score_${suffix}`,
  `visibility_rate_${suffix}`,
  `visible_runs_${suffix}`,
  `avg_visibility_${suffix}`,
  `total_mentions_${suffix}`,
  `total_citations_${suffix}`,
  `runs_${suffix}`,
  'last_run_at',
  // Citation position (#3646): where the brand's site ranks among the sources.
  `avg_citation_position_${suffix}`,
  // Where the prompt was added from (00751), and what it came from.
  'source',
  'source_detail',
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

const VALID_TABS = ['all', 'topics', 'fanout'] as const;

/** Today's columns: no view of the person's or the brand's (PROMPT-015a). */
const NO_TABLE_VIEWS: PromptTableViews = { mine: null, brand: null };
/** No Improve action tracked for any prompt (PROMPT-008). */
const NO_IMPROVING: Record<string, ImprovingAction> = {};
const NO_PROMPTS: Prompt[] = [];
const NO_TEXTS: string[] = [];
const promptId = (prompt: Prompt) => prompt.id;
const NO_FIGURES: Record<string, PromptVisibilitySummary> = {};
const NO_POSITIONS: Record<string, PromptPositionCell> = {};
/** A large brand's Board shows this many prompts at most; a note says to narrow them. */
const BOARD_SERVER_ROWS = 500;

/**
 * The window a tab opens on. Query Fan-out opens on 7 days: one day of
 * answers holds few searches, and an engine that only some answers search
 * with looks absent in it. A paused brand opens on `pausedRange`, which
 * reaches its last answers.
 */
function defaultRangeFor(tab: string, pausedRange: PromptRangePreset | null): PromptRangePreset {
  return pausedRange ?? (tab === 'fanout' ? '7d' : DEFAULT_PROMPT_RANGE_PRESET);
}
type TabId = (typeof VALID_TABS)[number];

/**
 * Whether a tab reads the Location filter: only All Prompts' table does.
 * Topics and Query Fan-out read every location, so the filter and Chat's
 * location chip are left off there.
 */
function tabUsesLocation(tab: TabId): boolean {
  return tab === 'all';
}

/**
 * A tab's panel, drawn only while its tab is open (the tabs are links:
 * PromptsTabs), in the look TabsContent gave it.
 */
function TabPanel({
  open,
  className,
  children,
}: {
  open: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return open ? <div className={cn('flex-1 text-sm', className)}>{children}</div> : null;
}

const PROMPT_VIEWS = ['tracked', 'suggestions'] as const;
type PromptsView = (typeof PROMPT_VIEWS)[number];

// ─── Sub-components ───────────────────────────────────────────────────────────

/**
 * Shared form body of the Add / Edit prompt dialogs (#460, #484): text input,
 * topic select and the grouped Platform & Models picker with badge chips.
 * Both dialogs must present the same fields — keep them here so the two
 * can't drift apart.
 */
function PromptFormFields({
  text,
  onTextChange,
  onSubmit,
  category,
  onCategoryChange,
  topics,
  scrapers,
  models,
  setScrapers,
  setModels,
  visibleScrapers,
  visibleModels,
  saving,
  autoFocus,
  inputRef,
}: {
  text: string;
  onTextChange: (value: string) => void;
  onSubmit: () => void;
  category: string;
  onCategoryChange: (value: string) => void;
  topics: Topic[];
  scrapers: string[];
  models: string[];
  setScrapers: React.Dispatch<React.SetStateAction<string[]>>;
  setModels: React.Dispatch<React.SetStateAction<string[]>>;
  visibleScrapers: typeof PROMPT_SCRAPERS;
  visibleModels: typeof ALL_MODELS;
  saving: boolean;
  autoFocus?: boolean;
  /** The prompt field, for a dialog that puts the cursor back in it. */
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  const t = useTranslations('prompts.form');
  const tSuggestions = useTranslations('prompts.suggestions');
  return (
    <>
      <Input
        ref={inputRef}
        autoFocus={autoFocus}
        placeholder={t('placeholder')}
        value={text}
        onChange={(e) => onTextChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onSubmit();
        }}
        disabled={saving}
      />

      {/* Topic */}
      <div>
        <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
          {tSuggestions('topic')}
        </label>
        {topics.length > 0 ? (
          <Select value={category || null} onValueChange={(v) => v && onCategoryChange(String(v))}>
            <SelectTrigger className="w-full" aria-label={tSuggestions('topic')}>
              <SelectValue placeholder={tSuggestions('selectTopic')} />
            </SelectTrigger>
            <SelectContent>
              {topics.map((topic) => (
                <SelectItem key={topic.id} value={topic.name}>
                  {topic.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <p className="text-xs text-muted-foreground py-2">{t('noTopics')}</p>
        )}
      </div>

      {/* Platform & Models — combined select, same as brands/[id]/prompts */}
      <div>
        <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
          {tSuggestions('platformsAndModels')}
        </label>
        <Select
          value="__placeholder__"
          onValueChange={(v) => {
            if (!v || v === '__placeholder__') return;
            const id = String(v);
            if (visibleModels.some((m) => m.id === id) && !models.includes(id)) {
              setModels((prev) => [...prev, id]);
            } else if (visibleScrapers.some((s) => s.id === id) && !scrapers.includes(id)) {
              setScrapers((prev) => [...prev, id]);
            }
          }}
        >
          <SelectTrigger
            className="w-full"
            aria-label={tSuggestions('platformsAndModels')}
            data-guide="prompt-platforms"
          >
            <span className="truncate text-muted-foreground">
              {models.length + scrapers.length > 0
                ? tSuggestions('selectedCount', { count: models.length + scrapers.length })
                : tSuggestions('selectPlatformsAndModels')}
            </span>
          </SelectTrigger>
          <SelectContent>
            {PROMPT_SCRAPER_GROUPS.map((group) => {
              const groupScrapers = group.scrapers.filter((s) =>
                visibleScrapers.some((vs) => vs.id === s.id),
              );
              if (groupScrapers.length === 0) return null;
              return (
                <div key={group.provider}>
                  <div className="px-2 py-1.5 text-xs font-semibold text-muted-foreground">
                    {t('scraperGroup', { provider: group.provider })}
                  </div>
                  {groupScrapers.map((s) => (
                    <SelectItem key={s.id} value={s.id} disabled={scrapers.includes(s.id)}>
                      <div>
                        <div>{s.label}</div>
                        <div className="text-[10px] text-muted-foreground font-mono">{s.id}</div>
                      </div>
                    </SelectItem>
                  ))}
                </div>
              );
            })}
            {MODEL_GROUPS.map((group) => {
              const groupModels = group.models.filter((m) =>
                visibleModels.some((vm) => vm.id === m.id),
              );
              if (groupModels.length === 0) return null;
              return (
                <div key={group.provider}>
                  <div className="px-2 py-1.5 text-xs font-semibold text-muted-foreground">
                    {t('apiGroup', { provider: group.provider })}
                  </div>
                  {groupModels.map((m) => (
                    <SelectItem key={m.id} value={m.id} disabled={models.includes(m.id)}>
                      <div>
                        <div>{m.label}</div>
                        <div className="text-[10px] text-muted-foreground font-mono">{m.id}</div>
                      </div>
                    </SelectItem>
                  ))}
                </div>
              );
            })}
          </SelectContent>
        </Select>
        {(models.length > 0 || scrapers.length > 0) && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {scrapers.map((id) => {
              const s = PROMPT_SCRAPERS.find((as_) => as_.id === id);
              return (
                <Badge key={id} variant="outline" className="gap-1 text-xs">
                  {s?.label ?? id}
                  <button
                    type="button"
                    aria-label={t('removePlatform', { name: s?.label ?? id })}
                    onClick={() => setScrapers((p) => p.filter((i) => i !== id))}
                  >
                    <X className="h-3 w-3" aria-hidden />
                  </button>
                </Badge>
              );
            })}
            {models.map((id) => {
              const m = ALL_MODELS.find((am) => am.id === id);
              return (
                <Badge key={id} variant="secondary" className="gap-1 text-xs">
                  {m?.label ?? id}
                  <button
                    type="button"
                    aria-label={t('removePlatform', { name: m?.label ?? id })}
                    onClick={() => setModels((p) => p.filter((i) => i !== id))}
                  >
                    <X className="h-3 w-3" aria-hidden />
                  </button>
                </Badge>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}

// ─── Tracked prompt limit (PROMPT-009) ────────────────────────────────────────

/** prompt_add: from Add prompt's opening to prompts added. */
const PROMPT_ADD = frictionFlow('prompt_add');

/**
 * Quick-add dialog for the active brand (#460). Same mechanism as the Add
 * Prompt card on brands/[id]/prompts: topic select + the grouped
 * Platform & Models picker (plan-filtered, shopping hidden unless the brand
 * opted in), all allowed engines selected by default. Plan-limit and other
 * user-facing failures come back as a value and render inside the dialog
 * instead of the masked production digest (#427).
 */
function AddPromptDialog({
  brandId,
  brandName,
  shoppingEnabled,
  locationQuota,
  existingTexts,
  defaultRegion,
  open,
  startOnBulk,
  onClose,
  onAdded,
  onAddTopic,
}: {
  brandId: string;
  /** The brand's name, which fills a library prompt's {brand}. */
  brandName: string;
  shoppingEnabled: boolean;
  /** Texts the brand already tracks, for Bulk import's duplicate check. */
  existingTexts: string[];
  /** The brand's location, for Bulk import rows that name none. */
  defaultRegion: string;
  /** When the plan limit is already reached, the dialog explains it instead of the form. */
  locationQuota: LocationQuota | null;
  open: boolean;
  /** Opens on Bulk import: for someone who comes with a list. */
  startOnBulk?: boolean;
  onClose: () => void;
  onAdded: () => void;
  /** "Add a topic" on a brand without one: the page's Topics tab, with Add Topic open. */
  onAddTopic: () => void;
}) {
  const planFull =
    !!locationQuota &&
    isPromptLimitReached(getPromptUsage(locationQuota.used, locationQuota.maxPrompts));
  // A full plan keeps the form; what is added waits for a spot.
  const showWaiting = useWaitingForSpotToast();
  const tWaiting = useTranslations('prompts.waiting');
  const { allowedScraperIds, allowedModelIds, visibleScrapers, visibleModels } =
    useAllowedEngines(shoppingEnabled);
  const tCommon = useTranslations('common');
  const t = useTranslations('prompts.addDialog');
  const serverError = useServerErrorText();

  const [text, setText] = useState('');
  const [category, setCategory] = useState('');
  const [scrapers, setScrapers] = useState<string[]>([]);
  const [models, setModels] = useState<string[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  // The brand has no topic yet: the dialog asks for one instead of the form.
  const [noTopics, setNoTopics] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dismissedNearKey, setDismissedNearKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [mode, setMode] = useState<'single' | 'bulk' | 'library'>('single');
  // Prompts queued with "Add to list", not saved yet: each keeps the topic and
  // engines chosen when it was queued.
  const [staged, setStaged] = useState<
    { key: string; text: string; category: string; platforms: string[]; models: string[] }[]
  >([]);
  // Once a prompt is queued, or saved with the dialog left open, the cursor
  // goes back to the prompt field, ready for the next one; the topic stays as
  // picked. The button pressed is disabled by then (nothing left to add), and
  // focus left on it fell out of the form: the topic select then took two
  // clicks to open.
  const textRef = useRef<HTMLInputElement>(null);
  const [refocusText, setRefocusText] = useState(0);
  useEffect(() => {
    if (refocusText > 0 && !saving) textRef.current?.focus();
  }, [refocusText, saving]);

  // Reset to a fresh form on every open: all allowed engines pre-selected
  // (matching the brand page's defaults) and topics fetched lazily — the
  // dialog must cost zero requests until it is actually opened.
  useEffect(() => {
    if (!open) return;
    PROMPT_ADD.started();
    setText('');
    setError(null);
    setDismissedNearKey(null);
    setNoTopics(false);
    setMode(startOnBulk ? 'bulk' : 'single');
    setStaged([]);
    setScrapers(allowedScraperIds);
    setModels(allowedModelIds);
    let cancelled = false;
    // Read on every open, so a topic added on the Topics tab counts on return.
    getTopics(brandId)
      .then((t) => {
        if (cancelled) return;
        setTopics(t);
        setNoTopics(t.length === 0);
        setCategory((prev) => prev || (t[0]?.name ?? ''));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, brandId]);

  const handleClose = () => {
    if (saving) return;
    onClose();
  };

  const enginesChosen = scrapers.length > 0 || models.length > 0;
  // The brand's prompts are gone through once the dialog is open, not as the
  // page draws: thousands of them held its first rows up.
  const known = open ? existingTexts : NO_TEXTS;
  const takenKeys = useMemo(
    () => new Set([...known, ...staged.map((s) => s.text)].map(promptKey)),
    [known, staged],
  );
  const similarityIndex = useMemo(
    () => createPromptSimilarityIndex([...known, ...staged.map((s) => s.text)]),
    [known, staged],
  );

  /** Queue the typed prompt below the form and clear the field for the next one. */
  const addToList = () => {
    const value = text.trim().replace(/\s+/g, ' ');
    if (!value || !enginesChosen || saving) return;
    if (takenKeys.has(promptKey(value))) {
      setError(t('duplicate'));
      return;
    }
    setStaged((list) => [
      ...list,
      { key: `${Date.now()}-${list.length}`, text: value, category, platforms: scrapers, models },
    ]);
    setText('');
    setError(null);
    setDismissedNearKey(null);
    setRefocusText((n) => n + 1);
  };

  // What a save writes: the list, plus a typed prompt not queued yet.
  const typed = text.trim().replace(/\s+/g, ' ');
  const typedKey = typed ? promptKey(typed) : '';
  const typedCounts = !!typed && enginesChosen && !takenKeys.has(typedKey);
  const typedNearMatch = useMemo(
    () => (typed && !takenKeys.has(typedKey) ? similarityIndex.findMatch(typed) : null),
    [typed, typedKey, takenKeys, similarityIndex],
  );
  const toSave = [
    ...staged,
    ...(typedCounts ? [{ key: 'typed', text: typed, category, platforms: scrapers, models }] : []),
  ];

  /**
   * Save the list in one locked call (the same path as Bulk import, so the
   * plan limit holds the same way), then close. `start`: asked right away.
   */
  const handleSave = async ({ start }: { start: boolean }) => {
    if (toSave.length === 0 || saving) return;
    if (typed && !typedCounts && staged.length === 0) {
      setError(t('duplicate'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await importPrompts(
        brandId,
        toSave.map((s, idx) => ({
          idx,
          text: s.text,
          topic: s.category || null,
          platforms: s.platforms,
          models: s.models,
          regions: [defaultRegion],
        })),
        'manual',
        { start },
      );
      if ('error' in result) {
        PROMPT_ADD.failed(result.code);
        if (isNoTopics(result)) setNoTopics(true);
        else setError(serverError(result, result.error));
        return;
      }
      const added = result.importedIdx.length;
      const skipped = toSave.length - added;
      const waiting = result.waitingIdx?.length ?? 0;
      if (added === 0) {
        PROMPT_ADD.failed('none_added');
        setError(t('noneAdded'));
        return;
      }
      if (!showWaiting('dialog', added - waiting, waiting)) {
        toast.success(
          skipped ? t('addedSkipped', { count: added, skipped }) : t('added', { count: added }),
          { description: result.analysisStarted ? t('analyzingNow') : t('nextRun') },
        );
      }
      PROMPT_ADD.completed();
      setStaged([]);
      setText('');
      setDismissedNearKey(null);
      onClose();
      onAdded();
    } catch {
      PROMPT_ADD.failed();
      setError(t('addFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && handleClose()}>
      <DialogContent
        className={cn(
          'max-h-[85vh] overflow-y-auto',
          mode === 'single' ? 'sm:max-w-lg' : 'sm:max-w-3xl',
        )}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Plus className="h-4 w-4" />
            {t('title')}
          </DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        {noTopics ? (
          <>
            <TopicFirstNotice />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={handleClose}>
                {tCommon('cancel')}
              </Button>
              <AddTopicLink onAddTopic={onAddTopic} />
            </DialogFooter>
          </>
        ) : (
          <Tabs value={mode} onValueChange={(v) => setMode(v as 'single' | 'bulk' | 'library')}>
            {/* Wraps where the three don't fit: a phone, or a longer language. */}
            <TabsList variant="sub" className="h-auto! max-w-full flex-wrap justify-start">
              {ADD_MODES.map(({ value, icon: Icon }) => (
                <TabsTrigger key={value} value={value} className="h-8 px-2.5!">
                  <Icon aria-hidden />
                  {t(value)}
                </TabsTrigger>
              ))}
            </TabsList>
            <TabsContent value="single" className="mt-3 space-y-4">
              {planFull && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                  {tWaiting('full')}
                </p>
              )}
              <div className="space-y-3">
                <PromptFormFields
                  autoFocus
                  inputRef={textRef}
                  text={text}
                  onTextChange={(value) => {
                    setText(value);
                    if (error) setError(null);
                  }}
                  onSubmit={addToList}
                  category={category}
                  onCategoryChange={setCategory}
                  topics={topics}
                  scrapers={scrapers}
                  models={models}
                  setScrapers={setScrapers}
                  setModels={setModels}
                  visibleScrapers={visibleScrapers}
                  visibleModels={visibleModels}
                  saving={saving}
                />

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={addToList}
                  disabled={saving || !text.trim() || !enginesChosen}
                >
                  <Plus className="me-1 h-3.5 w-3.5" />
                  {t('addToList')}
                </Button>

                {error && <p className="text-xs text-red-500">{error}</p>}

                {typedNearMatch && dismissedNearKey !== typedKey && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                    <span className="min-w-0 flex-1 break-words">
                      {t('similar.label', { match: typedNearMatch.text })}
                    </span>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setText('');
                          setDismissedNearKey(null);
                          setRefocusText((n) => n + 1);
                        }}
                        className="font-medium underline underline-offset-2 hover:text-amber-700 dark:hover:text-amber-100"
                      >
                        {t('similar.skip')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDismissedNearKey(typedKey)}
                        className="font-medium underline underline-offset-2 hover:text-amber-700 dark:hover:text-amber-100"
                      >
                        {t('similar.addAnyway')}
                      </button>
                    </div>
                  </div>
                )}

                {staged.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-muted-foreground">
                      {t('readyToSave', { count: staged.length })}
                    </p>
                    <ul className="max-h-48 divide-y overflow-y-auto rounded-md border">
                      {staged.map((s) => (
                        <li key={s.key} className="flex items-start gap-2 px-3 py-2 text-sm">
                          <div className="min-w-0 flex-1">
                            <p className="break-words">{s.text}</p>
                            {s.category && (
                              <p className="text-xs text-muted-foreground">{s.category}</p>
                            )}
                          </div>
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            aria-label={t('removeStaged', { text: s.text })}
                            disabled={saving}
                            onClick={() =>
                              setStaged((list) => list.filter((item) => item.key !== s.key))
                            }
                          >
                            <X />
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
              <DialogFooter className="gap-2 sm:gap-2">
                <Button type="button" variant="outline" onClick={handleClose} disabled={saving}>
                  {tCommon('cancel')}
                </Button>
                <AddChoice
                  onAdd={(choice) => void handleSave(choice)}
                  busy={saving}
                  disabled={toSave.length === 0}
                />
              </DialogFooter>
            </TabsContent>
            <TabsContent value="bulk" className="mt-3">
              <BulkImportPrompts
                brandId={brandId}
                brandName={brandName}
                existingTexts={existingTexts}
                topics={topics}
                platformChoices={visibleScrapers.filter((e) => e.id !== 'chatgpt-shopping')}
                modelChoices={visibleModels}
                defaultRegion={defaultRegion}
                quota={locationQuota}
                limitActions={
                  locationQuota ? (
                    <PlanLimitButtons planId={locationQuota.planId} source="import" size="sm" />
                  ) : null
                }
                onImported={() => {
                  PROMPT_ADD.completed();
                  onAdded();
                }}
                onDone={onClose}
              />
            </TabsContent>
            <TabsContent value="library" className="mt-3">
              <LibraryImportPrompts
                brandId={brandId}
                brandName={brandName}
                existingTexts={existingTexts}
                topics={topics}
                platformChoices={visibleScrapers.filter((e) => e.id !== 'chatgpt-shopping')}
                modelChoices={visibleModels}
                defaultRegion={defaultRegion}
                quota={locationQuota}
                limitActions={
                  locationQuota ? (
                    <PlanLimitButtons planId={locationQuota.planId} source="import" size="sm" />
                  ) : null
                }
                onImported={() => {
                  PROMPT_ADD.completed();
                  onAdded();
                }}
                onDone={onClose}
              />
            </TabsContent>
          </Tabs>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Edit/delete-in-place dialog for a row on the All Prompts tab (#484) — the
 * sibling of AddPromptDialog, sharing its form body. Saving goes through the
 * existing updatePrompt (topic resolution, plan filtering and shopping
 * stripping happen server-side); editing keeps the prompt id so its tracking
 * history stays attached. Delete sits behind an inline confirm step because
 * prompt_results cascade — the prompt's history goes with it.
 */
function EditPromptDialog({
  prompt,
  brandId,
  shoppingEnabled,
  onClose,
  onChanged,
}: {
  /** The prompt being edited; null keeps the dialog closed. */
  prompt: Prompt | null;
  brandId: string;
  shoppingEnabled: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { allowedScraperIds, allowedModelIds, visibleScrapers, visibleModels } =
    useAllowedEngines(shoppingEnabled);
  const tTags = useTranslations('prompts.tags');
  const saidDeleted = useTrashUndo();
  const tDelete = useTranslations('prompts.bulkDelete');
  const tErrors = useTranslations('prompts.errors');
  const t = useTranslations('prompts.editDialog');
  const tForm = useTranslations('prompts.form');
  const tCommon = useTranslations('common');
  const serverError = useServerErrorText();

  const [text, setText] = useState('');
  const [category, setCategory] = useState('');
  const [scrapers, setScrapers] = useState<string[]>([]);
  const [models, setModels] = useState<string[]>([]);
  const [isActive, setIsActive] = useState(true);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState('');

  const promptId = prompt?.id;

  // Seed the form from the clicked prompt on every open. Selections are
  // intersected with the allowed lists so the chips only show engines the
  // picker could re-add; anything outside the plan (or a disabled shopping
  // engine) would be stripped server-side on save anyway. Topics are fetched
  // lazily — the dialog costs zero requests until it is actually opened.
  useEffect(() => {
    if (!prompt) return;
    setText(prompt.text);
    setCategory(prompt.category ?? '');
    setTags(prompt.tags ?? []);
    setTagDraft('');
    setScrapers(prompt.platforms.filter((id) => allowedScraperIds.includes(id)));
    setModels(prompt.models.filter((id) => allowedModelIds.includes(id)));
    setIsActive(prompt.isActive);
    setError(null);
    setConfirmingDelete(false);
    let cancelled = false;
    getTopics(brandId)
      .then((t) => {
        if (!cancelled) setTopics(t);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [promptId, brandId]);

  const busy = saving || deleting;

  const handleClose = () => {
    if (busy) return;
    onClose();
  };

  const handleSave = async () => {
    if (!prompt || !text.trim() || (scrapers.length === 0 && models.length === 0) || busy) return;
    setSaving(true);
    setError(null);
    let activeChanged = false;
    try {
      // Pausing or resuming goes first and on its own: resuming needs a free
      // slot on the plan, and a refusal has to reach the dialog as a message.
      if (isActive !== prompt.isActive) {
        const result = await setPromptActive(prompt.id, isActive);
        if ('error' in result) {
          setError(serverError(result, tErrors('updateFailed')));
          return;
        }
        activeChanged = true;
      }
      await updatePrompt(prompt.id, {
        text: text.trim(),
        category: category || undefined,
        platforms: scrapers,
        models,
        tags,
      });
      onClose();
      toast.success(t('updated'));
      onChanged();
    } catch (err) {
      setError(serverError(err, tErrors('updateFailed')));
      // The pause or resume already went through; show it in the table.
      if (activeChanged) onChanged();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!prompt || busy) return;
    setDeleting(true);
    setError(null);
    try {
      const { tooLong } = await deletePrompt(prompt.id);
      if (tooLong) {
        setError(tDelete('tooLong'));
        return;
      }
      onClose();
      saidDeleted(t('deleted'), { kind: 'prompt', itemId: prompt.id }, onChanged);
      onChanged();
    } catch {
      setError(t('deleteFailed'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Dialog open={prompt !== null} onOpenChange={(v) => !v && handleClose()}>
      <DialogContent className="sm:max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Pencil className="h-4 w-4" />
            {t('title')}
          </DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <PromptFormFields
            text={text}
            onTextChange={(value) => {
              setText(value);
              if (error) setError(null);
            }}
            onSubmit={handleSave}
            category={category}
            onCategoryChange={setCategory}
            topics={topics}
            scrapers={scrapers}
            models={models}
            setScrapers={setScrapers}
            setModels={setModels}
            visibleScrapers={visibleScrapers}
            visibleModels={visibleModels}
            saving={busy}
          />

          <div className="space-y-1.5">
            <Label htmlFor="prompt-tags">{tTags('label')}</Label>
            {tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {tags.map((tag) => (
                  <Badge key={tag} variant="secondary" className="gap-1 pe-1.5">
                    {tag}
                    <button
                      type="button"
                      className="text-muted-foreground hover:text-foreground"
                      aria-label={tTags('removeTag', { tag })}
                      disabled={busy}
                      onClick={() => setTags(tags.filter((t) => t !== tag))}
                    >
                      ×
                    </button>
                  </Badge>
                ))}
              </div>
            )}
            <Input
              id="prompt-tags"
              value={tagDraft}
              onChange={(e) => setTagDraft(e.target.value)}
              maxLength={50}
              placeholder={tTags('placeholder')}
              disabled={busy || tags.length >= 10}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                const tag = tagDraft.trim().slice(0, 50);
                if (tag && tags.length < 10 && !tags.includes(tag)) setTags([...tags, tag]);
                setTagDraft('');
              }}
            />
            <p className="text-xs text-muted-foreground">{tTags('hint')}</p>
          </div>

          <label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
            <Checkbox
              checked={isActive}
              onCheckedChange={(v) => setIsActive(v === true)}
              disabled={busy}
            />
            <span>{t('active')}</span>
          </label>

          {error && <p className="text-xs text-red-500">{error}</p>}
        </div>
        <DialogFooter className="gap-2">
          {confirmingDelete ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-red-500">{t('confirmDelete')}</p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setConfirmingDelete(false)}
                  disabled={deleting}
                >
                  {t('keep')}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={handleDelete}
                  disabled={deleting}
                >
                  {deleting ? (
                    <Loader2 className="me-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="me-2 h-4 w-4" />
                  )}
                  {tCommon('delete')}
                </Button>
              </div>
            </div>
          ) : (
            <>
              <Button
                type="button"
                variant="ghost"
                className="text-red-500 hover:text-red-600 sm:me-auto"
                onClick={() => setConfirmingDelete(true)}
                disabled={busy}
              >
                <Trash2 className="me-2 h-4 w-4" />
                {tCommon('delete')}
              </Button>
              <Button type="button" variant="outline" onClick={handleClose} disabled={busy}>
                {tCommon('cancel')}
              </Button>
              <Button
                type="button"
                onClick={handleSave}
                disabled={busy || !text.trim() || (scrapers.length === 0 && models.length === 0)}
              >
                {saving ? (
                  <>
                    <Loader2 className="me-2 h-4 w-4 animate-spin" />
                    {tForm('saving')}
                  </>
                ) : (
                  t('save')
                )}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * A volume run is polled, not awaited — the server keeps going regardless. At
 * the measured 6.4s per prompt a ten-second tick still shows steady movement,
 * without turning a quarter-hour run into hundreds of round-trips.
 */
const VOLUME_POLL_MS = 10_000;

/**
 * Ceiling on how long the page keeps watching. At the measured 6.4s median per
 * prompt a 1000-prompt brand runs well past this; the run itself is unaffected,
 * the page just stops narrating it and shows what has landed.
 */
const VOLUME_WATCH_MS = 30 * 60_000;

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function PromptsPage() {
  const [volumes, setVolumes] = useState<PromptVolume[]>([]);
  const [allPrompts, setAllPrompts] = useState<Prompt[]>([]);
  // A large brand (over SERVER_PAGING_OVER prompts): its table pages on the
  // server, and the page keeps this summary in place of the roster. Version:
  // bumped with each read, so the table reads its page again.
  const [serverRead, setServerRead] = useState<{
    brandId: string;
    summary: PromptRosterSummary;
    version: number;
    seed: ServerTableSource['seed'];
  } | null>(null);
  // The table's search, filters, sort and page as it last rendered: a large
  // brand's read asks for that page with the summary, in one request.
  const tableQueryRef = useRef<ServerTableQuery | null>(null);
  const [visibility, setVisibility] = useState<Record<string, PromptVisibilitySummary>>({});
  const [positions, setPositions] = useState<Record<string, PromptPositionCell>>({});
  const [loading, setLoading] = useState(true);
  // The last read failed: the table says so, rather than that there are no prompts.
  const [loadFailed, setLoadFailed] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  // Bumped whenever a run is superseded or the brand changes, so a poll that is
  // still in flight cannot write progress for a brand no longer on screen.
  const analysisGenRef = useRef(0);
  const [addPromptOpen, setAddPromptOpen] = useState(false);
  // Add Prompt opened for a list of one's own: on Bulk import.
  const [addList, setAddList] = useState(false);
  // The usage cards (PROMPT-012), opened from the "…" menu's Show usage:
  // folded whenever the page opens, so the table sits right under the controls.
  const [usageOpen, setUsageOpen] = useState(false);
  // "Add a topic" was asked for on a tab: the Topics tab opens Add Topic once it shows.
  const [addTopicPending, setAddTopicPending] = useState(false);
  // Where a tab's own buttons go: beside the tabs, as the Prompts tab's do.
  const [headerActions, setHeaderActions] = useState<HTMLDivElement | null>(null);
  const [editingPrompt, setEditingPrompt] = useState<Prompt | null>(null);
  const { canManage } = useUserRole();
  // A read-only workspace (plan not active): adding, editing and the volume
  // runs open the upgrade dialog instead.
  const { guard, isLocked } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const openAddPrompt = guard(
    () => {
      setAddList(false);
      setAddPromptOpen(true);
    },
    { action: tActions('addPrompts') },
  );
  const openAddList = guard(
    () => {
      setAddList(true);
      setAddPromptOpen(true);
    },
    { action: tActions('addPrompts') },
  );

  const activeBrandId = useBrandStore((s) => s.activeBrandId);
  // The brand's first run while it goes on: the table's answers are still coming.
  const firstRun = useFirstRun();
  const tPrompts = useTranslations('prompts');
  const locale = useLocale();
  const tCommon = useTranslations('common');
  const tChat = useTranslations('chatPanel.suggest');
  const tChatRange = useTranslations('chatPanel.range');
  const activeBrand = useBrandStore(
    (s) => s.brands.find((brand) => brand.id === s.activeBrandId) ?? null,
  );
  // The usage cards (PROMPT-012) load on their own; `usageVersion` refetches
  // them after a change to the brand's prompts or locations. The Add Prompt
  // dialog and bulk import bound themselves by the same numbers.
  const [usageVersion, setUsageVersion] = useState(0);
  const { state: usageState, retry: retryUsage } = usePromptUsage(activeBrandId, usageVersion);
  const usage = usageState.status === 'ready' ? usageState.usage : null;
  // Suggestions' and Topics' counts beside their tabs, read again with the usage.
  const listCounts = usePromptListCounts(activeBrandId, usageVersion);
  const tHeader = useTranslations('prompts.header');
  const tVolumeOutcome = useTranslations('prompts.outcomes.volumes');
  const now = useNow({ updateInterval: 60_000 });
  const locationQuota = useMemo(() => (usage ? locationQuotaFromUsage(usage) : null), [usage]);
  const searchParams = useSearchParams();
  // `?paging=server` pages any brand's table on the server: both ways
  // measured on one brand before the threshold moves.
  const serverPagingOver = searchParams.get('paging') === 'server' ? 1 : SERVER_PAGING_OVER;
  // Prompts saved past the plan's limit wait for a spot (00535), with their
  // own Status, a banner, and the swap dialog. Today's "Free up a spot"
  // opens the waiting prompts, and the dialog for the oldest.
  // Null until one is picked. A paused brand tracks nothing: it opens on every
  // status and on the days of its last answers, so it never looks empty
  // (owner, 2027-01-01).
  const freshness = useBrandFreshness();
  const openStatus: PromptStatusFilter = freshness.paused ? 'all' : 'tracked';
  const pausedRange = pausedRangePreset(freshness, now.getTime());
  const [pickedStatus, setStatusFilter] = useState<PromptStatusFilter | null>(() =>
    searchParams.get('status') === 'waiting' ? 'waiting' : null,
  );
  const statusFilter = pickedStatus ?? openStatus;
  // `?add=bulk`, from the Guide: Add Prompt opens on Bulk import, once.
  const listAsked = useRef(searchParams.get('add') === 'bulk');
  useEffect(() => {
    if (!listAsked.current || !activeBrandId || !canManage) return;
    listAsked.current = false;
    writeUrlParams({ add: null });
    openAddList();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the brand is known
  }, [activeBrandId, canManage]);
  const swapAsked = useRef(searchParams.get('swap') === '1');
  const [swapFor, setSwapFor] = useState<string | null>(null);
  // On /dashboard/prompts/{tracked,suggestions,topics,fan-outs} the route
  // names the view (PROMPT-001); ?tab= / ?view= are the older links' shape.
  const section = sectionFromPath(usePathname());

  const initialTab: TabId = (() => {
    if (section) return section.tab;
    const raw = searchParams.get('tab');
    if ((VALID_TABS as readonly string[]).includes(raw ?? '')) return raw as TabId;
    return 'all';
  })();
  const [tab, setTab] = useState<TabId>(initialTab);
  // The Prompts tab holds two views of the same roster: what is tracked, and
  // what could be. A sub-tab rather than a fourth top-level tab, because the
  // date range, the Add prompt action and the export all belong to both.
  const initialView: PromptsView = (() => {
    if (section) return section.view;
    const raw = searchParams.get('view');
    if ((PROMPT_VIEWS as readonly string[]).includes(raw ?? '')) return raw as PromptsView;
    // Links written before the split point at the suggestions card's anchor.
    if (typeof window !== 'undefined' && window.location.hash === '#prompt-opportunities') {
      return 'suggestions';
    }
    return 'tracked';
  })();
  const [view, setView] = useState<PromptsView>(initialView);
  // Opened on Topics or Suggestions, the page holds back what only the other
  // views show (the table, its volumes, Lost and Won, the locations) until
  // that list is in or another view is opened: a big brand's whole roster
  // would otherwise be read beside it. Once wanted, it stays.
  const [promptDataWanted, setPromptDataWanted] = useState(
    initialTab !== 'topics' && !(initialTab === 'all' && initialView === 'suggestions'),
  );
  // What Chat's side panel sees of the Tracked table, which keeps its own sort and search.
  const [tableView, setTableView] = useState<ChatPageView | null>(null);
  // And the Topics table's (step 9).
  const [topicsView, setTopicsView] = useState<ChatPageView | null>(null);

  const initialRange: PromptRangePreset | null = (() => {
    const raw = searchParams.get('range');
    // Older links carry a bare day count (`range=7`); keep them working rather
    // than silently dropping them back to the default.
    if (isPromptRangePreset(raw)) return raw;
    if (raw && isPromptRangePreset(`${raw}d`)) return `${raw}d` as PromptRangePreset;
    return null;
  })();
  // Null while no window is picked: each tab then opens on its own.
  const [pickedRange, setRangePreset] = useState<PromptRangePreset | null>(initialRange);
  const rangePreset = pickedRange ?? defaultRangeFor(tab, pausedRange);
  // Which tracked location the health columns describe. Empty = every
  // location blended, which is what the table has always shown (#691).
  // In the URL like the range, so it survives moving between the Prompts
  // routes from the sidebar (PROMPT-001).
  const [regionFilter, setRegionFilter] = useState(() => searchParams.get('region') ?? '');
  const [availableRegions, setAvailableRegions] = useState<string[]>([]);
  // The brand whose locations have been read: until then the Location filter
  // keeps its place for a brand whose prompts track more than one.
  const [regionsFor, setRegionsFor] = useState<string | null>(null);
  const [customFrom, setCustomFrom] = useState(() => searchParams.get('from') ?? '');
  const [customTo, setCustomTo] = useState(() => searchParams.get('to') ?? '');

  // A custom range only becomes a real window once a bound is entered; until
  // then the resolver's clamp would silently mean "the last 90 days", which is
  // not what an empty form is asking for.
  const range = useMemo(
    () =>
      rangePreset === 'custom' && !customFrom && !customTo
        ? null
        : resolvePromptRange(rangePreset, { from: customFrom, to: customTo }),
    [rangePreset, customFrom, customTo],
  );
  // The window in words, in the viewer's language ("last 24 hours", "son 24 saat").
  const rangeLabel = rangePresetPhrase(rangePreset, tCommon);
  // The same on the cards' pictures, as the page's own control names it.
  const imageRange = rangeChipLabel(
    rangePreset,
    {
      from: customFrom && formatWindowBound(customFrom, locale),
      to: customTo && formatWindowBound(customTo, locale),
    },
    (key, values) => tChatRange(key, values),
  );
  // The Positions panel reads the window the table's columns were computed
  // over. An empty custom range loads the table's 30-day default, so the
  // panel follows it there too.
  const positionsWindow = useMemo(() => range ?? resolvePromptRange('30d'), [range]);

  // Keep the URL in sync with the active tab so deep links / refreshes land
  // back on the same view. Shallow history update on purpose: the tab is pure
  // client state, and `router.replace` here fired an RSC round-trip whose
  // prefetch render 500s server-side — the never-completing navigation then
  // blocked Next's server-action queue, so the page's data fetch never even
  // dispatched (the "prompts table spins forever" bug). replaceState updates
  // the URL with no server request; Next's router syncs with the History API.
  //
  // The tab and view live in the path (PROMPT-001): /dashboard/prompts/tracked,
  // /suggestions, /topics, /fan-outs — the routes the sidebar's
  // Prompts submenu links to, so the sidebar and these tabs always agree. The
  // path is rewritten in place under any locale prefix.
  const writeUrl = useCallback(
    (next: {
      tab: TabId;
      view: PromptsView;
      rangePreset: PromptRangePreset;
      customFrom: string;
      customTo: string;
      regionFilter: string;
    }) => {
      // The default range stays out of the URL so shared links keep their
      // existing shape unless the user actually picked a different window.
      const want: Record<string, string | null> = {
        range:
          next.rangePreset === defaultRangeFor(next.tab, pausedRange) ? null : next.rangePreset,
        from: next.rangePreset === 'custom' && next.customFrom ? next.customFrom : null,
        to: next.rangePreset === 'custom' && next.customTo ? next.customTo : null,
        region: next.regionFilter || null,
        tab: null,
        view: null,
      };
      const { pathname, search, hash } = window.location;
      const at = pathname.indexOf(PROMPTS_BASE);
      const wantPath = `${at > 0 ? pathname.slice(0, at) : ''}${sectionFor(next.tab, next.view).href}`;
      const params = new URLSearchParams(search);
      if (pathname === wantPath && Object.entries(want).every(([k, v]) => params.get(k) === v)) {
        return;
      }
      for (const [k, v] of Object.entries(want)) {
        if (v) params.set(k, v);
        else params.delete(k);
      }
      const query = params.toString();
      // Keep the hash: deep links like #prompt-opportunities must keep their anchor.
      window.history.replaceState(null, '', `${wantPath}${query ? `?${query}` : ''}${hash}`);
    },
    [pausedRange],
  );
  useEffect(() => {
    writeUrl({ tab, view, rangePreset, customFrom, customTo, regionFilter });
  }, [tab, view, rangePreset, customFrom, customTo, regionFilter, searchParams, writeUrl]);

  /**
   * Move to another tab or list view, writing its route first.
   *
   * Next routes a replaceState through its action queue (a "restore"), and in
   * Next 16 a restore that lands while a server action is in flight leaves
   * the queue pointing at the discarded action: actions queued after it never
   * run, and the table spins forever. The tab about to show fires its own
   * server actions as it mounts, before the effect above would rewrite the
   * route, so the route is written here, on an idle queue, ahead of them.
   */
  const showSection = useCallback(
    (nextTab: TabId, nextView: PromptsView) => {
      // A window still on this tab's default wasn't picked by the user, so it
      // follows the next tab's own (Query Fan-out opens on 7 days).
      const kept = rangePreset === defaultRangeFor(tab, pausedRange) ? null : rangePreset;
      writeUrl({
        tab: nextTab,
        view: nextView,
        rangePreset: kept ?? defaultRangeFor(nextTab, pausedRange),
        customFrom,
        customTo,
        regionFilter,
      });
      setRangePreset(kept);
      setView(nextView);
      setTab(nextTab);
      if (nextTab !== 'topics' && !(nextTab === 'all' && nextView === 'suggestions')) {
        setPromptDataWanted(true);
      }
    },
    [tab, rangePreset, pausedRange, customFrom, customTo, regionFilter, writeUrl],
  );

  /**
   * "Add a topic" from Add prompt, Suggestions or Query Fan-out on a brand
   * without topics: the Topics tab, with Add Topic open, in place. A link to
   * /dashboard/prompts/topics?new=1 would change the address alone: the page
   * reads its tab from the route only when it opens. Back on the tab, the
   * flow reads the topics again.
   */
  const addTopicInPlace = useCallback(() => {
    setAddPromptOpen(false);
    setAddTopicPending(true);
    showSection('topics', view);
  }, [showSection, view]);

  // The table's column views (PROMPT-015a), read with the brand's first rows
  // so the table opens on its own columns; Columns' changes land here too.
  const [columnViews, setColumnViews] = useState<{
    brandId: string;
    views: PromptTableViews;
  } | null>(null);
  // The Improve actions still tracked, by prompt id (PROMPT-008), read with the rows.
  const [improvingRead, setImprovingRead] = useState<{
    brandId: string;
    byPrompt: Record<string, ImprovingAction>;
  } | null>(null);
  // Those AI names the brand in only sometimes (00803), read with the rows.
  const [unsteadyRead, setUnsteadyRead] = useState<UnsteadyPrompts | null>(null);
  // The active prompts with no answers yet (Track now), read with the rows;
  // null when that read failed.
  const [withoutAnswers, setWithoutAnswers] = useState<{
    brandId: string;
    ids: string[] | null;
  } | null>(null);
  useEffect(() => {
    if (columnViews)
      rememberRead(readKey(columnViews.brandId, 'promptTableViews'), columnViews.views);
  }, [columnViews]);
  // The brand, location and range the rows on screen were read for: an
  // export waits for the read of the ones picked now.
  const exportKey = JSON.stringify([activeBrandId, regionFilter, range]);
  const [loadedExportKey, setLoadedExportKey] = useState('');
  // The brand whose first read (with its column views) came back.
  const firstReadFor = useRef<string | null>(null);
  // The latest table read: one sent earlier that lands after it is dropped,
  // so a slow read of the old range never overwrites the new one's rows.
  const loadSeq = useRef(0);

  // `quiet`: a read while a first run fills the table in. The rows stay up
  // (no spinner) and a failed or degraded read says nothing: the next one, or
  // the read at the run's end, brings them.
  // Reaches loadVolumes, below: for a watch that doesn't restart when it changes.
  const loadVolumesRef = useRef<(options?: { roster?: boolean }) => Promise<void>>(async () => {});
  // A brand expected to page on the server: `?paging=server`, or one that did
  // when this browser last read it. Its volumes come with its table's pages.
  const expectsServer = useCallback(
    (brandId: string) =>
      serverPagingOver !== undefined && (serverPagingOver === 1 || expectsServerPaging(brandId)),
    [serverPagingOver],
  );
  const loadData = useCallback(
    async (
      isCancelled?: () => boolean,
      { quiet = false, fromCache = false }: { quiet?: boolean; fromCache?: boolean } = {},
    ) => {
      const seq = ++loadSeq.current;
      const stale = () => seq !== loadSeq.current || Boolean(isCancelled?.());
      if (!activeBrandId) {
        if (stale()) return;
        setAllPrompts([]);
        setVisibility({});
        setPositions({});
        setLoading(false);
        return;
      }

      const brandId = activeBrandId;
      const first = firstReadFor.current !== brandId;
      const args = {
        days: range?.days,
        from: range?.from,
        to: range?.to,
        region: regionFilter || undefined,
        withoutAnswers: canManage,
        serverOver: serverPagingOver,
      };
      const key = readKey(brandId, 'promptsPage', args);
      // A brand expected to page on the server sends its table's query, and
      // the first page comes back with the summary: without its volumes,
      // which follow, unless the rows depend on them.
      const large = expectsServer(brandId);
      const query = large ? tableQueryRef.current : null;
      const table = query ? { ...query, volumes: needsVolumes(query) } : null;
      const apply = (
        page: Awaited<ReturnType<typeof readPromptsPageData>>,
        isFirst: boolean,
        sent: ServerTableQuery | null = null,
      ) => {
        setServerRead((prev) =>
          page.server
            ? {
                brandId,
                summary: page.server,
                version: (prev?.version ?? 0) + 1,
                seed:
                  sent && page.serverPage
                    ? { key: tableQueryKey(sent), page: page.serverPage }
                    : null,
              }
            : null,
        );
        setAllPrompts(page.promptSets.flatMap((ps) => ps.prompts));
        setVisibility(page.visibility);
        setPositions(page.positions);
        setImprovingRead({ brandId, byPrompt: page.improving ?? {} });
        setUnsteadyRead(page.unsteady ?? null);
        if (page.withoutAnswers !== undefined) {
          setWithoutAnswers({ brandId, ids: page.withoutAnswers });
        }
        if (isFirst) {
          firstReadFor.current = brandId;
          setColumnViews(page.tableViews ? { brandId, views: page.tableViews } : null);
        }
      };
      let silent = quiet;
      // Opening the page again: the last read shows at once and this one
      // replaces it quietly, with no spinner. Never after a change (fromCache
      // off): the rows before it would show for a moment.
      const kept = quiet || !fromCache ? undefined : peekRead<Parameters<typeof apply>[0]>(key);
      if (kept) {
        // The column views are kept apart (below), as Columns last left them.
        const views = peekRead<PromptTableViews>(readKey(brandId, 'promptTableViews'));
        apply({ ...kept, tableViews: views }, first && views !== undefined);
        setLoadFailed(false);
        setLoading(false);
        silent = true;
      }
      if (!silent) {
        setLoading(true);
        setLoadFailed(false);
      }
      try {
        // Everything the table shows in one read, run in parallel on the
        // server, through /api/prompts/read: a fetch, so it doesn't wait in
        // Next's server-action queue behind the menu's and the page's other
        // actions, as it did as a server action. The volumes are read beside
        // it (loadVolumes), so the rows never wait for the volumes API.
        const page = await readPromptsPageData(brandId, {
          ...args,
          first,
          volumes: false,
          // After a change, the server's minute of cache predates it.
          fresh: !fromCache,
          table: table ?? undefined,
        });
        if (stale()) return;
        if (serverPagingOver !== undefined) rememberServerPaging(brandId, Boolean(page.server));
        // A degraded read isn't kept: the next visit reads it whole.
        if (!page.visibilityDegraded) rememberRead(key, page);
        setLoadedExportKey(exportKey);
        apply(page, first, table);
        // It isn't large after all: its volumes are read as any brand's.
        if (large && !page.server) void loadVolumesRef.current({ roster: true });
        if (page.visibilityDegraded && !silent) toast.warning(tPrompts('visibilityDegraded'));
      } catch (err) {
        if (stale()) return;
        console.error('Failed to load prompt data:', err);
        if (silent) return;
        setLoadFailed(true);
        toast.error(tPrompts('page.loadFailed'));
      } finally {
        if (!stale()) setLoading(false);
      }
    },
    [
      activeBrandId,
      range,
      regionFilter,
      tPrompts,
      canManage,
      serverPagingOver,
      expectsServer,
      exportKey,
    ],
  );

  useEffect(() => {
    if (!promptDataWanted) return undefined;
    let cancelled = false;
    loadData(() => cancelled, { fromCache: true });
    return () => {
      cancelled = true;
    };
  }, [loadData, promptDataWanted]);

  // The volumes, read beside the rows. They have no date, so a range or
  // location change doesn't read them again. 'loading' until the brand's are
  // in: the Volume and Competition cells wait in place. A failed read is tried
  // once more before the page says so ('failed'). A read-only workspace's
  // volumes are refused (402): their columns stay empty, without a warning
  // that something broke.
  const [volumesState, setVolumesState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const volumesSeq = useRef(0);
  // The brand whose volumes are on screen: read again, they stay up meanwhile.
  const volumesFor = useRef<string | null>(null);
  // Whether a volume analysis was running when the brand's volumes first came.
  const [arrivalStatus, setArrivalStatus] = useState<{
    brandId: string;
    status: VolumeAnalysisStatus | null;
  } | null>(null);
  // Set when prompts were added: the next read follows an analysis it finds
  // running, the one the API starts for new prompts (lib/new-prompt-volumes.ts)
  // included, so their stages and Demand fill in without a reload.
  const watchNextReadRef = useRef(false);
  const loadVolumes = useCallback(
    async ({ roster = false }: { roster?: boolean } = {}) => {
      const seq = ++volumesSeq.current;
      const watch = watchNextReadRef.current;
      watchNextReadRef.current = false;
      const stale = () => seq !== volumesSeq.current;
      if (!activeBrandId) return;
      const brandId = activeBrandId;
      const arrived = (status: VolumeAnalysisStatus | null) =>
        setArrivalStatus((prev) =>
          prev?.brandId === brandId && !(watch && status?.running) ? prev : { brandId, status },
        );
      // A large brand's volumes come with its table's pages, each page's own:
      // only whether an analysis is running is read here.
      if (!roster && expectsServer(brandId)) {
        setVolumesState('ready');
        const status = await readPromptVolumeStatus(brandId).catch(() => null);
        if (!stale()) arrived(status);
        return;
      }
      const volumesKey = readKey(brandId, 'promptVolumes');
      let shown = volumesFor.current === brandId;
      // Opening the page again: the last volumes show while they're read anew.
      const keptVolumes = shown ? undefined : peekRead<PromptVolume[]>(volumesKey);
      if (keptVolumes) {
        volumesFor.current = brandId;
        setVolumes(keptVolumes);
        setVolumesState('ready');
        shown = true;
      }
      if (!shown) setVolumesState('loading');
      for (let attempt = 0; ; attempt += 1) {
        try {
          const read = await readPromptVolumes(brandId);
          if (stale()) return;
          volumesFor.current = brandId;
          rememberRead(volumesKey, read.volumes);
          setVolumes(read.volumes);
          setVolumesState('ready');
          arrived(read.status ?? null);
          return;
        } catch (err) {
          if (stale()) return;
          if (isLocked) {
            volumesFor.current = brandId;
            setVolumes([]);
            setVolumesState('ready');
            return;
          }
          if (attempt < VOLUME_READ_RETRIES) continue;
          console.error('Failed to load volumes:', err);
          toast.warning(tPrompts('page.volumesUnavailable'));
          // A failed re-read keeps the volumes already shown.
          if (!shown) {
            setVolumes([]);
            setVolumesState('failed');
          }
          return;
        }
      }
    },
    [activeBrandId, isLocked, tPrompts, expectsServer],
  );

  useEffect(() => {
    if (!promptDataWanted) return undefined;
    void loadVolumes();
    return () => {
      volumesSeq.current += 1;
    };
  }, [loadVolumes, promptDataWanted]);

  // After prompts are added, paused, resumed, deleted or retargeted: reload
  // the table, its volumes and the usage cards together, and read the
  // locations' figures (PROMPT-015b) anew.
  const reloadAfterChange = useCallback(() => {
    clearLocationMatrixCache();
    // The brand's kept reads predate the change: the next visit reads anew.
    if (activeBrandId) forgetReads(activeBrandId);
    setUsageVersion((v) => v + 1);
    watchNextReadRef.current = true;
    void loadVolumes();
    return loadData();
  }, [activeBrandId, loadData, loadVolumes]);

  // The brand's first tracking run, once it's done: its answers are read in
  // (visibility, mentions, citations, positions) with no reload.
  useEffect(
    () =>
      onFirstRunFinished((finished) => {
        if (finished === activeBrandId) void reloadAfterChange();
      }),
    [activeBrandId, reloadAfterChange],
  );

  // The swap dialog is for those who can act, on a plan that hasn't ended.
  const canSwap = canManage && !isLocked;
  const server = serverRead?.brandId === activeBrandId ? serverRead : null;
  // What a large brand's table reads its pages with.
  const serverSource = useMemo(
    () =>
      server
        ? {
            brandId: server.brandId,
            summary: server.summary,
            version: server.version,
            seed: server.seed,
            options: {
              days: range?.days,
              from: range?.from,
              to: range?.to,
              region: regionFilter || undefined,
              withoutAnswers: canManage,
            },
          }
        : null,
    [server, range, regionFilter, canManage],
  );
  // One array per change, so the add dialog's similarity index isn't rebuilt
  // on every render of the page. A large brand's are read once it opens.
  const serverTexts = useServerPromptTexts(serverSource, addPromptOpen);
  const existingPromptTexts = useMemo(
    () => (server ? serverTexts : allPrompts.map((p) => p.text)),
    [server, serverTexts, allPrompts],
  );

  // Performance › Lost and Won: the prompts lost and won over the period
  // closest to the range (a day, 7 days or 30 days against the ones before),
  // read beside the rows. A large brand's table reads them on the server
  // with its page. A failed read leaves both empty.
  const movesPeriod = movesPeriodForDays(range?.days);
  const movesKey = activeBrandId ? `${activeBrandId}:${movesPeriod}:${regionFilter}` : null;
  const [movesRead, setMovesRead] = useState<{ key: string; moves: PromptMoves | null } | null>(
    null,
  );
  useEffect(() => {
    if (!promptDataWanted || !activeBrandId || !movesKey || server) return undefined;
    let cancelled = false;
    readPromptMoves(activeBrandId, { period: movesPeriod, region: regionFilter || null }).then(
      (moves) => {
        if (!cancelled) setMovesRead({ key: movesKey, moves });
      },
      (err) => {
        console.error('Failed to load lost and won prompts:', err);
        if (!cancelled) setMovesRead({ key: movesKey, moves: null });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [promptDataWanted, activeBrandId, movesKey, movesPeriod, regionFilter, server]);
  const promptMoves = movesRead?.key === movesKey ? movesRead.moves : null;
  // What the banners and cards see of every prompt: the roster, or a large
  // brand's New and Waiting prompts from the summary.
  const notablePrompts = server ? server.summary.notable : allPrompts;
  const waitingFirst = useMemo(() => oldestWaiting(notablePrompts), [notablePrompts]);
  // Opened with ?swap=1 (Today's "Free up a spot"): once the prompts are in,
  // the dialog for the prompt waiting longest. The link's words then leave the URL.
  useEffect(() => {
    if (!swapAsked.current || loading) return;
    swapAsked.current = false;
    const params = new URLSearchParams(window.location.search);
    params.delete('swap');
    params.delete('status');
    const query = params.toString();
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`,
    );
    if (canSwap && waitingFirst) setSwapFor(waitingFirst.id);
  }, [loading, canSwap, waitingFirst]);

  // Locations the brand has actually produced results in — the same
  // whole-brand list the Visibility page offers, so the two pages never
  // disagree about where this brand is tracked. A brand tracked in one place
  // gets no control at all: a filter with a single option is noise.
  useEffect(() => {
    if (!activeBrandId) {
      setAvailableRegions([]);
      return;
    }
    if (!promptDataWanted) return;
    let cancelled = false;
    const brandId = activeBrandId;
    getBrandFilterOptions(brandId)
      .then((options) => {
        if (cancelled) return;
        setAvailableRegions([...options.regions].sort((a, b) => a.localeCompare(b)));
      })
      .catch(() => {
        if (!cancelled) setAvailableRegions([]);
      })
      .finally(() => {
        if (!cancelled) setRegionsFor(brandId);
      });
    return () => {
      cancelled = true;
    };
  }, [activeBrandId, promptDataWanted]);

  // A location that stops producing results must not keep filtering the
  // table to nothing — fall back to the blended view.
  useEffect(() => {
    if (regionFilter && availableRegions.length > 0 && !availableRegions.includes(regionFilter)) {
      setRegionFilter('');
    }
  }, [availableRegions, regionFilter]);

  // The watch below reaches the current reads through refs, so it doesn't
  // restart when they change.
  const loadDataRef = useRef(loadData);
  useEffect(() => {
    loadVolumesRef.current = loadVolumes;
    loadDataRef.current = loadData;
  }, [loadVolumes, loadData]);

  /**
   * Follow a run that is already going.
   *
   * Progress is the server's own count of prompts it has finished with, not
   * rows on disk: batching writes every row in one go at the end, so a row
   * count reads 0 for the whole wait and then jumps straight to the total.
   *
   * Only a status that says the run has stopped counts as finished. Giving up
   * on the watch — deadline reached, status unreadable — says nothing about the
   * run, and claiming otherwise would send someone off with a half-filled table
   * believing it was complete.
   */
  const watchVolumeAnalysis = useCallback(async (brandId: string, gen: number) => {
    let finished = false;
    const deadline = Date.now() + VOLUME_WATCH_MS;

    for (;;) {
      await new Promise((resolve) => setTimeout(resolve, VOLUME_POLL_MS));
      if (analysisGenRef.current !== gen) return { finished: false, superseded: true };

      const status = await getVolumeAnalysisStatus(brandId);
      if (analysisGenRef.current !== gen) return { finished: false, superseded: true };

      if (!status) break;
      if (!status.running) {
        finished = true;
        break;
      }
      if (Date.now() > deadline) break;
    }

    return { finished, superseded: false };
  }, []);

  /**
   * A run outlives the page that started it, so on arrival — a reload, a tab
   * reopened, a return to this brand — the page has to ask whether one is
   * already going. Without this it offers the Analyze button again while the
   * work is still in flight, which reads as though nothing were happening.
   * The answer comes with the brand's first volumes read (loadVolumes), not
   * as a server action of its own.
   *
   * Leaving the brand ends the watch. The run itself carries on; only this
   * page's narration of it stops.
   */
  const arrival = arrivalStatus?.brandId === activeBrandId ? arrivalStatus : null;
  useEffect(() => {
    if (!arrival?.status?.running) return undefined;
    const { brandId } = arrival;
    const gen = ++analysisGenRef.current;
    setAnalyzing(true);

    (async () => {
      const { finished, superseded } = await watchVolumeAnalysis(brandId, gen);
      if (superseded || analysisGenRef.current !== gen) return;

      setAnalyzing(false);
      if (finished) {
        // A large brand's come with its table's page: read anew, quietly.
        if (expectsServer(brandId)) await loadDataRef.current(undefined, { quiet: true });
        else await loadVolumesRef.current();
        toast.success(tVolumeOutcome('finished'));
      }
    })();

    return () => {
      analysisGenRef.current += 1;
      setAnalyzing(false);
    };
  }, [arrival, watchVolumeAnalysis, tVolumeOutcome, expectsServer]);

  // Another brand ends any watch of this one's run, the page's own included.
  useEffect(
    () => () => {
      analysisGenRef.current += 1;
      setAnalyzing(false);
    },
    [activeBrandId],
  );

  // Join prompts with their volume + visibility summaries once, reused by the
  // All Prompts table.
  const volumeByPromptId = useMemo(() => {
    const m = new Map<string, PromptVolume>();
    for (const v of volumes) m.set(v.promptId, v);
    return m;
  }, [volumes]);
  // Each prompt's Demand, in place of an estimated AI volume (owner,
  // 2026-12-14): its keywords' Google searches added up, and where that
  // stands among the brand's active prompts. Search Console doesn't move it.
  // None: not enough data yet.
  const demandByPromptId = useMemo(
    () => promptDemandDetails(allPrompts, volumeByPromptId),
    [allPrompts, volumeByPromptId],
  );

  // Track now (moved from the brand's Manage prompts page): the active
  // prompts with no answers yet, for admins and managers, who can track them
  // now. They come with the table's read (getPromptsPageData), again after
  // a change, rather than from a read of their own once the table is in.
  // A large brand's are its prompts without answers, which are active.
  const activePromptIds = useMemo(
    () =>
      server
        ? new Set(withoutAnswers?.brandId === activeBrandId ? withoutAnswers.ids : [])
        : new Set(allPrompts.filter((p) => p.isActive).map((p) => p.id)),
    [allPrompts, server, withoutAnswers, activeBrandId],
  );
  const nowMs = now.getTime();
  const atOnce = useMemo(
    () => (server ? undefined : askedAtOnce(allPrompts, activeBrand?.createdAt, nowMs)),
    [server, allPrompts, activeBrand?.createdAt, nowMs],
  );
  const trackNow = useTrackNow({
    brandId: activeBrandId,
    ids: canManage && withoutAnswers?.brandId === activeBrandId ? withoutAnswers.ids : null,
    activeIds: activePromptIds,
    atOnce,
    now: nowMs,
  });

  // While the brand's first run, or a Track now run, brings answers in, they
  // show as they land: the table is read again quietly every
  // FIRST_RUN_ROWS_POLL_MS, so the rows saying "Arriving now" fill in one by
  // one. Not while a read is under way or the tab is hidden.
  const filling =
    Boolean(firstRun && !firstRun.queued && firstRun.brandId === activeBrandId) ||
    trackNow.arriving.size > 0 ||
    trackNow.settling;
  useEffect(() => {
    if (!filling || !promptDataWanted || loading) return undefined;
    const timer = setInterval(() => {
      if (!document.hidden) void loadData(undefined, { quiet: true });
    }, FIRST_RUN_ROWS_POLL_MS);
    return () => clearInterval(timer);
  }, [filling, promptDataWanted, loading, loadData]);
  // The first run's answers as they land: each platform's count beside the
  // banner, and the rows that just got theirs lit for a moment.
  const answeredIds = useMemo(() => new Set(Object.keys(visibility)), [visibility]);
  const justIn = useJustIn(answeredIds, filling);
  // The day's run while it goes on (after the first one, which has its own
  // strip): its answers counted above the table, a Today column for the rows
  // in view, each lit when its last answer lands. The rows keep their scores
  // and order until it ends; then they're read again.
  const [rowsInView, setRowsInView] = useState<string[]>([]);
  const { progress: runProgress, lit: runLit } = useRunProgress(activeBrandId, {
    enabled: promptDataWanted && !firstRun,
    promptIds: rowsInView,
    onEnd: () => void loadData(undefined, { quiet: true }),
  });
  const firstRunPlatforms = useMemo(
    () =>
      firstRun && !firstRun.queued && !server ? platformFill(allPrompts, positions) : undefined,
    [firstRun, server, allPrompts, positions],
  );
  // New prompts tracked with Track now, while their answers land: the same
  // strip and bar as the first run, "New answers are arriving (3 of 12)",
  // counting those prompts' answers only. Gone once every platform has all
  // of them, or when they stop being said to be arriving.
  const newAnswersPlatforms = useMemo(() => {
    if (firstRun || server || trackNow.askedIds.size === 0) return undefined;
    const fill = platformFill(
      allPrompts.filter((p) => trackNow.askedIds.has(p.id)),
      positions,
    );
    return fill.length > 0 && !fillDone(fill) ? fill : undefined;
  }, [firstRun, server, trackNow.askedIds, allPrompts, positions]);
  const startTrackNow = guard((ids: string[]) => void trackNow.start(ids), {
    action: tActions('trackPrompts'),
  });

  // The period, on Tracked, Topics and Query Fan-out, the tabs whose figures
  // are read over it: in each tab's own card, by its views (owner, 24 Dec
  // 2026), so it stays in sight in focus mode. Not on Suggestions, which
  // aren't read over a period.
  const showsRange = tab === 'topics' || tab === 'fanout' || (tab === 'all' && view === 'tracked');
  const dateRange = showsRange ? (
    // Its own group, so a custom range's From and To (labelled above) keep
    // their room, the buttons level with their fields.
    <div className="flex shrink-0 items-end gap-2" data-date-range>
      <DateRangeFilter
        value={rangePreset}
        presets={PROMPT_RANGE_PRESETS}
        onChange={setRangePreset}
        from={customFrom}
        to={customTo}
        onFromChange={setCustomFrom}
        onToChange={setCustomTo}
        labelHidden
      />
    </div>
  ) : null;

  // Focus mode (owner, 24 Dec 2026): on Tracked, from md up, the menu and
  // this header step aside and the table's card fills the window. Kept in
  // this browser; the other tabs and a phone show the page as it is.
  const [focusChosen, setFocusChosen] = useTableFocus();
  const focusWide = useFocusWide();
  const focus = focusChosen && focusWide && tab === 'all' && view === 'tracked';

  // The export carries the volumes: it waits for them, as the table's cells do.
  const promptCount = server ? server.summary.promptCount : allPrompts.length;

  // A brand's first days (inFirstDays): once its first run is done, the line
  // above the table counts them over 24 hours and says who leads; the table
  // lists the prompts it's furthest behind on first, each row naming the
  // competitor ahead there. Not for a large brand read through the server.
  const firstDays = !server && inFirstDays(allPrompts, now.getTime());
  const firstRunGoing = Boolean(firstRun);
  const answeredCount = Object.keys(visibility).length;
  const [firstResults, setFirstResults] = useState<{
    brandId: string;
    /** Null when they couldn't be read. */
    results: FirstResults | null;
  } | null>(null);
  useEffect(() => {
    if (!firstDays || firstRunGoing || !activeBrandId || answeredCount === 0) return undefined;
    let live = true;
    getFirstResults(activeBrandId)
      .then((results) => {
        if (live) setFirstResults({ brandId: activeBrandId, results });
      })
      .catch(() => {
        // A later read that fails keeps the ones shown.
        if (live)
          setFirstResults((prev) =>
            prev?.brandId === activeBrandId ? prev : { brandId: activeBrandId, results: null },
          );
      });
    return () => {
      live = false;
    };
    // `positions` is new with each read of the table: another platform's answer
    // to an answered prompt counts too.
  }, [firstDays, firstRunGoing, activeBrandId, answeredCount, positions]);
  // While some of the first answers are still due, the line and the rows keep
  // up with them; read no more once they're all in, or in a hidden tab.
  const stillDue =
    firstDays &&
    !firstRunGoing &&
    firstResults?.brandId === activeBrandId &&
    firstResults.results !== null &&
    firstResults.results.answers < firstResults.results.due.answers;
  useEffect(() => {
    if (!stillDue || filling || !promptDataWanted || loading) return undefined;
    const timer = setInterval(() => {
      if (!document.hidden) void loadData(undefined, { quiet: true });
    }, FIRST_RESULTS_POLL_MS);
    return () => clearInterval(timer);
  }, [stillDue, filling, promptDataWanted, loading, loadData]);
  const shownFirstResults =
    firstDays && firstResults?.brandId === activeBrandId ? firstResults.results : null;
  // The Competitor filter's choice. Kept here: the first days' line above the
  // table ("Show these 14 prompts") picks it too. Another brand has its own.
  const [pickedRival, setPickedRival] = useState<{ brandId: string; rival: PickedRival } | null>(
    null,
  );
  const rival = pickedRival?.brandId === activeBrandId ? pickedRival.rival : null;
  // The line above the table: every answer in the page's dates, and who is ahead
  // over them. Not for a large brand, whose rows aren't all here.
  // In a brand's first days, 24 hours is each prompt's latest answer: a day it
  // was also asked by hand would count it twice.
  const latestWanted = firstDays && rangePreset === '24h' && regionFilter === '';
  const latestResults = latestWanted && shownFirstResults?.answers ? shownFirstResults : null;
  // Until they're read the line waits, rather than change its numbers.
  const latestPending = latestWanted && firstResults?.brandId !== activeBrandId;
  const rangeResults = useMemo(
    () =>
      server || firstRunGoing || latestPending
        ? null
        : latestResults
          ? {
              prompts: latestResults.due.prompts,
              platforms: latestResults.due.platforms,
              answers: latestResults.answers,
              answersWithBrand: latestResults.answersWithBrand,
            }
          : rangeAnswers(allPrompts, visibility, { located: regionFilter !== '' }),
    [server, firstRunGoing, latestPending, latestResults, allPrompts, visibility, regionFilter],
  );
  const readRivals = useRangeRivals(
    rangeResults && !latestResults && !loading ? activeBrandId : null,
    {
      from: positionsWindow.from,
      to: positionsWindow.to,
      region: regionFilter || null,
      // Read again with each read of the table.
      readFor: visibility,
    },
  );
  const rangeRivals = latestResults ? latestResults.rivals : readRivals;
  const changeRival = useCallback(
    (next: PickedRival | null) =>
      setPickedRival(
        next && activeBrandId
          ? { brandId: activeBrandId, rival: { id: next.id, name: next.name } }
          : null,
      ),
    [activeBrandId],
  );
  const canExport =
    loadedExportKey === exportKey &&
    !loadFailed &&
    !loading &&
    volumesState !== 'loading' &&
    promptCount > 0;

  // Tracked's count beside its tab and under the title: the table's own
  // (Active + New), once the prompts are read.
  const trackedCount =
    promptCount > 0 || (!loading && !loadFailed)
      ? server
        ? server.summary.statusCounts.tracked
        : countByStatus(allPrompts, now.getTime()).tracked
      : undefined;
  // The plan's prompt locations once nearly or fully used: said beside the
  // menu's Show usage and in the table's status line. Plan & usage's link.
  const usageWarning = locationsWarning(usageState);
  const planHref = planUsageHref(usageState);

  // The rows the Tracked table shows after its filters, set by the table.
  const currentPromptRows = useRef<Prompt[] | null>(null);
  const { name: originName, detail: originDetail } = usePromptOriginText();
  const originText = useMemo(
    () => ({ name: originName, detail: originDetail }),
    [originName, originDetail],
  );
  // The rows and columns both exports carry: CSV and Google Sheets.
  const exportTable = useCallback(async (): Promise<ExportTable> => {
    const rangeSuffix = rangePreset;
    // A large brand's table holds one page: the export reads every prompt.
    let prompts = view === 'tracked' ? (currentPromptRows.current ?? allPrompts) : allPrompts;
    let figures = visibility;
    let volumeOf = volumeByPromptId;
    let demand = demandByPromptId;
    if (server && activeBrandId) {
      const [page, volumesRead] = await Promise.all([
        readPromptsPageData(activeBrandId, {
          days: range?.days,
          from: range?.from,
          to: range?.to,
          region: regionFilter || undefined,
          volumes: false,
        }),
        readPromptVolumes(activeBrandId).catch((err) => {
          console.error('Failed to load volumes for the export:', err);
          if (!isLocked) toast.warning(tPrompts('page.volumesUnavailable'));
          return null;
        }),
      ]);
      prompts = page.promptSets.flatMap((ps) => ps.prompts);
      figures = page.visibility;
      volumeOf = new Map((volumesRead?.volumes ?? []).map((v) => [v.promptId, v]));
      demand = promptDemandDetails(prompts, volumeOf);
    }
    // Citation position (#3646) over the same window, and where each prompt was
    // added from (00751): empty when they can't be read.
    const [citationPositions, origins]: [
      Record<string, CitationPositionSummary>,
      PromptOrigins | null,
    ] = activeBrandId
      ? await Promise.all([
          readPromptCitationPositions(activeBrandId, {
            days: range?.days,
            from: range?.from,
            to: range?.to,
            region: regionFilter || undefined,
          }).catch((err) => {
            console.error('Failed to read the citation positions for the export:', err);
            return {} as Record<string, CitationPositionSummary>;
          }),
          readPromptOrigins(activeBrandId).catch((err) => {
            console.error('Failed to read the sources for the export:', err);
            return null;
          }),
        ])
      : [{}, null];
    const rows = prompts.map((p) => ({
      text: p.text,
      topic_id: p.topicId ?? '',
      category: p.category ?? '',
      platforms: p.platforms.join(', '),
      models: p.models.join(', '),
      regions: p.regions.join(', '),
      is_active: p.isActive,
      created_at: p.createdAt,
      demand: demand.get(p.id)?.level ?? '',
      intent: volumeOf.get(p.id)?.intent ?? '',
      [`ai_visibility_score_${rangeSuffix}`]: figures[p.id]?.score ?? '',
      [`visibility_rate_${rangeSuffix}`]: figures[p.id]?.visibilityRate ?? '',
      [`visible_runs_${rangeSuffix}`]: figures[p.id]?.visibleRuns ?? '',
      [`avg_visibility_${rangeSuffix}`]: figures[p.id]?.avgVisibility ?? '',
      [`total_mentions_${rangeSuffix}`]: figures[p.id]?.totalMentions ?? '',
      [`total_citations_${rangeSuffix}`]: figures[p.id]?.totalCitations ?? '',
      [`runs_${rangeSuffix}`]: figures[p.id]?.runs ?? '',
      last_run_at: figures[p.id]?.lastRunAt ?? '',
      [`avg_citation_position_${rangeSuffix}`]: citationPositions[p.id]?.avg ?? '',
      source: origins?.[p.id] ? originText.name(origins[p.id].source) : '',
      source_detail: (origins?.[p.id] && originText.detail(origins[p.id])) || '',
    }));
    return { rows, headers: promptExportHeaders(rangeSuffix) };
  }, [
    activeBrandId,
    allPrompts,
    visibility,
    volumeByPromptId,
    demandByPromptId,
    rangePreset,
    server,
    range,
    regionFilter,
    view,
    isLocked,
    tPrompts,
    originText,
  ]);

  // Suggestions' Export CSV: the Suggestions card sets it, with the list's
  // filters, while it's open. It reads every open suggestion of the brand.
  const suggestionsExport = useRef<(() => Promise<ExportTable>) | null>(null);
  const onSuggestions = tab === 'all' && view === 'suggestions';
  const canExportSuggestions = (listCounts.suggestions ?? 0) > 0;

  const handleExportCsv = useCallback(async () => {
    const exportSuggestions = onSuggestions;
    if (exportSuggestions ? !canExportSuggestions : !canExport) return;
    const readTable = exportSuggestions ? suggestionsExport.current : exportTable;
    if (!readTable) return;

    let table: ExportTable;
    try {
      table = await readTable();
    } catch (err) {
      console.error(
        `Failed to read the ${exportSuggestions ? 'suggestions' : 'prompts'} for the export:`,
        err,
      );
      toast.error(
        exportSuggestions ? tPrompts('suggestions.exportFailed') : tPrompts('page.loadFailed'),
      );
      return;
    }
    const csv = toCsv(table.rows, table.headers);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const date = new Date().toISOString().slice(0, 10);
    const slug = activeBrand?.slug ?? 'brand';
    saveBlob(
      blob,
      await exportFileName(`${slug}_${exportSuggestions ? 'suggestions' : 'prompts'}_${date}.csv`),
    );
    noteExport(
      activeBrand?.id,
      exportSuggestions ? 'suggestions' : 'prompts',
      'csv',
      table.rows.length,
    );
  }, [
    activeBrand?.id,
    activeBrand?.slug,
    canExport,
    canExportSuggestions,
    exportTable,
    onSuggestions,
    tPrompts,
  ]);

  // Chat's side panel sees the page (W1-08): its range, its location where
  // the tab reads one, and a tracked prompt the brand doesn't show up for
  // (the one asked most).
  const tracked = tab === 'all' && view === 'tracked';
  const unseen = server
    ? server.summary.unseen
    : allPrompts
        .filter((prompt) => (visibility[prompt.id]?.runs ?? 0) > 0)
        .filter((prompt) => visibility[prompt.id].visibleRuns === 0)
        .sort((a, b) => visibility[b.id].runs - visibility[a.id].runs)[0];
  useChatPageContext(
    activeBrandId
      ? {
          dateRange: {
            from: rangePreset === 'custom' ? customFrom : rangePreset,
            to: rangePreset === 'custom' ? customTo : null,
            label: rangeChipLabel(rangePreset, { from: customFrom, to: customTo }, (key, values) =>
              tChatRange(key, values),
            ),
          },
          filters:
            regionFilter && tabUsesLocation(tab)
              ? [
                  {
                    key: 'region',
                    label: formatRegionDisplay(regionFilter, locale),
                    value: regionFilter,
                  },
                ]
              : [],
          suggestions: [
            ...(unseen ? [tChat('promptUnseen', { prompt: unseen.text })] : []),
            tChat('promptsNext'),
            tChat('actions'),
          ],
          // And what else it shows (the owner's plan, item 8): the open tab, and on Tracked
          // the table's sort, search, the prompts on screen and how many match; on Topics
          // (step 9) its sort, its topics in the table's order and how many.
          view: {
            tab: tab === 'all' ? view : tab,
            ...(tracked && tableView ? tableView : {}),
            ...(tab === 'topics' && topicsView ? topicsView : {}),
          },
        }
      : null,
  );

  if (!activeBrandId) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <p className="text-muted-foreground">{tPrompts('page.selectBrand')}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header: the title, with the AI meter and Ask Chat at the right. No line
          under it (owner, 23 Dec 2026): the Tracked tab counts the prompts, the
          table's status line warns near the plan's limit, so the table starts higher.
          The meter keeps its room on every tab, read or not, so the row never moves. */}
      {!focus && (
        <HeaderWithAiUsage reserveMeter>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">{tHeader('title')}</h1>
            <PromptsInfo brandId={activeBrandId} />
          </div>
        </HeaderWithAiUsage>
      )}

      <div className="flex flex-col gap-2">
        {/* One row (the owner's mockup, 2026-11-30): the tabs on the left, the
            tab's actions on the right. The period moved into each tab's card
            (dateRange); Location, which only the table reads, is in the
            table's own filter row. Hidden in focus mode, with the title. */}
        <div
          className={cn(
            'flex flex-wrap items-end justify-between gap-x-4 gap-y-2',
            focus && 'hidden',
          )}
        >
          <div data-tour="prompts" className="min-w-0 max-w-full">
            <PromptsTabs
              current={sectionFor(tab, view).slug}
              onSelect={(next) => showSection(next.tab, next.view)}
              counts={{
                tracked: trackedCount,
                suggestions: listCounts.suggestions,
                topics: listCounts.topics,
              }}
            />
          </div>
          <div className="ms-auto flex flex-wrap items-end justify-end gap-x-1 gap-y-2">
            {/* A tab's own buttons, portalled in (Topics). `contents` keeps
                them in this row's flex and gap. */}
            <div ref={setHeaderActions} className="contents" />
            {/* Tracked's and Suggestions': Export CSV, "…" (Plan & usage and
                the usage cards), then Add prompt. Topics has its own buttons
                in their place, and Query Fan-out its Export CSV; Volumes has none here. */}
            {tab === 'all' && view === 'tracked' && activeBrandId && (
              <GoogleSheetsExport
                key={activeBrandId}
                brandId={activeBrandId}
                view="prompts"
                disabled={!canExport}
                table={exportTable}
              />
            )}
            {tab === 'all' && (
              <PromptsExportButton
                onExport={handleExportCsv}
                disabled={onSuggestions ? !canExportSuggestions : !canExport}
                reason={onSuggestions ? tPrompts('suggestions.exportHint') : undefined}
              />
            )}
            {tab === 'all' && (
              <PromptsMoreMenu
                planHref={planHref}
                usage={
                  view === 'tracked'
                    ? {
                        open: usageOpen,
                        onToggle: () => setUsageOpen((o) => !o),
                        warning: usageWarning,
                      }
                    : undefined
                }
              />
            )}
            {tab === 'all' && canManage && (
              <Button type="button" className="ms-1 gap-2" onClick={openAddPrompt}>
                <Plus className="h-4 w-4" />
                {tHeader('addPrompt')}
              </Button>
            )}
          </div>
        </div>

        {/* ─── All Prompts tab ─────────────────────────────────────────── */}
        <TabPanel open={tab === 'all'} className={cn('space-y-4', !focus && 'mt-4')}>
          {view === 'suggestions' ? (
            activeBrandId && (
              <>
                <SuggestionsTab
                  brandId={activeBrandId}
                  tracked={trackedCount}
                  onAccepted={reloadAfterChange}
                  onAddTopic={addTopicInPlace}
                  onAddList={canManage ? openAddList : undefined}
                  onLoaded={() => setPromptDataWanted(true)}
                  onCountChange={(count) => listCounts.report('suggestions', count)}
                  exportRef={suggestionsExport}
                  limitActions={
                    locationQuota ? (
                      <PlanLimitButtons
                        planId={locationQuota.planId}
                        source="suggestions"
                        size="sm"
                      />
                    ) : null
                  }
                  upgradeAction={
                    locationQuota
                      ? (label) => <PlanUpgradeButton planId={locationQuota.planId} label={label} />
                      : undefined
                  }
                />
              </>
            )
          ) : (
            <>
              {usageOpen && !focus && (
                <PromptUsageCards
                  state={usageState}
                  brandName={activeBrand?.name}
                  prompts={notablePrompts}
                  filter={statusFilter}
                  onFilter={setStatusFilter}
                  onRetry={retryUsage}
                  onHide={() => setUsageOpen(false)}
                />
              )}
              {!loading && waitingFirst && !focus && (
                <WaitingBanner
                  prompts={notablePrompts}
                  quota={locationQuota}
                  onShow={() => setStatusFilter('waiting')}
                  onFreeUp={canSwap ? () => setSwapFor(waitingFirst.id) : undefined}
                  addMore={canSwap && locationQuota?.planId === 'growth'}
                />
              )}
              {firstRun && promptCount > 0 && !focus && (
                <FirstRunEmptyState run={firstRun} live platforms={firstRunPlatforms} />
              )}
              {runProgress && promptCount > 0 && !focus && <TodayRunStrip progress={runProgress} />}
              {newAnswersPlatforms && !runProgress && !focus && (
                <FirstRunEmptyState
                  run={{
                    queued: false,
                    progress: fillProgress(newAnswersPlatforms),
                    left: null,
                    first: false,
                  }}
                  live
                  platforms={newAnswersPlatforms}
                />
              )}
              {!firstRun && rangeResults && !focus && (
                <FirstResultsLine
                  results={rangeResults}
                  period={rangePreset === '24h' ? '24h' : positionsWindow.days}
                  rivals={rangeRivals ?? []}
                  rivalId={rival?.id ?? null}
                  onShow={changeRival}
                  onShowAll={() => changeRival(null)}
                />
              )}
              <AllPromptsTab
                dateRange={dateRange}
                focus={focus}
                onFocusChange={setFocusChosen}
                exportRows={currentPromptRows}
                suggestionCount={listCounts.suggestions}
                onSuggestPrompts={() => showSection('all', 'suggestions')}
                slots={usage?.slots}
                locationQuota={locationQuota}
                loading={loading}
                failed={loadFailed}
                onRetry={() => void loadData()}
                prompts={allPrompts}
                tableQueryRef={tableQueryRef}
                server={serverSource}
                activeBrandId={activeBrandId}
                volumeByPromptId={volumeByPromptId}
                demandByPromptId={demandByPromptId}
                visibility={visibility}
                positions={positions}
                rangeLabel={rangeLabel}
                imageRange={imageRange}
                positionsWindow={positionsWindow}
                positionsPreset={range ? rangePreset : '30d'}
                regionFilter={regionFilter}
                onRegionFilterChange={setRegionFilter}
                regions={
                  regionsFor === activeBrandId && availableRegions.length > 0
                    ? availableRegions
                    : null
                }
                tableViews={
                  columnViews?.brandId === activeBrandId ? columnViews.views : NO_TABLE_VIEWS
                }
                onTableViewsChange={(views) => setColumnViews({ brandId: activeBrandId, views })}
                improvingSeed={
                  improvingRead?.brandId === activeBrandId ? improvingRead.byPrompt : NO_IMPROVING
                }
                volumesPending={volumesState === 'loading'}
                volumesAnalyzing={analyzing}
                // Location, in the table's filter row: for a brand tracked in more than one.
                // Until the brand's locations are read, a brand whose prompts
                // track more than one keeps the filter's place.
                locationFilterActive={regionFilter !== ''}
                locationFilter={
                  !tabUsesLocation(tab) ? null : availableRegions.length > 1 ? (
                    <LocationFilter
                      regions={availableRegions}
                      value={regionFilter}
                      onChange={setRegionFilter}
                    />
                  ) : regionsFor !== activeBrandId &&
                    (server ? server.summary.locations : matrixLocations(allPrompts)).length > 1 ? (
                    <Skeleton data-location-filter-pending className="h-8 w-32" />
                  ) : null
                }
                // The status line's quiet notes: the plan's prompt locations
                // near the limit, kept in sight with the usage cards folded;
                // and active prompts with no answers yet, which Track now runs.
                notices={
                  <>
                    {usageWarning && (
                      <LocationsWarningLine warning={usageWarning} planHref={planHref} />
                    )}
                    {planEnded(usageState) && <PlanEndedLine planHref={planHref} />}
                    {/* Not while the first run asks them: their answers are coming. */}
                    {!loading && runProgress && (
                      <DailyRunLine answered={runProgress.answered} prompts={runProgress.prompts} />
                    )}
                    {!loading && canManage && !firstRun && !runProgress && (
                      <TrackNowLine
                        count={trackNow.noAnswers.size}
                        answered={trackNow.answeredCount}
                        active={trackNow.activeCount}
                        starting={trackNow.starting}
                        startedCount={trackNow.startedCount}
                        onTrack={() => startTrackNow([...trackNow.noAnswers])}
                      />
                    )}
                  </>
                }
                firstDays={firstDays}
                firstResults={shownFirstResults}
                rangeRivals={rangeRivals}
                rivalSaidAbove={!firstRun && rangeResults !== null && !focus}
                rival={rival}
                onRivalChange={changeRival}
                moves={promptMoves}
                unsteady={unsteadyRead}
                movesPeriod={movesPeriod}
                justIn={runProgress ? runLit : justIn}
                runRows={runProgress?.rows ?? null}
                onRowsInView={setRowsInView}
                trackNow={
                  canManage
                    ? {
                        noAnswers: trackNow.noAnswers,
                        arriving: trackNow.arriving,
                        busy: trackNow.starting,
                        onTrack: (prompts: Prompt[]) => startTrackNow(prompts.map((p) => p.id)),
                        onResumed: (ids: string[]) => void trackNow.start(ids, { resumed: true }),
                      }
                    : undefined
                }
                statusFilter={statusFilter}
                openStatus={openStatus}
                onStatusFilterChange={setStatusFilter}
                onSwap={canSwap ? (p: Prompt) => setSwapFor(p.id) : undefined}
                onAddPrompt={canManage ? openAddPrompt : undefined}
                onEditPrompt={
                  canManage
                    ? guard((prompt: Prompt) => setEditingPrompt(prompt), {
                        action: tActions('editPrompts'),
                      })
                    : undefined
                }
                onChanged={reloadAfterChange}
                onChatView={setTableView}
              />
            </>
          )}
        </TabPanel>

        {/* ─── Topics tab ───────────────────────────────────────────────── */}
        <TabPanel open={tab === 'topics'} className="mt-4">
          {tab === 'topics' && (
            <CardImageScope range={imageRange}>
              <TopicsTab
                actionsSlot={headerActions}
                dateRange={dateRange}
                range={range}
                rangePreset={rangePreset}
                customFrom={customFrom}
                customTo={customTo}
                onLoaded={() => setPromptDataWanted(true)}
                onCountChange={(count) => listCounts.report('topics', count)}
                openAddTopic={addTopicPending}
                onAddTopicOpened={() => setAddTopicPending(false)}
                onChatView={setTopicsView}
              />
            </CardImageScope>
          )}
        </TabPanel>

        {/* ─── Query Fan-out tab ───────────────────────────────────────── */}
        <TabPanel open={tab === 'fanout'} className="mt-4">
          {activeBrandId && (
            <CardImageScope range={imageRange}>
              <QueryFanoutTab
                brandId={activeBrandId}
                dateRange={dateRange}
                range={range}
                rangeLabel={rangeLabel}
                onTracked={reloadAfterChange}
                onAddTopic={addTopicInPlace}
                actionsSlot={headerActions}
                rangePreset={rangePreset}
              />
            </CardImageScope>
          )}
        </TabPanel>
      </div>

      {activeBrandId && (
        <AddPromptDialog
          brandId={activeBrandId}
          brandName={activeBrand?.name ?? ''}
          shoppingEnabled={!!activeBrand?.shoppingModeEnabled}
          locationQuota={locationQuota}
          existingTexts={existingPromptTexts}
          defaultRegion={brandLocation(activeBrand?.region, activeBrand?.state)}
          open={addPromptOpen}
          startOnBulk={addList}
          onClose={() => setAddPromptOpen(false)}
          onAdded={reloadAfterChange}
          onAddTopic={addTopicInPlace}
        />
      )}

      {activeBrandId && (
        <EditPromptDialog
          prompt={editingPrompt}
          brandId={activeBrandId}
          shoppingEnabled={!!activeBrand?.shoppingModeEnabled}
          onClose={() => setEditingPrompt(null)}
          onChanged={reloadAfterChange}
        />
      )}

      {canSwap && (
        <PromptLimitDialog
          promptId={swapFor}
          onClose={() => setSwapFor(null)}
          onDone={reloadAfterChange}
        />
      )}
    </div>
  );
}

// ─── Positions cell (All Prompts) ─────────────────────────────────────────────

/**
 * Average position with its trend against the previous period; hovering it
 * lists each platform, the detail behind the Performance filter. A
 * prompt that was tracked but never named reads "Not mentioned", not the "—"
 * of a prompt with no answers.
 */
/** In a brand's first days, the competitor ahead on a prompt: "Profound #1". */
function LeaderLine({ leader }: { leader: PromptLeader | undefined }) {
  const t = useTranslations('prompts.firstResults');
  if (!leader) return null;
  return (
    <span
      className="block max-w-[5.5rem] truncate text-[11px] font-medium text-red-700 dark:text-red-400"
      title={t('leaderTip', { name: leader.name })}
      data-leader
    >
      {leader.position === null
        ? t('leaderUnranked', { name: leader.name })
        : t('leader', { name: leader.name, position: leader.position })}
    </span>
  );
}

function PositionValue({
  cell,
  vis,
}: {
  cell: PromptPositionCell | undefined;
  vis: PromptVisibilitySummary | undefined;
}) {
  const t = useTranslations('prompts.positions');
  const kind = positionCellKind(cell, vis);
  if (kind === 'notMentioned' || kind === 'citedOnly') {
    // Wraps within the cell's fixed width: "Cited only" is longer in some
    // languages, and on one line it ran under the See answer button.
    return (
      <span
        className="block whitespace-normal break-words text-xs leading-tight text-muted-foreground"
        data-position-word
        title={
          kind === 'citedOnly'
            ? t('citedOnlyTitle', { cited: vis?.citationAnswers ?? 0, count: vis?.runs ?? 0 })
            : t('notMentionedTitle', { count: vis?.runs ?? 0 })
        }
      >
        {t(kind)}
      </span>
    );
  }
  if (!cell || cell.avg === null) {
    return <span className="text-xs text-muted-foreground">—</span>;
  }
  const delta = cell.delta;
  const breakdown = cell.dots.map((d) => `${d.label}: ${dotDetail(d, t)}`).join('\n');
  return (
    <span className="inline-flex items-center gap-1 tabular-nums" title={breakdown}>
      <span className="text-sm font-semibold">#{cell.avg.toFixed(1)}</span>
      {delta !== null && delta !== 0 && (
        <span
          className={cn(
            'inline-flex items-center text-[10px] font-medium',
            delta > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400',
          )}
        >
          {delta > 0 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
          {Math.abs(delta).toFixed(1)}
        </span>
      )}
    </span>
  );
}

/**
 * The Citation position cell (#3646): the average rank of the brand's first
 * source among the answers' sources, its change against the period before,
 * and each platform's on hover; one platform's with the platform filter.
 */
function CitationPositionValue({
  summary,
  loading,
  platform,
}: {
  summary: CitationPositionSummary | undefined;
  loading: boolean;
  platform: string | null;
}) {
  const t = useTranslations('prompts.citationPosition');
  if (loading) return <span className="text-xs text-muted-foreground">…</span>;
  const figure = platform ? summary?.platforms.find((p) => p.platform === platform) : summary;
  if (!figure || figure.avg === null) {
    return (
      <span className="text-xs text-muted-foreground" title={t('noneTitle')}>
        —
      </span>
    );
  }
  const delta = figure.delta;
  const lines = [
    t('answers', { count: figure.answers }),
    ...(figure.previous !== null ? [t('previous', { position: figure.previous.toFixed(1) })] : []),
    ...(platform
      ? []
      : (summary?.platforms ?? [])
          .filter((p) => p.avg !== null)
          .map((p) =>
            t('platform', {
              platform: platformLabel(p.platform),
              position: p.avg!.toFixed(1),
              count: p.answers,
            }),
          )),
  ];
  return (
    // The change hangs off the number, so the numbers stay centered and line up.
    <span className="relative inline-flex tabular-nums" title={lines.join('\n')}>
      <span className="text-sm font-semibold">#{figure.avg.toFixed(1)}</span>
      {delta !== null && delta !== 0 && (
        <span
          className={cn(
            'absolute inset-y-0 start-full ms-1 inline-flex items-center text-[10px] font-medium',
            delta > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400',
          )}
        >
          {delta > 0 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
          {Math.abs(delta).toFixed(1)}
        </span>
      )}
    </span>
  );
}

/** Each dot state's words, under prompts.positions.dot. */
const DOT_LABEL_KEY: Record<PlatformDotState, string> = {
  early: 'dot.early',
  late: 'dot.late',
  mentioned: 'dot.mentioned',
  missing: 'dot.missing',
  no_runs: 'dot.no_runs',
};

/** Like the Improve tab, "not mentioned" says how often it was. */
function dotDetail(
  d: PlatformDot,
  t: (key: string, values?: Record<string, string | number>) => string,
): string {
  if (d.state === 'missing') {
    return t('dot.missingRate', { mentioned: d.mentionedRuns, runs: d.runs });
  }
  const label = t(DOT_LABEL_KEY[d.state]);
  return d.avg !== null ? t('dot.withAverage', { label, avg: d.avg.toFixed(1) }) : label;
}

/** The platforms the Platforms cell shows first, in this order; others follow. */
const PLATFORM_MARK_ORDER: readonly AIProviderKey[] = [
  'openai',
  'google',
  'googleAio',
  'googleAiMode',
  'perplexity',
  'copilot',
  'anthropic',
  'xai',
  'meta',
];
/** The logos a Platforms cell shows before "+N more". */
const PLATFORM_MARKS_SHOWN = 3;

/** A prompt's platforms, one per engine, in PLATFORM_MARK_ORDER. */
function platformMarks(platforms: readonly string[]): AIProviderKey[] {
  const rank = (p: AIProviderKey) => {
    const i = PLATFORM_MARK_ORDER.indexOf(p);
    return i === -1 ? PLATFORM_MARK_ORDER.length : i;
  };
  return [...new Set(platforms.map((id) => resolveAIProvider(id, id)))].sort(
    (a, b) => rank(a) - rank(b),
  );
}

/**
 * The Platforms cell: the AI platforms a prompt is tracked on, as their logos
 * in the text's colour (black on light, white on dark), one per engine; hovering
 * a logo names it. Small and on one line, so rows line up: past three, "+N more"
 * lists the rest on hover (owner, 2026-12-11).
 */
function PlatformMarks({
  platforms,
  picked = null,
}: {
  platforms: readonly string[];
  /** The platform filter's platform: the other logos are dimmed. */
  picked?: string | null;
}) {
  const t = useTranslations('prompts.table');
  const providers = platformMarks(platforms);
  if (providers.length === 0) return <span className="text-xs text-muted-foreground">—</span>;
  const shown = providers.slice(0, PLATFORM_MARKS_SHOWN);
  const rest = providers.slice(PLATFORM_MARKS_SHOWN);
  const pickedProvider = picked ? resolveAIProvider(picked, picked) : null;
  const dim = (provider: AIProviderKey) => pickedProvider !== null && provider !== pickedProvider;
  return (
    <div data-platforms className="inline-flex flex-nowrap items-center gap-1.5">
      {shown.map((provider) => (
        <AIProviderAvatar
          key={provider}
          provider={provider}
          plain
          className={cn('h-3 w-3', dim(provider) && 'opacity-25')}
        />
      ))}
      {rest.length > 0 && (
        <Tooltip>
          <TooltipTrigger
            delay={150}
            closeDelay={0}
            render={
              <button
                type="button"
                data-platforms-more
                aria-label={t('morePlatformsLabel', {
                  names: rest.map(getAIProviderDisplayName).join(', '),
                })}
                className={cn(
                  'cursor-default rounded-sm text-xs text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
                  pickedProvider !== null && rest.every(dim) && 'opacity-50',
                )}
              />
            }
          >
            {t('morePlatforms', { count: rest.length })}
          </TooltipTrigger>
          <TooltipContent side="bottom">
            <ul className="space-y-1">
              {rest.map((provider) => (
                <li key={provider} className="flex items-center gap-1.5">
                  <AIProviderAvatar provider={provider} plain className="h-3 w-3" />
                  {getAIProviderDisplayName(provider)}
                </li>
              ))}
            </ul>
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}

/** How long a row deleted from its menu can be restored (PROMPT-006). */
const DELETE_UNDO_MS = 10_000;

/** The server calls behind "Suggest content" (PROMPT-006). */
const SUGGEST_CALLS = { start: suggestContentForPrompt, getStatus: getGenerationJobStatus };

/**
 * The row's ⋯ menu (PROMPT-006): Edit, pause or resume tracking, open the
 * Positions panel on Improve, suggest content, and Delete behind a
 * confirmation. Base UI's menu opens from mouse and keyboard and closes on
 * Esc and outside clicks.
 */
function RowActionsMenu({
  prompt,
  brandId,
  onEdit,
  onToggleActive,
  onFrequency,
  onChangeTopic,
  workStatus,
  onWorkStatusChange,
  onImprove,
  onSuggestContent,
  onOpenSuggestion,
  suggesting,
  noPlan,
  suggestDisabledReason,
  onCreateContent,
  onDelete,
}: {
  prompt: Prompt;
  brandId: string;
  onEdit: () => void;
  onToggleActive: () => void;
  /** Opens Frequency for this prompt (00638, 00659); absent where there is nothing to choose. */
  onFrequency?: () => void;
  /** Opens Change topic for this prompt. */
  onChangeTopic: () => void;
  /** The prompt's work status, set from its own submenu (the Work column starts hidden). */
  workStatus: PromptWorkStatus | null;
  onWorkStatusChange: (status: PromptWorkStatus | null) => void;
  onImprove: () => void;
  /** One content opportunity for this prompt (PROMPT-006). */
  onSuggestContent: () => void;
  /** Opens one of the prompt's content opportunities. */
  onOpenSuggestion: (opportunityId: string) => void;
  /** A suggestion for this prompt is being written. */
  suggesting: boolean;
  /** No active plan (read-only): Suggest content opens the plan dialog; a written suggestion still opens. */
  noPlan: boolean;
  /** Why Suggest content can't run now (the month's quota is used up, or a bulk run is going). */
  suggestDisabledReason: string | null;
  /** Opens New content › Start for a new page for this prompt. */
  onCreateContent: () => void;
  onDelete: () => void;
}) {
  const t = useTranslations('prompts.content');
  const tWaiting = useTranslations('prompts.waiting');
  const tSheet = useTranslations('prompts.positionsSheet');
  const tMenu = useTranslations('prompts.rowMenu');
  const tWork = useTranslations('prompts.workStatus');
  const tCommon = useTranslations('common');
  const router = useRouter();
  // With the month's quota used up, or without an active plan, a prompt that
  // already has a suggestion can still open it, which costs nothing; the menu
  // asks as it opens.
  const [openSuggestionId, setOpenSuggestionId] = useState<string | null>(null);
  const canOpenSuggestion = suggestDisabledReason !== null || noPlan;
  // A draft already being written for the prompt: Open draft, with New
  // article beside it for a second page; undefined while the menu asks.
  const [draftId, setDraftId] = useState<string | null | undefined>(undefined);
  const lookUp = (open: boolean) => {
    if (!open) return;
    setDraftId(undefined);
    getDraftForPrompt(brandId, prompt.id).then(setDraftId, () => setDraftId(null));
    if (!canOpenSuggestion) return;
    getOpenSuggestionForPrompt(prompt.id).then(setOpenSuggestionId, () =>
      setOpenSuggestionId(null),
    );
  };

  return (
    <DropdownMenu onOpenChange={lookUp}>
      <DropdownMenuTrigger
        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        aria-label={tMenu('label', { prompt: prompt.text })}
      >
        <MoreHorizontal className="h-4 w-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem
          className="gap-2"
          onClick={() => router.push(promptAnswersHref(prompt.id))}
        >
          <MessageSquareText className="h-3.5 w-3.5" />
          {tSheet('seeAnswers')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="gap-2" onClick={onEdit}>
          <Pencil className="h-3.5 w-3.5" />
          {tCommon('edit')}
        </DropdownMenuItem>
        <DropdownMenuItem className="gap-2" onClick={onToggleActive}>
          {prompt.isActive ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          {prompt.isActive
            ? tMenu('pause')
            : prompt.waitingSince
              ? tWaiting('track')
              : tMenu('resume')}
        </DropdownMenuItem>
        {onFrequency && (
          <DropdownMenuItem className="gap-2" onClick={onFrequency}>
            <Repeat className="h-3.5 w-3.5" />
            {tMenu('frequency')}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem className="gap-2" onClick={onChangeTopic}>
          <FolderInput className="h-3.5 w-3.5" />
          {tMenu('topic')}
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger className="gap-2">
            <ListChecks className="h-3.5 w-3.5" />
            {tWork('setLabel')}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {[...WORK_STATUS_ORDER, null].map((s) => (
              <DropdownMenuItem
                key={s ?? 'none'}
                className="gap-2"
                onClick={() => onWorkStatusChange(s)}
              >
                <Check
                  className={cn('h-3.5 w-3.5', workStatus === s ? 'opacity-100' : 'opacity-0')}
                />
                {s ? tWork(s) : tWork('none')}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem className="gap-2" onClick={onImprove}>
          <TrendingUp className="h-3.5 w-3.5" />
          {tMenu('improve')}
        </DropdownMenuItem>
        {canOpenSuggestion && openSuggestionId ? (
          <DropdownMenuItem className="gap-2" onClick={() => onOpenSuggestion(openSuggestionId)}>
            <Lightbulb className="h-3.5 w-3.5" />
            {tMenu('openSuggestion')}
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            className="gap-2"
            onClick={onSuggestContent}
            disabled={suggesting || suggestDisabledReason !== null}
          >
            {suggesting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Lightbulb className="h-3.5 w-3.5" />
            )}
            <span className="flex flex-col">
              <span>{suggesting ? tMenu('suggesting') : tMenu('suggest')}</span>
              {suggestDisabledReason && (
                <span className="text-[11px] text-muted-foreground">{suggestDisabledReason}</span>
              )}
            </span>
          </DropdownMenuItem>
        )}
        {draftId ? (
          <>
            <DropdownMenuItem
              className="gap-2"
              onClick={() => router.push(contentEditorPath(draftId))}
            >
              <FileText className="h-3.5 w-3.5" />
              {t('openDraft')}
            </DropdownMenuItem>
            <DropdownMenuItem className="gap-2" onClick={onCreateContent}>
              <FilePlus className="h-3.5 w-3.5" />
              {t('createAnother')}
            </DropdownMenuItem>
          </>
        ) : (
          <DropdownMenuItem
            className="gap-2"
            onClick={onCreateContent}
            disabled={draftId === undefined}
          >
            {draftId === undefined ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FilePlus className="h-3.5 w-3.5" />
            )}
            {t('create')}
          </DropdownMenuItem>
        )}
        <ExtensionSlot
          name="prompts.tracked.rowMenu"
          props={{
            brandId,
            promptId: prompt.id,
            promptText: prompt.text,
            topicId: prompt.topicId ?? null,
            regions: prompt.regions,
          }}
        />
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="gap-2 text-red-600 focus:text-red-600 dark:text-red-400"
          onClick={onDelete}
        >
          <Trash2 className="h-3.5 w-3.5" />
          {tCommon('delete')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ─── All Prompts Tab ──────────────────────────────────────────────────────────

/** The Status badge: New is amber, so a prompt added today stands out. */
const STATUS_BADGE: Record<PromptStatus, string> = {
  active: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  new: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400',
  paused: 'border-muted-foreground/20 text-muted-foreground',
  waiting: 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300',
};

/** The Status filter: the prompts waiting for a spot have one of their own. */
const STATUS_FILTERS: PromptStatusFilter[] = [
  'tracked',
  'active',
  'new',
  'paused',
  'waiting',
  'all',
];

/** The Work filter's options, each named by its key under prompts. */
const WORK_FILTER_LABELS: Record<string, string> = {
  all: 'workFilter.all',
  todo: 'workStatus.todo',
  in_progress: 'workStatus.in_progress',
  done: 'workStatus.done',
  none: 'workStatus.none',
};

/**
 * The table's card in focus mode (owner, 24 Dec 2026): it is the main column
 * (100cqh: the column is a size container then, globals.css), with no frame.
 * Its body takes what the toolbar leaves; the table scrolls in it, its header
 * row pinned, the pager under it. Rows are compact, so more show at a
 * glance: the prompt on one line, its whole text on hover.
 */
const FOCUS_CARD_CLASSES = [
  'h-[100cqh] gap-0 rounded-none pb-0 ring-0',
  '[&>[data-slot=card-content]]:flex [&>[data-slot=card-content]]:min-h-0 [&>[data-slot=card-content]]:flex-1 [&>[data-slot=card-content]]:flex-col [&>[data-slot=card-content]]:overflow-auto',
  '[&_[data-slot=table-frame]]:min-h-0 [&_[data-slot=table-frame]]:flex-1',
  '[&_[data-slot=table-container]]:h-full [&_[data-slot=table-container]]:max-h-none',
  '[&_tbody_td]:py-1 [&_[data-prompt-text]]:max-w-[28rem] [&_[data-prompt-text]]:truncate',
].join(' ');

/**
 * The prompt cell's text: the link keeps its navigation. Full text (the
 * default) wraps it onto as many lines as it needs, so it reads without a
 * hover; Compact cuts it at two lines. When the cell cuts the text a "Show
 * full text" preview button appears next to it (the hover/focus tooltip from
 * ClampedText stays as a shortcut).
 */
function PromptCellText({
  handle,
  id,
  text,
  previewLabel,
}: {
  handle: ClampedTextHandle;
  id: string;
  text: string;
  previewLabel: string;
}) {
  const [ref, cut] = useTextCut<HTMLAnchorElement>();
  return (
    <>
      <ClampedText
        handle={handle}
        text={text}
        render={
          <Link
            ref={ref}
            href={`/dashboard/prompts/${id}`}
            data-prompt-text=""
            className="min-w-0 flex-1 wrap-break-word whitespace-normal transition-colors hover:text-primary hover:underline"
          />
        }
      />
      {cut ? <ClampedTextPreview label={previewLabel} heading={text} /> : null}
    </>
  );
}

function AllPromptsTab({
  dateRange = null,
  focus = false,
  onFocusChange,
  exportRows,
  loading,
  failed,
  onRetry,
  prompts: rosterRows,
  activeBrandId,
  volumeByPromptId: rosterVolumes,
  demandByPromptId: rosterDemand,
  visibility: rosterVisibility,
  positions: rosterPositions,
  rangeLabel,
  imageRange,
  positionsWindow,
  positionsPreset,
  regionFilter,
  onRegionFilterChange,
  regions,
  tableViews,
  onTableViewsChange,
  improvingSeed,
  volumesPending: rosterVolumesPending,
  volumesAnalyzing = false,
  locationFilter,
  locationFilterActive = false,
  notices,
  trackNow,
  firstDays = false,
  firstResults = null,
  rangeRivals = null,
  rivalSaidAbove = false,
  rival = null,
  onRivalChange,
  moves = null,
  unsteady = null,
  movesPeriod = 'day',
  justIn,
  runRows = null,
  onRowsInView,
  statusFilter,
  openStatus,
  onStatusFilterChange,
  onSwap,
  onAddPrompt,
  onEditPrompt,
  onChanged,
  onChatView,
  slots,
  locationQuota = null,
  suggestionCount = null,
  onSuggestPrompts,
  server = null,
  tableQueryRef,
}: {
  /** The page's period (24h … Custom), by the views (owner, 24 Dec 2026). */
  dateRange?: React.ReactNode;
  /**
   * Focus mode: the card is the page, edge to edge, and only the table
   * scrolls, its rows compact (owner, 24 Dec 2026). The page hides the rest.
   */
  focus?: boolean;
  /** The focus mode switch by the search button; none, no switch. */
  onFocusChange?: (on: boolean) => void;
  /** Set to the rows the table shows after its filters, for the exports. */
  exportRows: React.RefObject<Prompt[] | null>;
  /** Suggestions waiting on the Suggestions tab, for the Suggest prompts button; null until read. */
  suggestionCount?: number | null;
  /** Opens the Suggestions tab: the Suggest prompts button by Columns, always in sight. */
  onSuggestPrompts?: () => void;
  loading: boolean;
  /** The last read failed: say so and offer to read again, never "No prompts yet". */
  failed: boolean;
  onRetry: () => void;
  prompts: Prompt[];
  activeBrandId: string;
  volumeByPromptId: Map<string, PromptVolume>;
  /** Each prompt's Demand; a prompt with none has not enough data yet. */
  demandByPromptId: Map<string, PromptDemandDetail>;
  visibility: Record<string, PromptVisibilitySummary>;
  /** The Positions column per prompt id. */
  positions: Record<string, PromptPositionCell>;
  /** Selected window, so the column tooltips describe the data on screen. */
  rangeLabel: string;
  /** The dates on the table's picture. */
  imageRange: string;
  /** Bounds the table's columns were computed over, for the Positions panel. */
  positionsWindow: { from: string; to?: string };
  positionsPreset: PromptRangePreset;
  /** Selected location; empty means every location. */
  regionFilter: string;
  onRegionFilterChange: (region: string) => void;
  /** The brand's locations to filter by; null until read, or when they can't be. */
  regions: string[] | null;
  /**
   * The columns' views (PROMPT-015a), read with the rows: the person's, the
   * brand's, or none (today's columns). Columns' changes go back up.
   */
  tableViews: PromptTableViews;
  onTableViewsChange: (views: PromptTableViews) => void;
  /** The Improve actions still tracked, by prompt id, read with the rows (PROMPT-008). */
  improvingSeed: Record<string, ImprovingAction>;
  /** The volumes aren't in yet: Volume and Competition wait in their cells. */
  volumesPending: boolean;
  /**
   * A volume analysis is running (the nightly one, or a new brand's first):
   * the cells it is filling in say their figures are on their way.
   */
  volumesAnalyzing?: boolean;
  /** The page's Location filter, in the filter row; null when there is one location. */
  locationFilter?: React.ReactNode;
  /** A location is picked: More shows a dot while the Location filter is in it. */
  locationFilterActive?: boolean;
  /**
   * Quiet notes under the filter row, at the right of the count: the prompt
   * locations near the plan's limit, and the prompts not analyzed yet.
   */
  notices?: React.ReactNode;
  /**
   * Track now in the bulk bar, for the selected prompts with no answers yet;
   * undefined for those who can't track.
   */
  /** A brand's first days: the furthest behind first until a column is picked. */
  firstDays?: boolean;
  /** Its first results (getFirstResults): who leads each prompt, and so which to fix first. */
  firstResults?: FirstResults | null;
  /** Who is ahead over the page's dates and location, on every platform; null until read. */
  rangeRivals?: RivalLead[] | null;
  /** The line above the table says how many prompts the picked competitor leads. */
  rivalSaidAbove?: boolean;
  /** The competitor picked in the filter: the prompts it is ahead on; null for all. */
  rival?: PickedRival | null;
  onRivalChange?: (rival: PickedRival | null) => void;
  /** Performance › Lost and Won's prompts; null until read (a large brand's come with its page). */
  moves?: PromptMoves | null;
  /** The prompts named only sometimes; null when unread (a large brand's come with its page). */
  unsteady?: UnsteadyPrompts | null;
  /** The period Lost and Won compare, the closest to the range. */
  movesPeriod?: LostPeriod;
  /** Prompts whose first answers just landed (useJustIn): lit for a moment. */
  justIn?: ReadonlySet<string>;
  /** While the day's run goes on: the rows' platforms that are in, for the Today column. */
  runRows?: RunProgress['rows'] | null;
  /** Told the rows the table shows, on its page. */
  onRowsInView?: (ids: string[]) => void;
  trackNow?: {
    /** The active prompts with no answers yet. */
    noAnswers: ReadonlySet<string>;
    /** Asked for with Track now and still without answers: "Arriving now". */
    arriving: ReadonlySet<string>;
    /** A run is starting: the button waits for it. */
    busy: boolean;
    onTrack: (prompts: Prompt[]) => void;
    /** Prompts just resumed: tracked now rather than at the next daily run. */
    onResumed: (ids: string[]) => void;
  };
  /** Which rows show, set by the usage cards above (PROMPT-012) or the Status filter. */
  statusFilter: PromptStatusFilter;
  /** The status the table opens on: every one for a paused brand, else Active + New. */
  openStatus: PromptStatusFilter;
  onStatusFilterChange: (filter: PromptStatusFilter) => void;
  /**
   * Opens the swap dialog for a prompt that doesn't fit the plan:
   * tracking a waiting one or resuming a paused one past the limit. Undefined
   * keeps the refusal's toast (flag off, members, a plan that ended).
   */
  /**
   * Tracking slots per platform (00564), from the usage cards: the bulk bar
   * offers Platforms only where the plan has them.
   */
  slots?: SlotMeter[];
  /** The plan's prompt locations, for the bulk bar's Resume line (UX-04). */
  locationQuota?: LocationQuota | null;
  onSwap?: (prompt: Prompt) => void;
  /** Opens the Add Prompt dialog; undefined when the user can't write (member role). */
  onAddPrompt?: () => void;
  /** Opens the Edit Prompt dialog for a row; undefined hides the row menu (member role). */
  onEditPrompt?: (prompt: Prompt) => void;
  /** Reloads the page data after a row is paused, resumed or deleted from its menu. */
  onChanged: () => void;
  /** What Chat's side panel sees of the table (its sort, search and rows on screen); null when gone. */
  onChatView?: (view: ChatPageView | null) => void;
  /**
   * A large brand: the table reads its page from the server (Scale PR 5),
   * and `prompts` and the figures are empty. Null: the roster, as before.
   */
  server?: (ServerTableSource & { summary: PromptRosterSummary }) | null;
  /** Where the table leaves its query, for the page's next read (Scale PR 5). */
  tableQueryRef?: { current: ServerTableQuery | null };
}) {
  const tCommon = useTranslations('common');
  const tManagers = useTranslations('managersOnly');
  const failureToast = useFailureToast();
  const tPrompts = useTranslations('prompts');
  const tFirstResults = useTranslations('prompts.firstResults');
  const tFirstRun = useTranslations('firstRun');
  const tVolumes = useTranslations('prompts.volumeInsights');
  // A large brand's page, read from the server for the search, filters, sort
  // and page set below (serverQuery). The rows and their figures stand in
  // for the roster's; the menus' counts come with them.
  const [serverQuery, setServerQuery] = useState<(PromptTableQuery & { volumes: boolean }) | null>(
    null,
  );
  const serverTable = useServerTablePage(server, server ? serverQuery : null);
  const serverPage = serverTable.page;
  // A large brand's volumes come with its page, a moment after its rows.
  const volumesPending = server ? serverPage?.partial === true : rosterVolumesPending;
  const allRows = server ? (serverPage?.rows ?? NO_PROMPTS) : rosterRows;
  // The platform filter (owner, 22 Dec 2026): one AI platform's prompts, kept
  // in the URL as `?platform=chatgpt-web`; an unknown one is All.
  const urlParams = useSearchParams();
  const [platformFilter, setPlatformFilter] = useState<string | null>(() =>
    platformFilterOf(urlParams.get('platform')),
  );
  const changePlatform = useCallback((next: string | null) => {
    setPlatformFilter(next);
    const params = new URLSearchParams(window.location.search);
    if (next) params.set('platform', next);
    else params.delete('platform');
    window.history.replaceState(null, '', `?${params.toString()}${window.location.hash}`);
  }, []);
  // With a platform picked, each prompt and platform's sums over the window,
  // read once for every platform (a large brand's come with its page), and
  // again, behind the ones on screen, when the rows are read again.
  const platformReadKey =
    platformFilter && !server && !loading && activeBrandId
      ? JSON.stringify([
          activeBrandId,
          positionsWindow.from,
          positionsWindow.to ?? '',
          regionFilter,
        ])
      : null;
  const [platformRead, setPlatformRead] = useState<{
    key: string;
    rows: PlatformFigureRows | null;
  } | null>(null);
  const tPlatform = useTranslations('prompts.platformFilter');
  const tRival = useTranslations('prompts.rival');
  useEffect(() => {
    if (!platformReadKey) return undefined;
    let cancelled = false;
    readPromptPlatformFigures(activeBrandId, {
      from: positionsWindow.from,
      to: positionsWindow.to,
      region: regionFilter || undefined,
    }).then(
      (rows) => {
        if (!cancelled) setPlatformRead({ key: platformReadKey, rows });
      },
      (err) => {
        console.error('Failed to read the platform figures:', err);
        if (cancelled) return;
        // The columns then read —, rather than every platform's figures.
        setPlatformRead({ key: platformReadKey, rows: null });
        toast.error(tPlatform('failed'));
      },
    );
    return () => {
      cancelled = true;
    };
    // The window and location are in the key; the roster's figures say the rows were read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platformReadKey, rosterVisibility]);
  const platformRows = platformRead?.key === platformReadKey ? platformRead : null;
  const platformPending = platformReadKey !== null && platformRows === null;
  const platformScoped = useMemo(
    () =>
      platformFilter && platformRows?.rows
        ? platformFigures(platformRows.rows, platformFilter, rosterRows)
        : null,
    [platformFilter, platformRows, rosterRows],
  );
  const visibility = server
    ? (serverPage?.visibility ?? NO_FIGURES)
    : platformFilter
      ? (platformScoped?.visibility ?? NO_FIGURES)
      : rosterVisibility;
  const positions = server
    ? (serverPage?.positions ?? NO_POSITIONS)
    : platformFilter
      ? (platformScoped?.positions ?? NO_POSITIONS)
      : rosterPositions;
  const serverVolumes = useMemo(
    () => new Map((serverPage?.volumes ?? []).map((v) => [v.promptId, v])),
    [serverPage],
  );
  const serverDemand = useMemo(
    () => new Map(Object.entries(serverPage?.demand ?? {})),
    [serverPage],
  );
  const volumeByPromptId = server ? serverVolumes : rosterVolumes;
  const demandByPromptId = server ? serverDemand : rosterDemand;
  // The volumes couldn't be read with the page: said once a brand, as for a small one.
  const volumesDegraded =
    server !== null && serverPage?.volumesDegraded === true && !volumesPending;
  // The active prompts a running analysis is filling in: their Volume and
  // Competition cells say the figures are on their way, not a dash.
  const volumeOnItsWay = (p: Prompt) =>
    volumesAnalyzing && p.isActive && !volumeByPromptId.has(p.id);
  // One tooltip for every prompt and topic the table cuts short.
  const fullText = useMemo(() => createClampedTextHandle(), []);
  // One Demand card for every row's bars.
  const demandCard = useMemo(() => createDemandCardHandle(), []);
  const tUsage = useTranslations('prompts.usage');
  const format = useFormatter();
  const locale = intlLocaleOf(useLocale());
  const tSuggest = useTranslations('prompts.outcomes.suggest');
  const tBulk = useTranslations('prompts.outcomes.bulk');
  const tDelete = useTranslations('prompts.bulkDelete');
  const tErrors = useTranslations('prompts.errors');
  const serverError = useServerErrorText();
  const tPerformance = useTranslations('prompts.performance');
  const tStage = useTranslations('prompts.stage');
  const tFunnel = useTranslations('insights.funnel');
  const tStatus = useTranslations('prompts.status');
  const tChips = useTranslations('prompts.filterChips');
  const tViews = useTranslations('savedViews');
  const tWaiting = useTranslations('prompts.waiting');
  const statusLabel = (value: PromptStatusFilter) =>
    value === 'waiting' ? tWaiting('status') : tStatus(value);
  const tColumns = useTranslations('prompts.columns');
  const tTips = useTranslations('prompts.columns.tips');
  // A Runs cell's sum: "5 platforms × 2 = 10" for one location, or "9 answers
  // from 5 platforms" when the platforms changed in the window, an answer is
  // missing or several locations add up.
  const runsCellTitle = (runs: number, platforms: number, oneLocation: boolean) => {
    if (platforms < 1) return undefined;
    return oneLocation && runs % platforms === 0
      ? tColumns('runsCell.even', { platforms, times: runs / platforms, runs })
      : tColumns('runsCell.uneven', { platforms, runs });
  };
  const now = useNow({ updateInterval: 60_000 }).getTime();
  // A read-only workspace (plan not active): the row menu's and the bulk
  // bar's actions open the upgrade dialog instead.
  const { guard, isLocked } = useUpgradeGate();
  const degradedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!volumesDegraded || isLocked || degradedFor.current === activeBrandId) return;
    degradedFor.current = activeBrandId;
    toast.warning(tPrompts('page.volumesUnavailable'));
  }, [volumesDegraded, isLocked, activeBrandId, tPrompts]);
  const tActions = useTranslations('readOnly.actions');
  const { canManage } = useUserRole();
  const brandName = useBrandStore(
    (st) => st.brands.find((b) => b.id === activeBrandId)?.name ?? '',
  );
  // The columns shown and their order (PROMPT-015a): the person's view, else
  // the brand's shared one, else today's. Read with the rows, so the table
  // opens on them.
  // Frequency (00638, 00659): its column and action only where the workspace
  // may run prompts more than once a day or weekly, or a prompt still does.
  const maxDailyRuns = locationQuota?.maxDailyRuns ?? 1;
  const weeklyTracking = locationQuota?.weeklyTracking ?? false;
  const frequencyChoices = maxDailyRuns > 1 || weeklyTracking;
  const runsShown =
    frequencyChoices ||
    (server
      ? server.summary.multipleRuns || server.summary.weeklyPrompts
      : allRows.some((p) => (p.dailyRuns ?? 1) > 1 || p.trackingFrequency === 'weekly'));
  const brandZone = useBrandStore(
    (st) => st.brands.find((b) => b.id === activeBrandId)?.trackingTimeZone ?? null,
  );
  // Named views (#4238). One saved with its columns shows those while it's
  // open, in place of the person's own, which stay as they are.
  const savedViews = useSavedViews(activeBrandId, 'prompts');
  const openedView = savedViews.active;
  const readyMenu = useReadyViews(activeBrandId, READY_VIEW_IDS);
  const [viewColumns, setViewColumns] = useState<PromptColumnsView | null>(null);
  const columnsView =
    (openedView?.config.columns && viewColumns) || effectiveView(tableViews.mine, tableViews.brand);
  const namedColumns: NamedColumns | undefined =
    openedView?.config.columns && viewColumns
      ? { name: openedView.name, view: viewColumns, onChange: setViewColumns }
      : undefined;
  const columns = visibleColumns(columnsView).filter((id) => runsShown || id !== 'perDay');
  const tableWidths = useTableWidths(columns, { firstDays });
  // The Improve link sits in the Work cell; with Work hidden (the default),
  // under the prompt's position, whose panel it opens.
  const workShown = columns.includes('work');
  // Citation position (#3646): read only while its column shows, over the
  // table's window and location; it reads — until then, and if it fails.
  const citationPositionKey =
    columns.includes('citationPosition') && activeBrandId
      ? JSON.stringify([
          activeBrandId,
          positionsWindow.from,
          positionsWindow.to ?? '',
          regionFilter,
        ])
      : null;
  const [citationPositionRead, setCitationPositionRead] = useState<{
    key: string;
    byPrompt: Record<string, CitationPositionSummary>;
  } | null>(null);
  useEffect(() => {
    if (!citationPositionKey) return undefined;
    let cancelled = false;
    readPromptCitationPositions(activeBrandId, {
      from: positionsWindow.from,
      to: positionsWindow.to,
      region: regionFilter || undefined,
    }).then(
      (byPrompt) => {
        if (!cancelled) setCitationPositionRead({ key: citationPositionKey, byPrompt });
      },
      (err) => {
        console.error('Failed to read the citation positions:', err);
        if (!cancelled) setCitationPositionRead({ key: citationPositionKey, byPrompt: {} });
      },
    );
    return () => {
      cancelled = true;
    };
    // The window and location are in the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [citationPositionKey]);
  const citationPositions =
    citationPositionRead?.key === citationPositionKey ? citationPositionRead.byPrompt : null;
  // Competitor (00766): the prompts one competitor is ahead on over the table's
  // days, as the line above the table read them (rangeRivals); for one
  // platform, read here once the menu opened or one is picked. A large
  // brand's table, paged on the server, has no such filter.
  const [rivalMenuOpened, setRivalMenuOpened] = useState(false);
  const rivalsKey =
    !(rangeRivals && !platformFilter) &&
    !server &&
    !loading &&
    activeBrandId &&
    (rivalMenuOpened || rival)
      ? JSON.stringify([
          activeBrandId,
          positionsWindow.from,
          positionsWindow.to ?? '',
          regionFilter,
          platformFilter,
        ])
      : null;
  const [rivalsRead, setRivalsRead] = useState<{ key: string; leads: RivalLead[] | null } | null>(
    null,
  );
  useEffect(() => {
    if (!rivalsKey) return undefined;
    let cancelled = false;
    readRivalLeads(activeBrandId, {
      from: positionsWindow.from,
      to: positionsWindow.to,
      region: regionFilter || null,
      platform: platformFilter,
    })
      .catch((err) => {
        console.error('Failed to read the competitors ahead:', err);
        return null;
      })
      .then((leads) => {
        if (!cancelled) setRivalsRead({ key: rivalsKey, leads });
      });
    return () => {
      cancelled = true;
    };
    // The window, location and platform are in the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rivalsKey, rosterVisibility]);
  const rivalLeads =
    rangeRivals && !platformFilter
      ? rangeRivals
      : rivalsRead?.key === rivalsKey
        ? rivalsRead.leads
        : null;
  const rivalsLoading = rivalsKey !== null && rivalsRead?.key !== rivalsKey;
  // Source (00751): one source's prompts. The sources are read only while the
  // column shows, one is picked or the filter's menu was opened.
  const [sourceFilter, setSourceFilter] = useState<PromptOriginId | null>(null);
  const [sourceMenuOpened, setSourceMenuOpened] = useState(false);
  const [sourceBrand, setSourceBrand] = useState(activeBrandId);
  // Another brand has its own sources: nothing stays picked.
  if (sourceBrand !== activeBrandId) {
    setSourceBrand(activeBrandId);
    setSourceFilter(null);
    setSourceMenuOpened(false);
  }
  const sourcesWanted = columns.includes('source') || sourceFilter !== null || sourceMenuOpened;
  // Read again when prompts were added since: the key is the roster's size and newest prompt.
  const originsKey = useMemo(
    () =>
      sourcesWanted && !server && !loading && activeBrandId
        ? JSON.stringify([
            activeBrandId,
            rosterRows.length,
            rosterRows.reduce((last, p) => (p.createdAt > last ? p.createdAt : last), ''),
          ])
        : null,
    [sourcesWanted, server, loading, activeBrandId, rosterRows],
  );
  const [originsRead, setOriginsRead] = useState<{
    brandId: string;
    key: string;
    origins: PromptOrigins | null;
  } | null>(null);
  useEffect(() => {
    if (!originsKey) return undefined;
    let cancelled = false;
    readPromptOrigins(activeBrandId)
      .catch((err) => {
        console.error('Failed to read where the prompts came from:', err);
        return null;
      })
      .then((origins) => {
        if (cancelled) return;
        setOriginsRead((last) => ({
          brandId: activeBrandId,
          key: originsKey,
          // A failed read again keeps the ones on screen.
          origins: origins ?? (last?.brandId === activeBrandId ? last.origins : null),
        }));
      });
    return () => {
      cancelled = true;
    };
  }, [originsKey, activeBrandId]);
  const origins = server
    ? (serverPage?.origins ?? null)
    : originsRead?.brandId === activeBrandId
      ? originsRead.origins
      : null;
  const originsLoading = server
    ? sourcesWanted && serverPage?.origins === undefined
    : originsKey !== null && originsRead?.key !== originsKey;
  const { name: sourceName } = usePromptOriginText();
  const tOrigin = useTranslations('prompts.origin');
  const tLocations = useTranslations('prompts.locations');
  const tBoard = useTranslations('prompts.board');
  const tMetrics = useTranslations('prompts.locations.metrics');
  // Table, the Locations view (PROMPT-015b) or the Board (one column per work
  // status), kept in the URL (?layout=locations, ?layout=board).
  const [layout, setLayout] = useState<PromptLayout>('table');
  useEffect(() => {
    setLayout(readUrlChoice('layout', PROMPT_LAYOUTS, 'table'));
  }, []);
  const prefetchLocations = () => {
    const regions = matrixLocations(filtered);
    if (layout === 'table' && regions.length) {
      loadLocationMatrix(activeBrandId, positionsWindow, regions).catch(() => {});
    }
  };
  const changeLayout = (next: PromptLayout) => {
    setLayout(next);
    const params = new URLSearchParams(window.location.search);
    if (next === 'table') params.delete('layout');
    else params.set('layout', next);
    const query = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
  };
  // The locations the prompts track, for the Locations view and location columns.
  const trackedLocations = useMemo(
    () => (server ? server.summary.locations : matrixLocations(allRows)),
    [server, allRows],
  );
  // Location columns in the Table view read their figures, once per location shown.
  const columnRegions = [
    ...new Set(columns.map((id) => parseLocationColumn(id)?.region).filter(Boolean)),
  ] as string[];
  const columnMatrixKey = `${activeBrandId}:${positionsWindow.from}:${positionsWindow.to ?? ''}:${columnRegions.join(',')}`;
  const [columnMatrix, setColumnMatrix] = useState<{
    key: string;
    matrix: PromptLocationMatrix;
  } | null>(null);
  useEffect(() => {
    if (layout !== 'table' || !columnRegions.length) return;
    let cancelled = false;
    loadLocationMatrix(activeBrandId, positionsWindow, columnRegions)
      .then((matrix) => {
        if (!cancelled) setColumnMatrix({ key: columnMatrixKey, matrix });
      })
      .catch((err) => console.error('Failed to read the location columns:', err));
    return () => {
      cancelled = true;
    };
    // `columnRegions` and the window are in the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, columnMatrixKey]);
  const locationMatrix = columnMatrix?.key === columnMatrixKey ? columnMatrix.matrix : null;
  // Rows deleted from the row menu or the bulk bar, hidden at once and
  // deleted for real after the Undo window (PROMPT-006). There is no soft
  // delete for prompts — a delete drops their history — so the delay is the
  // undo: closing the page inside the window simply leaves the prompts in place.
  const [pendingDeletes, setPendingDeletes] = useState<Set<string>>(() => new Set());
  // One entry per delete, keyed by its first prompt, with every prompt it hides.
  const deleteTimers = useRef(
    new Map<string, { ids: string[]; timer: ReturnType<typeof setTimeout> }>(),
  );
  const [confirmDelete, setConfirmDelete] = useState<Prompt[] | null>(null);
  const [positionsTab, setPositionsTab] = useState<'platforms' | 'improve'>('platforms');
  // New content › Start for a prompt, from its row menu or its Improve tab.
  const [contentPreset, setContentPreset] = useState<DialogPreset | null>(null);
  // Bumped when Start sends a draft to the Agent or the Team and the panel
  // stays open, so its content step looks for that draft again.
  const [contentSent, setContentSent] = useState(0);
  const activeBrand = useBrandStore((s) => s.brands.find((b) => b.id === s.activeBrandId));
  const prompts = useMemo(
    () => allRows.filter((p) => !pendingDeletes.has(p.id)),
    [allRows, pendingDeletes],
  );

  const restoreRows = useCallback((ids: string[]) => {
    setPendingDeletes((set) => {
      const next = new Set(set);
      for (const id of ids) next.delete(id);
      return next;
    });
  }, []);

  // Past its Undo window a delete runs a few prompts per call
  // (deleteInBatches), so no statement outlives the timeout on big brands.
  // Deletes queue behind each other, one call at a time, and the bulk bar
  // shows how far the running one has got.
  const deleteQueue = useRef<Promise<void>>(Promise.resolve());
  const [deleteProgress, setDeleteProgress] = useState<{ done: number; total: number } | null>(
    null,
  );

  const runDelete = useCallback(
    async (ids: string[]) => {
      setDeleteProgress({ done: 0, total: ids.length });
      const result = await deleteInBatches(ids, deletePrompts, (done) =>
        setDeleteProgress({ done, total: ids.length }),
      );
      // Prompts still there (a call failed, or RLS left them out) come back
      // into view; the ones deleted before a failure stay deleted.
      const kept = result.keptIds.length;
      if (kept > 0) restoreRows(result.keptIds);
      if (result.failed && result.deletedIds.length === 0) {
        toast.error(tDelete('failed', { count: ids.length }));
        return;
      }
      if (result.failed) {
        toast.error(tDelete('stopped', { deleted: result.deletedIds.length, total: ids.length }), {
          description: tDelete('stoppedDescription', { kept }),
        });
      } else if (kept > 0) {
        toast.error(tDelete('notDeleted', { kept, total: ids.length }), {
          ...(result.tooLong && { description: tDelete('tooLong') }),
        });
      }
      onChanged();
    },
    [onChanged, restoreRows, tDelete],
  );

  const queueDelete = useCallback(
    (ids: string[]) => {
      const run: Promise<void> = deleteQueue.current
        .then(() => runDelete(ids))
        .catch(() => undefined)
        .then(() => {
          if (deleteQueue.current === run) setDeleteProgress(null);
        });
      deleteQueue.current = run;
    },
    [runDelete],
  );

  const undoDelete = useCallback(
    (key: string) => {
      const pending = deleteTimers.current.get(key);
      if (!pending) return;
      clearTimeout(pending.timer);
      deleteTimers.current.delete(key);
      restoreRows(pending.ids);
    },
    [restoreRows],
  );

  const deleteWithUndo = useCallback(
    (list: Prompt[]) => {
      if (list.length === 0) return;
      const ids = list.map((p) => p.id);
      const key = ids[0];
      setPendingDeletes((set) => new Set([...set, ...ids]));
      const timer = setTimeout(() => {
        deleteTimers.current.delete(key);
        queueDelete(ids);
      }, DELETE_UNDO_MS);
      deleteTimers.current.set(key, { ids, timer });
      toast(tPrompts('table.deleted', { count: ids.length }), {
        description: ids.length === 1 ? list[0].text : undefined,
        duration: DELETE_UNDO_MS,
        action: { label: tPrompts('improve.undo'), onClick: () => undoDelete(key) },
      });
    },
    [queueDelete, undoDelete, tPrompts],
  );

  // A pending delete still lands if the table unmounts inside the window
  // (switching tabs, changing brand), in the same batches, after any delete
  // already running; only an Undo or closing the page stops it.
  useEffect(() => {
    const timers = deleteTimers.current;
    const queue = deleteQueue;
    return () => {
      for (const { ids, timer } of timers.values()) {
        clearTimeout(timer);
        queue.current = queue.current
          .then(() => deleteInBatches(ids, deletePrompts))
          .then(
            () => undefined,
            () => undefined,
          );
      }
      timers.clear();
    };
  }, []);

  const toggleActive = useCallback(
    async (prompt: Prompt) => {
      try {
        const result = await setPromptActive(prompt.id, !prompt.isActive);
        if ('error' in result) {
          // Past the limit, the swap dialog offers what to pause for it.
          if (result.code === 'plan_limit' && onSwap) {
            onSwap(prompt);
            return;
          }
          // Resuming needs a free slot on the plan; the message says how many.
          toast.error(
            result.code === 'plan_limit' ? tErrors('noRoomToResume') : tErrors('updateFailed'),
            {
              description:
                result.code === 'plan_limit' ? serverError(result, result.error) : prompt.text,
            },
          );
          return;
        }
        onChanged();
        // Resumed by someone who can track: its tracking starts now, and
        // that toast says it was resumed.
        if (!prompt.isActive && trackNow) {
          trackNow.onResumed([prompt.id]);
          return;
        }
        toast.success(
          prompt.isActive
            ? tPrompts('rowMenu.paused')
            : prompt.waitingSince
              ? tWaiting('tracked')
              : tPrompts('rowMenu.resumed'),
          { description: prompt.text },
        );
      } catch (err) {
        toast.error(serverError(err, tErrors('updateFailed')));
      }
    },
    [onChanged, onSwap, tWaiting, tErrors, serverError, tPrompts, trackNow],
  );

  // Bulk Pause / Resume: one write for the selected prompts that change.
  const [bulkBusy, setBulkBusy] = useState(false);
  const setActiveFor = useCallback(
    async (list: Prompt[], isActive: boolean) => {
      const ids = list.filter((p) => p.isActive !== isActive).map((p) => p.id);
      if (ids.length === 0) return;
      setBulkBusy(true);
      const verb = isActive ? 'resume' : 'pause';
      try {
        const result = await setPromptsActive(ids, isActive).catch(() => ({
          error: 'unreachable',
        }));
        if ('error' in result) {
          // Resuming needs free slots on the plan; the message says how many.
          const planLimit = 'code' in result && result.code === 'plan_limit';
          toast.error(
            planLimit ? tErrors('noRoomToResume') : tErrors('bulkFailed', { action: verb }),
            planLimit ? { description: serverError(result, result.error) } : undefined,
          );
          return;
        }
        if (result.updated > 0) {
          // Resumed by someone who can track: tracking starts now, and that
          // toast says they were resumed.
          if (isActive && trackNow) trackNow.onResumed(ids);
          else toast.success(tPrompts('table.bulkDone', { action: verb, count: result.updated }));
        }
        if (result.updated < ids.length) {
          toast.error(
            tErrors('bulkPartial', {
              action: verb,
              failed: ids.length - result.updated,
              total: ids.length,
            }),
          );
        }
        onChanged();
      } finally {
        setBulkBusy(false);
      }
    },
    [onChanged, tErrors, serverError, tPrompts, trackNow],
  );

  // "Suggest content" (PROMPT-006): one content opportunity for a prompt,
  // against the month's content quota. The quota is read up front so the
  // menu can say when nothing is left; the server enforces it either way.
  const router = useRouter();
  const [contentUsage, setContentUsage] = useState<ContentUsage | null>(null);
  // The quota couldn't be read; the bulk bar falls back to the smallest cap.
  const [contentUsageFailed, setContentUsageFailed] = useState(false);
  const [usageVersion, setUsageVersion] = useState(0);
  const [suggestingIds, setSuggestingIds] = useState<Set<string>>(new Set());
  // Only the row menu and the bulk bar use it: read once the rows are in,
  // not before them, where it held the table's read up in the action queue.
  const [contentUsageWanted, setContentUsageWanted] = useState(false);
  if (!loading && !contentUsageWanted) setContentUsageWanted(true);
  useEffect(() => {
    if (!contentUsageWanted) return undefined;
    let cancelled = false;
    getContentUsage().then(
      (usage) => {
        if (cancelled) return;
        setContentUsage(usage);
        setContentUsageFailed(false);
      },
      () => {
        if (cancelled) return;
        setContentUsage(null);
        setContentUsageFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [activeBrandId, usageVersion, contentUsageWanted]);
  const hasOpportunityLimit =
    hasContentQuota(contentUsage) && contentUsage.opportunities.limit !== -1;
  // Without an active plan the quota reads 0 of 0: Suggest content stays
  // clickable, and opens the plan dialog.
  const contentNoPlan = isNoPlan(contentUsage, isLocked);
  const suggestDisabledReason =
    hasOpportunityLimit && !contentNoPlan && contentUsage.opportunities.remaining <= 0
      ? contentUsage.periodEnd
        ? tSuggest('limitResets', {
            date: format.dateTime(new Date(contentUsage.periodEnd), {
              month: 'short',
              day: 'numeric',
              timeZone: 'UTC',
            }),
          })
        : tSuggest('monthlyLimit')
      : null;

  const openOpportunity = useCallback(
    (id: string) => router.push(`/dashboard/content?opportunity=${id}`),
    [router],
  );
  const markSuggesting = useCallback((ids: string[], on: boolean) => {
    setSuggestingIds((set) => {
      const next = new Set(set);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }, []);

  const suggestContent = useCallback(
    async (prompt: Prompt) => {
      // Only a plan with a monthly limit has a quota to say was left alone.
      const quotaUntouched = hasOpportunityLimit ? tSuggest('quotaUntouched') : undefined;
      markSuggesting([prompt.id], true);
      const toastId = toast.loading(tSuggest('writing'), {
        description: prompt.text,
      });
      const outcome = await suggestForPrompt(prompt.id, SUGGEST_CALLS);
      markSuggesting([prompt.id], false);
      setUsageVersion((v) => v + 1);
      switch (outcome.kind) {
        case 'created':
          toast.success(tSuggest('created'), {
            id: toastId,
            description: prompt.text,
            duration: 10_000,
            action: {
              label: tSuggest('open'),
              onClick: () => openOpportunity(outcome.opportunityId),
            },
          });
          break;
        case 'existing':
          // CONTENT-004: an open suggestion already answers this prompt.
          toast.info(tSuggest('existing'), {
            id: toastId,
            description: prompt.text,
            duration: 10_000,
            action: {
              label: tSuggest('openExisting'),
              onClick: () => openOpportunity(outcome.opportunityId),
            },
          });
          break;
        case 'limited':
          toast.error(tSuggest('limited'), { id: toastId, description: prompt.text });
          break;
        case 'nothing':
          toast.info(tSuggest('nothing'), {
            id: toastId,
            // Not grouped with other prompts yet, or no answers to go on.
            description: [tSuggest('nothingWhy'), quotaUntouched].filter(Boolean).join(' '),
          });
          break;
        case 'failed':
          // A reason the API gave, in plain words (BUG-001); else what went wrong.
          if (outcome.failure && outcome.failure !== 'failed') {
            failureToast(outcome.failure, { id: toastId, description: prompt.text });
            break;
          }
          toast.error(tSuggest('failed'), {
            id: toastId,
            description: [outcome.message, quotaUntouched].filter(Boolean).join(' ') || undefined,
          });
          break;
        case 'timeout':
          toast.info(tSuggest('timeout'), {
            id: toastId,
            description: tSuggest('timeoutWhy'),
          });
          break;
      }
    },
    [failureToast, hasOpportunityLimit, markSuggesting, openOpportunity, tSuggest],
  );

  // Bulk "Suggest content": one prompt after another (runInTurn), so a
  // prompt whose group got a suggestion a moment ago is answered by that one,
  // at no cost.
  const [bulkSuggesting, setBulkSuggesting] = useState(false);
  const suggestFor = useCallback(
    async (list: Prompt[]) => {
      if (list.length === 0) return;
      setBulkSuggesting(true);
      markSuggesting(
        list.map((p) => p.id),
        true,
      );
      const toastId = toast.loading(tSuggest('writingOf', { done: 1, total: list.length }), {
        description: list[0].text,
      });
      const tally = await runInTurn(list, async (prompt, i) => {
        if (i > 0) {
          toast.loading(tSuggest('writingOf', { done: i + 1, total: list.length }), {
            id: toastId,
            description: prompt.text,
          });
        }
        const outcome = await suggestForPrompt(prompt.id, SUGGEST_CALLS);
        markSuggesting([prompt.id], false);
        return outcome;
      });
      markSuggesting(
        list.map((p) => p.id),
        false,
      );
      setBulkSuggesting(false);
      setUsageVersion((v) => v + 1);

      const summary = bulkSuggestSummary(tally, (key, values) => tBulk(key, values));
      const opened = tally.created.length > 0 ? tally.created : tally.existing;
      toast[summary.tone](summary.title, {
        id: toastId,
        description: summary.description,
        duration: 10_000,
        action:
          opened.length === 1
            ? {
                label: tally.created.length > 0 ? tSuggest('open') : tSuggest('openExisting'),
                onClick: () => openOpportunity(opened[0]),
              }
            : opened.length > 1
              ? {
                  label: tSuggest('openContent'),
                  onClick: () => router.push('/dashboard/content'),
                }
              : undefined,
      });
    },
    [markSuggesting, openOpportunity, router, tSuggest, tBulk],
  );
  const [search, setSearch] = useState('');
  // Whether the card's header is pinned at the top of the page (from md up).
  const { markerRef: toolbarMarker, stuck: toolbarStuck } = useStuck();
  // The pinned header's height: the table's own scroller is that much shorter,
  // so its pinned header row shows under the toolbar, never behind it.
  const { ref: toolbarRef, height: toolbarHeight } = useElementHeight();
  const [workFilter, setWorkFilter] = useState<'all' | 'none' | PromptWorkStatus>('all');
  // Only where the Frequency column shows: elsewhere every prompt is daily.
  const [frequencyPick, setFrequencyFilter] = useState<FrequencyFilter>('all');
  const frequencyFilter = runsShown ? frequencyPick : 'all';
  // Where the brand stands in each prompt's answers: Best, Good, Late, Missing.
  // A link may open it on one, as `?performance=lost` (Visibility's Lost and Won card).
  const performanceParam = useSearchParams().get('performance');
  const [performanceFilter, setPerformanceFilter] = useState<PerformanceFilter>(() =>
    performanceFilterOf(performanceParam),
  );
  // Lost and Won's prompts as sets, for the filter and the counts.
  const movedPrompts = useMemo(() => moveSets(moves, platformFilter), [moves, platformFilter]);
  const unsteadyRows = useMemo(
    () => unsteady && unsteadyByPrompt(unsteady, platformFilter),
    [unsteady, platformFilter],
  );
  // The funnel stage by each prompt's intent: Learn (TOFU), Compare (MOFU), Choose (BOFU).
  const [stageFilter, setStageFilter] = useState<StageFilter>('all');
  // Custom tags (#2151): all prompts, or only those carrying one.
  // Custom tags (#2151, #2378): any set of them, all or any matching.
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  const [tagMatch, setTagMatch] = useState<'all' | 'any'>('all');
  // The brand the picked tags belong to: a brand switch swaps the whole
  // roster, so the filter starts over instead of pointing at the old brand's
  // tags.
  const [tagFilterBrand, setTagFilterBrand] = useState(activeBrandId);
  // Optimistic per-row status overrides — the prompts prop belongs to the
  // parent's load cycle; a full reload for a one-column change would flash
  // the whole table.
  const [statusOverrides, setStatusOverrides] = useState<Map<string, PromptWorkStatus | null>>(
    new Map(),
  );
  const searchParams = useSearchParams();
  // The row whose Positions panel is open, and the panel's own range. They
  // live here, beside the table, so closing the panel leaves search, sort,
  // page and scroll as they were. Both are mirrored to the URL
  // (?positions=<id>&positionsRange=7d) so an open panel can be shared.
  const [positionsId, setPositionsId] = useState<string | null>(() =>
    searchParams.get('positions'),
  );
  const [positionsRange, setPositionsRange] = useState<PositionsRange>(() =>
    parsePositionsRange(searchParams, positionsPreset),
  );
  const panelWindow = useMemo(
    () =>
      resolvePromptRange(positionsRange.preset, {
        from: positionsRange.from,
        to: positionsRange.to,
      }),
    [positionsRange],
  );
  // A brand switch or reload that drops the prompt must not leave its panel up.
  const positionsRow = useMemo(
    () => (positionsId ? prompts.find((row) => row.id === positionsId) : undefined),
    [positionsId, prompts],
  );
  const openPositions = useMemo(
    () => (positionsRow ? { id: positionsRow.id, text: positionsRow.text } : null),
    [positionsRow],
  );
  // Adjust-state-during-render (as in usePagination): clear the id once the
  // list has loaded without it, so the URL drops it too.
  if (!loading && positionsId && !openPositions) setPositionsId(null);

  // The panel opens on the table's window; changing it there only moves the panel.
  // Track in more locations (PROMPT-015c), or stop tracking in some: from the
  // Locations view, a cell, a column's menu or the bulk bar. Each opener is
  // guarded, so a read-only workspace gets the upgrade dialog, not this one.
  const [addLocations, setAddLocations] = useState<{
    open: boolean;
    preset: AddLocationsPreset | null;
  }>({ open: false, preset: null });
  // Add or remove custom tags on the selected prompts (#2378), from the bulk
  // bar; each opener is guarded, as the locations dialog's.
  const [replacing, setReplacing] = useState(false);
  const serverTexts = useServerPromptTexts(server, replacing);
  const [bulkTags, setBulkTags] = useState<{
    open: boolean;
    preset: BulkTagsPreset | null;
  }>({ open: false, preset: null });
  // Add or remove platforms on the selected prompts (00564), where the plan
  // has tracking slots.
  // How often the selected prompts, or one row's, run (00638, 00659).
  // Change topic: the selected prompts, or one row's.
  const [topicFor, setTopicFor] = useState<ReadonlySet<string> | null>(null);
  const [frequencyFor, setFrequencyFor] = useState<ReadonlySet<string> | null>(null);
  const [bulkPlatforms, setBulkPlatforms] = useState<{
    open: boolean;
    preset: BulkPlatformsPreset | null;
  }>({ open: false, preset: null });
  const { visibleScrapers: platformChoices, allowedScraperIds } = useAllowedEngines(false);
  // A Locations view cell opens the panel on its location (PROMPT-015b).
  const [panelRegion, setPanelRegion] = useState<string | null>(null);
  const openPositionsPanel = useCallback(
    (
      promptId: string,
      tab: 'platforms' | 'improve' = 'platforms',
      region: string | null = null,
    ) => {
      setPanelRegion(region);
      setPositionsTab(tab);
      setPositionsRange(panelRangeFromTable(positionsPreset, positionsWindow, viewerTimeZone()));
      setPositionsId(promptId);
    },
    [positionsPreset, positionsWindow],
  );

  // Shallow URL sync, same reasoning as the page's tab sync. Reads the live
  // location rather than `searchParams`, which can lag a sibling effect's
  // replaceState in the same commit and would drop its params.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const want = positionsUrlParams(positionsId, positionsRange);
    if (Object.entries(want).every(([k, v]) => params.get(k) === v)) return;
    for (const [k, v] of Object.entries(want)) {
      if (v) params.set(k, v);
      else params.delete(k);
    }
    window.history.replaceState(null, '', `?${params.toString()}${window.location.hash}`);
  }, [positionsId, positionsRange]);

  const statusOf = useCallback(
    (p: Prompt) => (statusOverrides.has(p.id) ? statusOverrides.get(p.id)! : p.workStatus),
    [statusOverrides],
  );

  const handleStatusChange = useCallback(
    (prompt: Prompt, status: PromptWorkStatus | null) => {
      const previous = statusOverrides.has(prompt.id)
        ? statusOverrides.get(prompt.id)!
        : prompt.workStatus;
      setStatusOverrides((prev) => new Map(prev).set(prompt.id, status));
      setPromptWorkStatus(prompt.id, status).catch(() => {
        setStatusOverrides((prev) => new Map(prev).set(prompt.id, previous));
        toast.error(tPrompts('workStatus.updateFailed'));
      });
    },
    [statusOverrides, tPrompts],
  );

  const rawSort = searchParams.get('sort');
  const activeSort: AllPromptsSortKey = activeSortOf(rawSort);
  const dir: SortDir = searchParams.get('dir') === 'asc' ? 'asc' : 'desc';
  // With Late or Missing picked and no column, the furthest behind come first
  // (see compareLateness).
  const latenessOrder = isLatenessOrder(performanceFilter, rawSort, firstDays);

  // Click a header to sort: a new column starts at desc ("show me the extremes");
  // re-clicking the active column toggles desc⇄asc. Persisted to the URL so the
  // sort survives reloads and is shareable (matches the existing `tab` sync).
  // Shallow history update — same reasoning as the tab sync: pure client
  // state must not trigger an RSC round-trip that can block the action queue.
  const handleSort = useCallback(
    (key: AllPromptsSortKey) => {
      const params = new URLSearchParams(Array.from(searchParams.entries()));
      // Position is best when lowest, so it starts at asc (#1 first); topics start
      // from A and stages from the funnel's top (firstSortDir). Under the
      // furthest-behind order no column is active, so any header starts afresh.
      const nextDir: SortDir =
        activeSort === key && !latenessOrder
          ? dir === 'desc'
            ? 'asc'
            : 'desc'
          : firstSortDir(key);
      params.set('tab', 'all');
      params.set('sort', key);
      params.set('dir', nextDir);
      window.history.replaceState(null, '', `?${params.toString()}`);
    },
    [searchParams, activeSort, dir, latenessOrder],
  );

  // Picking Late or Missing sets a picked column aside, so the furthest behind
  // lead; leaving them brings that column back, unless a header was clicked
  // in between, which then stays.
  const setAsideSort = useRef<{ sort: string; dir: string | null } | null>(null);
  // Read and set at pick time, so a quick second pick sees the first.
  const performanceNow = useRef(performanceFilter);
  const changePerformance = useCallback((next: PerformanceFilter) => {
    const wasBehind = isBehind(performanceNow.current);
    performanceNow.current = next;
    setPerformanceFilter(next);
    // The link's pick is done with once another is made.
    const linked = new URLSearchParams(window.location.search);
    if (linked.has('performance')) {
      linked.delete('performance');
      window.history.replaceState(null, '', `?${linked.toString()}`);
    }
    if (wasBehind === isBehind(next)) return;
    const turningOn = isBehind(next);
    const params = new URLSearchParams(window.location.search);
    const sort = params.get('sort');
    if (turningOn && sort) {
      setAsideSort.current = { sort, dir: params.get('dir') };
      params.delete('sort');
      params.delete('dir');
      window.history.replaceState(null, '', `?${params.toString()}`);
    } else if (!turningOn && !sort && setAsideSort.current) {
      params.set('sort', setAsideSort.current.sort);
      if (setAsideSort.current.dir) params.set('dir', setAsideSort.current.dir);
      window.history.replaceState(null, '', `?${params.toString()}`);
    }
    if (!turningOn) setAsideSort.current = null;
  }, []);

  // Search, prompt status and work status first: the Performance counts are
  // out of these. The Board has no Work filter: its columns are the statuses.
  const board = layout === 'board';
  const searched = useMemo(
    () =>
      server
        ? prompts
        : searchPrompts(
            prompts,
            {
              search,
              status: statusFilter,
              work: workFilter,
              frequency: frequencyFilter,
              tags: tagFilter,
              tagMatch,
              board,
            },
            statusOf,
            now,
          ),
    [
      server,
      prompts,
      search,
      statusFilter,
      workFilter,
      frequencyFilter,
      board,
      tagFilter,
      tagMatch,
      statusOf,
      now,
    ],
  );
  // The platform filter after them: its counts are out of the search and Status.
  const onPlatform = useMemo(
    () => (server ? searched : platformPrompts(searched, platformFilter)),
    [server, searched, platformFilter],
  );
  // The source filter after it, the same way.
  const sourced = useMemo(
    () => (server ? onPlatform : originPrompts(onPlatform, sourceFilter, origins)),
    [server, onPlatform, sourceFilter, origins],
  );
  // The competitor filter after them: the prompts the one picked is ahead on.
  const rivalOn = !server && rival !== null;
  const platformed = useMemo(() => {
    if (!rivalOn || !rivalLeads) return sourced;
    const ahead = new Set(rivalLeads.find((r) => r.id === rival.id)?.promptIds);
    return sourced.filter((p) => ahead.has(p.id));
  }, [rivalOn, rival, rivalLeads, sourced]);
  const rivalCounts = useMemo(
    () => rivalLeads && countRivalLeads(rivalLeads, sourced),
    [rivalLeads, sourced],
  );
  const sourceCounts = useMemo(
    () =>
      server
        ? (serverPage?.sourceCounts ?? null)
        : origins && countOrigins(onPlatform, rosterRows, origins),
    [server, serverPage, origins, onPlatform, rosterRows],
  );
  const platformCounts = useMemo(
    () => (server ? (serverPage?.platformCounts ?? {}) : countPlatforms(searched)),
    [server, serverPage, searched],
  );
  // The platforms the plan includes, as the Positions dots list them (a large
  // brand's counts hold only those); the plan's engines when they aren't read.
  const includedPlatforms = useMemo(() => includedPlatformsOf(rosterPositions), [rosterPositions]);
  const platformItems = platformOptions(
    platformCounts,
    server
      ? Object.keys(platformCounts)
      : includedPlatforms.length > 0
        ? includedPlatforms
        : allowedScraperIds,
    platformFilter,
  );
  const platformName = platformFilter ? platformFilterLabel(platformFilter) : null;
  // A large brand's tags come with its page: none to prune by until it's read.
  const tagOptions = useMemo(
    () => (server ? (serverPage?.tagOptions ?? null) : tagOptionsOf(prompts)),
    [server, serverPage, prompts],
  );
  // A bulk removal can take the last prompt carrying a filtered tag, and the
  // popover lists only live options, so the filter would stick on a tag that
  // can't be cleared — with no tags left it would vanish while the table
  // stays empty. Prune the filter to the live options; on a brand switch,
  // start over. Adjust-state-during-render, like the positions panel above.
  if (tagFilterBrand !== activeBrandId) {
    setTagFilterBrand(activeBrandId);
    if (tagFilter.length > 0) setTagFilter([]);
  } else if (tagFilter.length > 0 && tagOptions) {
    const live = tagFilter.filter((tag) => tagOptions.includes(tag));
    if (live.length !== tagFilter.length) setTagFilter(live);
  }

  // Each prompt's funnel stage, by the intent its volume analysis read. Until
  // then, the stage it was written for, when it came from a staged suggestion,
  // By topic or setup (00610); else none.
  const stageOf = useCallback(
    (p: Prompt) => stageOfIntent(volumeByPromptId.get(p.id)?.intent) ?? p.funnelStage ?? null,
    [volumeByPromptId],
  );
  // The two menus count for each other: Performance out of the stage picked,
  // the stages out of the performance picked.
  const staged = useMemo(
    () => (server ? platformed : stagePrompts(platformed, stageFilter, stageOf)),
    [server, platformed, stageFilter, stageOf],
  );
  const stageSummary = useMemo(
    () =>
      server && serverPage
        ? serverPage.stageSummary
        : stageSummaries(
            performancePrompts(
              platformed,
              performanceFilter,
              positions,
              movedPrompts,
              unsteadyRows,
            ),
            stageOf,
            // A prompt with no answers in the range shows a dash, so it isn't averaged in.
            (p) => (visibility[p.id] ? (visibility[p.id].score ?? 0) : null),
          ),
    [
      server,
      serverPage,
      platformed,
      performanceFilter,
      positions,
      movedPrompts,
      unsteadyRows,
      stageOf,
      visibility,
    ],
  );
  const stageName = (stage: StageFilter) =>
    stage === 'all' || stage === 'none'
      ? tStage(stage)
      : tFunnel('stageLabel', {
          name: tFunnel(`stage.${stage}.name`),
          code: tFunnel(`stage.${stage}.code`),
        });
  // The trigger names the choice; the menu adds its prompts and their average
  // visibility, which wait for the volumes: until then no prompt has a stage.
  const stageItems = STAGE_FILTERS.map((value) => ({ value, label: stageName(value) }));
  const stageNumbers = (value: StageFilter) => {
    if (volumesPending) return null;
    const { count, visibility: average } = stageSummary[value];
    return average === null || value === 'all' || value === 'none'
      ? format.number(count)
      : tStage('summary', {
          count: format.number(count),
          visibility: format.number(average, { maximumFractionDigits: 0 }),
        });
  };

  const performanceCounts = useMemo(
    () =>
      server && serverPage
        ? serverPage.performanceCounts
        : countPerformance(staged, positions, movedPrompts, unsteadyRows),
    [server, serverPage, staged, positions, movedPrompts, unsteadyRows],
  );
  // The rows named only sometimes, for their label: a large brand's with its page.
  const unsteadyOf = (id: string) => (server ? serverPage?.unsteady?.[id] : unsteadyRows?.get(id));
  const unsteadyKnown = server ? Boolean(serverPage?.unsteady) : unsteadyRows !== null;
  // Lost and Won wait for their read (a large brand's come with its page);
  // Won has none for 30 days of a brand too large to read them.
  const performanceCountShown = (value: PerformanceFilter) => {
    if (value === 'unsteady') return unsteadyKnown;
    if (!isMoveFilter(value)) return true;
    return server
      ? serverPage !== null && !serverPage.partial
      : moves !== null && !(value === 'won' && moves.wonUnavailable);
  };
  // The menu's options, each with its count, as the old "Late or missing · N" read.
  const performanceItems = PERFORMANCE_FILTERS.map((value) => ({
    value,
    label:
      value === 'all'
        ? tPerformance('all')
        : tPerformance('option', {
            label: tPerformance(value),
            count: performanceCountShown(value)
              ? format.number(performanceCounts[value] ?? 0)
              : tPerformance('noCount'),
          }),
  }));
  // The menu's hint: the four places, then the period Lost and Won compare.
  const performanceTitle = [
    tPerformance('title'),
    tPerformance(`movesTitle.${movesPeriod}`),
    tPerformance('movesRule'),
    ...(!server && moves?.wonUnavailable ? [tPerformance('wonTooLarge')] : []),
    tPerformance('unsteadyRule'),
  ].join(' ');

  const filtered = useMemo(
    () =>
      server
        ? staged
        : orderPrompts(
            staged,
            { performance: performanceFilter, rawSort, dir, firstDays },
            {
              visibility,
              positions,
              demandOf: (id) => demandByPromptId.get(id)?.total ?? null,
              stageOf,
              moves: movedPrompts,
              unsteady: unsteadyRows,
            },
            now,
          ),
    [
      server,
      staged,
      performanceFilter,
      rawSort,
      dir,
      firstDays,
      visibility,
      positions,
      demandByPromptId,
      stageOf,
      movedPrompts,
      unsteadyRows,
      now,
    ],
  );
  // The one prompt to start on: a competitor leads it and the brand is
  // furthest behind there ("Fix this first").
  const fixFirstId = useMemo(
    () =>
      firstResults
        ? fixFirst(
            firstResults,
            Object.fromEntries(Object.entries(positions).map(([id, c]) => [id, c?.avg ?? null])),
          )
        : null,
    [firstResults, positions],
  );
  // The rows matching the search and filters: a large brand's, on every page.
  const matchCount = server ? (serverPage?.total ?? 0) : filtered.length;
  // A filter past the status one (performance, stage, work, tags, search, a
  // card's prompts) narrows the list: the heading counts what it shows, out of
  // the status' count ("Tracked prompts (51 of 243)"), not the status' count alone.
  const narrowed =
    platformFilter !== null ||
    sourceFilter !== null ||
    performanceFilter !== 'all' ||
    stageFilter !== 'all' ||
    workFilter !== 'all' ||
    frequencyFilter !== 'all' ||
    tagFilter.length > 0 ||
    search.trim() !== '' ||
    rivalOn;
  const listLoaded = !server || serverPage != null;

  useEffect(() => {
    exportRows.current = server ? null : filtered;
    return () => {
      exportRows.current = null;
    };
  }, [exportRows, filtered, server]);

  // Pagination for the main prompt list.  resetKey encodes every variable that
  // changes the visible row set (search text, sort column, sort direction, work
  // status filter) so usePagination jumps back to page 0 automatically when
  // any filter or sort changes — satisfying the issue's acceptance criteria.
  const promptsResetKey = `${search}::${statusFilter}::${workFilter}::${frequencyFilter}::${performanceFilter}::${platformFilter ?? 'all'}::${sourceFilter ?? 'all'}::${stageFilter}::${activeSort}::${dir}::${rivalOn ? rival.id : 'all'}`;
  // From every row, pending deletes included, so the title agrees with the
  // usage cards until a delete actually lands after its Undo window.
  const statusCounts = useMemo(
    () =>
      server
        ? (serverPage?.statusCounts ?? server.summary.statusCounts)
        : countByStatus(allRows, now),
    [server, serverPage, allRows, now],
  );
  // Rows per page, as picked under the table (Search Console's choice:
  // 50 to 1,000), kept in this browser.
  const [pageSize, setPageSize] = usePageSize('ansvisor.prompts.pageSize');
  const promptsPager = usePagination(matchCount, `${promptsResetKey}::${pageSize}`, pageSize);
  // A large brand's page holds just the rows on screen; the Board shows the
  // first BOARD_SERVER_ROWS, with a note to narrow them.
  const shownRows = server ? filtered : filtered.slice(promptsPager.start, promptsPager.end);
  const shownRowIds = layout === 'table' ? shownRows.map((p) => p.id).join(',') : '';
  useEffect(() => {
    onRowsInView?.(shownRowIds ? shownRowIds.split(',') : []);
  }, [onRowsInView, shownRowIds]);
  const tableQuery: ServerTableQuery = {
    page: board ? 0 : promptsPager.page,
    pageSize: board ? BOARD_SERVER_ROWS : pageSize,
    search: search.trim(),
    status: statusFilter,
    work: workFilter,
    ...(frequencyFilter !== 'all' && { frequency: frequencyFilter }),
    tags: tagFilter,
    tagMatch,
    stage: stageFilter,
    performance: performanceFilter,
    platform: platformFilter,
    ...(sourcesWanted ? { source: sourceFilter, sources: true } : {}),
    sort: rawSort,
    dir,
    board,
    volumes: true,
  };
  const nextServerQuery = server ? tableQuery : null;
  useEffect(() => {
    if (tableQueryRef) tableQueryRef.current = tableQuery;
  });
  if (JSON.stringify(nextServerQuery) !== JSON.stringify(serverQuery)) {
    setServerQuery(nextServerQuery);
  }

  // What Chat's side panel sees of the table (the owner's plan, item 8): the sort picked (none
  // until a header is), the search, the page of prompts on screen and how many match.
  const chatView = loading
    ? null
    : JSON.stringify({
        ...(isAllPromptsSortKey(rawSort)
          ? { sort: { key: activeSort, dir } }
          : latenessOrder
            ? { sort: { key: 'behind', dir: 'desc' } }
            : {}),
        ...(search.trim() ? { search: search.trim() } : {}),
        rows: viewRows(shownRows, (p) => ({
          ref: p.id,
          label: p.text,
        })),
        total: matchCount,
      } satisfies ChatPageView);
  useEffect(() => {
    onChatView?.(chatView ? (JSON.parse(chatView) as ChatPageView) : null);
  }, [onChatView, chatView]);
  useEffect(() => () => onChatView?.(null), [onChatView]);

  // Rows ticked for the bulk action bar: the rows on screen, so the
  // selection starts over whenever they change; or every row matching the
  // filters ("Select all N matching", owner 12-23), kept across pages and
  // reloads until a filter changes.
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const filterKey = [
    activeBrandId,
    promptsResetKey,
    regionFilter,
    positionsWindow.from,
    positionsWindow.to ?? '',
  ].join('::');
  const [matchingKey, setMatchingKey] = useState<string | null>(null);
  const allMatching = matchingKey === filterKey;
  const selectionKey = `${filterKey}::${allMatching ? 'all' : promptsPager.page}`;
  const [prevSelectionKey, setPrevSelectionKey] = useState(selectionKey);
  if (prevSelectionKey !== selectionKey) {
    setPrevSelectionKey(selectionKey);
    setSelectedIds(new Set());
  }
  const selectAllMatching = (ids: string[]) => {
    setMatchingKey(filterKey);
    setPrevSelectionKey(`${filterKey}::all`);
    setSelectedIds(new Set(ids));
  };
  // A large brand's browser has one page of the matching rows: the rest are
  // read when they are selected.
  const matching = useServerMatching(server, serverQuery, filterKey, allMatching);
  const selectAll = async () => {
    if (!server) return selectAllMatching(filtered.map((p) => p.id));
    try {
      const rows = await matching.read();
      if (rows) selectAllMatching(rows.map((p) => p.id));
    } catch (err) {
      console.error('Failed to read the matching prompts:', err);
      toast.error(tPrompts('loadError'));
    }
  };
  const clearSelection = () => {
    setMatchingKey(null);
    setSelectedIds(new Set());
  };
  const toggleRow = useCallback((id: string, on: boolean) => {
    setSelectedIds((set) => {
      const next = new Set(set);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  // Improve actions still tracked for the rows on screen (PROMPT-008), one
  // read a page: a link under the Work chip opens the Improve tab.
  const improving = useImprovingPrompts(
    activeBrandId,
    !loading && layout === 'table' && columns.includes('work') ? shownRows.map((p) => p.id) : [],
    positionsId !== null,
    improvingSeed,
  );

  // The toolbar's first line: the views, the period, focus mode and the
  // search. It stays while the rows load or fail to (the card's other
  // states), so a range just picked, or focus mode, never blinks away.
  const toolbarViews = (
    <div className="@container/toolbar min-w-0">
      {/* One line; on a phone or beside Chat the dates go under it, so the
          buttons at the right are never pushed out of the card. */}
      <div
        className="flex min-w-0 items-center gap-2 @max-[560px]/toolbar:flex-wrap"
        data-toolbar-views
      >
        <div
          role="group"
          aria-label={tLocations('view')}
          // Bigger, with an icon each, on a muted track (owner, 22 Dec 2026).
          className="inline-flex shrink-0 gap-0.5 rounded-full bg-muted p-[3px] dark:bg-muted/40"
        >
          {PROMPT_LAYOUTS.map((l) => {
            const Icon = LAYOUT_ICONS[l];
            const name = l === 'board' ? tBoard('layout') : tLocations(l);
            return (
              <button
                key={l}
                type="button"
                aria-label={name}
                aria-pressed={layout === l}
                data-guide={l === 'locations' ? 'locations-view' : undefined}
                onClick={() => changeLayout(l)}
                // Read ahead, so the Locations view opens on its data.
                onPointerEnter={l === 'locations' ? prefetchLocations : undefined}
                onFocus={l === 'locations' ? prefetchLocations : undefined}
                className={cn(
                  'inline-flex h-[34px] items-center gap-1.5 rounded-full px-4 text-sm transition-colors',
                  layout === l ? SEGMENT_ON + ' font-semibold' : SEGMENT_OFF,
                )}
              >
                <Icon className="h-4 w-4" aria-hidden />
                {/* On a phone or beside Chat only the open view keeps its name. */}
                <span className={cn(layout !== l && '@max-[640px]/toolbar:hidden')}>{name}</span>
              </button>
            );
          })}
        </div>
        {dateRange && (
          <div className="flex min-w-0 max-w-full @max-[560px]/toolbar:order-last">{dateRange}</div>
        )}
        {/* A small search button at the right that opens the field (owner,
          22 Dec 2026), with Columns and focus mode's switch just before it:
          what the table looks like is up here, what it holds is the filters'
          line (owner, 28 Dec 2026). */}
        <div
          data-search
          className="group/search ms-auto flex min-w-0 shrink items-center justify-end gap-1.5"
        >
          {layout === 'table' && (
            // An open search takes its place on a very narrow toolbar.
            <span className="contents @max-[760px]/toolbar:group-has-[input]/search:hidden">
              <ColumnsPanel
                brandId={activeBrandId}
                brandName={brandName}
                canManage={canManage}
                views={tableViews}
                onViewsChange={onTableViewsChange}
                locations={trackedLocations}
                runsShown={runsShown}
                named={namedColumns}
              />
            </span>
          )}
          {onFocusChange && <FocusModeButton on={focus} onChange={onFocusChange} />}
          <CollapsedSearch
            label={tCommon('searchPromptsLabel')}
            closeLabel={tCommon('closeSearch')}
            placeholder={tCommon('searchPrompts')}
            value={search}
            onChange={setSearch}
          />
        </div>
      </div>
    </div>
  );
  // The card in focus mode, in every state, so the menu doesn't come back
  // for a moment while the rows reload.
  const focusCard = focus ? { 'data-table-focus': true, className: FOCUS_CARD_CLASSES } : {};

  // Sorted by volume, the rows wait for the volumes rather than move when they come.
  const state = promptsTableState({
    loading:
      loading ||
      platformPending ||
      (server !== null && serverPage === null && !serverTable.failed) ||
      (!server && volumesPending && activeSort === 'volume' && !latenessOrder),
    failed: failed || (server !== null && serverPage === null && serverTable.failed),
    rows: server ? server.summary.promptCount : prompts.length,
  });
  if (state === 'loading') {
    return (
      <Card data-tour="positions" {...focusCard}>
        <CardHeader className="gap-2 pb-2">{toolbarViews}</CardHeader>
        <CardContent className="p-0">
          <PromptsTableLoading board={board} label={tCommon('loading')} />
        </CardContent>
      </Card>
    );
  }

  if (state === 'failed') {
    return (
      <Card data-tour="positions" {...focusCard}>
        <CardHeader className="gap-2 pb-2">{toolbarViews}</CardHeader>
        <CardContent className="py-14 text-center text-sm">
          <AlertCircle className="mx-auto h-9 w-9 text-destructive/60" />
          <p className="mt-2 font-medium">{tPrompts('loadError')}</p>
          <Button
            className="mt-4 gap-2"
            size="sm"
            variant="outline"
            onClick={server && !failed ? serverTable.retry : onRetry}
          >
            <RotateCw className="h-4 w-4" />
            {tCommon('retry')}
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (state === 'empty') {
    return (
      <Card>
        <CardContent className="flex flex-col items-center justify-center py-16 gap-4">
          <Layers className="h-12 w-12 text-muted-foreground/40" />
          <div className="text-center space-y-1">
            <p className="text-sm font-medium">{tPrompts('table.emptyTitle')}</p>
            <p className="text-xs text-muted-foreground">{tPrompts('table.emptyBody')}</p>
          </div>
          {onAddPrompt ? (
            <Button size="sm" className="gap-2" onClick={onAddPrompt}>
              <Plus className="h-4 w-4" />
              {tPrompts('header.addPrompt')}
            </Button>
          ) : (
            <p className="text-xs text-muted-foreground">{tManagers('addPrompts')}</p>
          )}
        </CardContent>
      </Card>
    );
  }

  const pageRows = shownRows;
  const pageIds = pageRows.map((p) => p.id);
  // From every matching row: a selection may reach past this page.
  const bulkRows = matching.rows
    ? matching.rows.filter((p) => !pendingDeletes.has(p.id))
    : filtered;
  const selectedPrompts = bulkRows.filter((p) => selectedIds.has(p.id));
  // The page is ticked and more rows match: offer them all.
  const offerAllMatching =
    layout === 'table' &&
    pageIds.length > 0 &&
    matchCount > pageIds.length &&
    allSelected(pageIds, selectedIds);
  const bulkResumeQuota = resumeQuota(selectedPrompts, locationQuota);
  // The selected prompts Track now can start: active, with no answers yet.
  const trackable = trackNow ? selectedPrompts.filter((p) => trackNow.noAnswers.has(p.id)) : [];
  // A delete that fits in one call is over before the bar could say so.
  const showDeleteProgress = deleteProgress !== null && deleteProgress.total > PROMPT_DELETE_BATCH;

  // The columns, by id, in today's order; the view picks and orders them (PROMPT-015a).
  const headCells: Record<PromptColumnId, React.ReactNode> = {
    topic: (
      <SortableHead
        key="topic"
        tooltip={tTips('topic')}
        sortKey="topic"
        activeSort={latenessOrder ? null : activeSort}
        dir={dir}
        onSort={handleSort}
      >
        {tColumns('labels.topic')}
      </SortableHead>
    ),
    stage: (
      <SortableHead
        key="stage"
        centered
        tooltip={tTips('stage')}
        sortKey="stage"
        activeSort={latenessOrder ? null : activeSort}
        dir={dir}
        onSort={handleSort}
      >
        {tColumns('labels.stage')}
      </SortableHead>
    ),
    status: (
      <ColHead key="status" centered tooltip={tTips('status')}>
        {tColumns('labels.status')}
      </ColHead>
    ),
    platforms: (
      <ColHead key="platforms" tooltip={tTips('platforms')}>
        {tColumns('labels.platforms')}
      </ColHead>
    ),
    perDay: (
      <ColHead key="perDay" centered tooltip={tTips('perDay')}>
        {tColumns('labels.perDay')}
      </ColHead>
    ),
    work: (
      <ColHead key="work" centered tooltip={tTips('work')}>
        {tColumns('labels.work')}
      </ColHead>
    ),
    visibility: (
      <SortableHead
        key="visibility"
        centered
        tooltip={tTips('visibility', { range: rangeLabel })}
        sortKey="visibility"
        activeSort={latenessOrder ? null : activeSort}
        dir={dir}
        onSort={handleSort}
      >
        {tColumns('labels.visibility')}
      </SortableHead>
    ),
    mentions: (
      <SortableHead
        key="mentions"
        centered
        tooltip={tTips('mentions', { range: rangeLabel })}
        sortKey="mentions"
        activeSort={latenessOrder ? null : activeSort}
        dir={dir}
        onSort={handleSort}
      >
        {tColumns('labels.mentions')}
      </SortableHead>
    ),
    citations: (
      <SortableHead
        key="citations"
        centered
        tooltip={tTips('citations', { range: rangeLabel })}
        sortKey="citations"
        activeSort={latenessOrder ? null : activeSort}
        dir={dir}
        onSort={handleSort}
      >
        {tColumns('labels.citations')}
      </SortableHead>
    ),
    positions: (
      <SortableHead
        key="positions"
        className="ps-8"
        tooltip={tTips('positions', { range: rangeLabel })}
        sortKey="position"
        activeSort={latenessOrder ? null : activeSort}
        dir={dir}
        onSort={handleSort}
      >
        {tColumns('labels.positions')}
      </SortableHead>
    ),
    citationPosition: (
      <ColHead
        key="citationPosition"
        centered
        tooltip={tTips('citationPosition', { range: rangeLabel })}
      >
        {tColumns('labels.citationPosition')}
      </ColHead>
    ),
    volume: (
      <SortableHead
        key="volume"
        tooltip={tTips('volume')}
        sortKey="volume"
        activeSort={latenessOrder ? null : activeSort}
        dir={dir}
        onSort={handleSort}
      >
        {tColumns('labels.volume')}
      </SortableHead>
    ),
    competition: (
      <ColHead key="competition" centered tooltip={tTips('competition')}>
        {tColumns('labels.competition')}
      </ColHead>
    ),
    runs: (
      <SortableHead
        key="runs"
        centered
        tooltip={tTips('runs', { range: rangeLabel })}
        sortKey="runs"
        activeSort={latenessOrder ? null : activeSort}
        dir={dir}
        onSort={handleSort}
      >
        {tColumns('labels.runs')}
      </SortableHead>
    ),
    source: (
      <ColHead key="source" tooltip={tTips('source')}>
        {tColumns('labels.source')}
      </ColHead>
    ),
    added: (
      <SortableHead
        key="added"
        centered
        tooltip={tTips('added')}
        sortKey="added"
        activeSort={latenessOrder ? null : activeSort}
        dir={dir}
        onSort={handleSort}
      >
        {tColumns('added')}
      </SortableHead>
    ),
    lastRun: (
      <SortableHead
        key="lastRun"
        centered
        tooltip={tTips('lastRun')}
        sortKey="lastRun"
        activeSort={latenessOrder ? null : activeSort}
        dir={dir}
        onSort={handleSort}
      >
        {tColumns('labels.lastRun')}
      </SortableHead>
    ),
  };

  // Active + New is how the table opens, and All hides nothing: neither counts as a filter.
  const statusOn = statusFilter !== 'tracked' && statusFilter !== 'all';
  const filtersOn =
    statusOn ||
    performanceFilter !== 'all' ||
    platformFilter !== null ||
    sourceFilter !== null ||
    rivalOn ||
    stageFilter !== 'all' ||
    tagFilter.length > 0 ||
    (!board && workFilter !== 'all') ||
    frequencyFilter !== 'all' ||
    search.trim() !== '';
  const rivalAhead =
    rivalOn && !(rivalSaidAbove && !platformFilter)
      ? rivalCounts?.find((r) => r.id === rival.id)
      : undefined;
  /** The table or the location matrix as a picture; the Board is a place to work, not a chart. */
  const picture = (card: string) => (
    <CardImageScope
      range={[imageRange, regionFilter && regionLabel(regionFilter, locale)]
        .filter(Boolean)
        .join(' · ')}
    >
      <CardImage card={card} />
    </CardImageScope>
  );
  // What a named view keeps (#4238): every choice above the table, and its
  // sort. The date range isn't in it: a view opens on the dates picked now.
  const pickedState: PromptViewState = {
    platform: platformFilter,
    region: regionFilter,
    // How the table opens is no choice, in a view's words 'tracked'.
    status: statusFilter === openStatus ? 'tracked' : statusFilter,
    performance: performanceFilter,
    source: sourceFilter,
    stage: stageFilter,
    rival: rival?.id ?? null,
    tags: tagFilter,
    tagMatch,
    work: workFilter,
    frequency: frequencyPick,
    search,
    sort: isAllPromptsSortKey(rawSort) ? { key: rawSort, dir } : null,
  };
  const pickedFilters = promptViewFilters(pickedState);
  const nothingPicked = Object.keys(pickedFilters).length === 0;
  /** A view as it can open now: without what the brand no longer has. */
  const openable = (view: SavedView) => {
    const state = promptViewState(view.config.filters);
    return withoutGone(state, {
      tags: tagOptions,
      regions,
      rival: !server && state.rival !== null && savedViews.rivals?.[state.rival] !== undefined,
    });
  };
  const opened = openedView && openable(openedView);
  const viewChanged =
    openedView !== null &&
    opened !== null &&
    (!sameFilters(promptViewFilters(opened.state), pickedFilters) ||
      (namedColumns !== undefined &&
        !sameView(readColumnsView(openedView.config.columns) ?? columnsView, columnsView)));
  const putOnTable = (state: PromptViewState) => {
    onStatusFilterChange(state.status === 'tracked' ? openStatus : state.status);
    onRegionFilterChange(state.region);
    onRivalChange?.(
      state.rival ? { id: state.rival, name: savedViews.rivals?.[state.rival] ?? '' } : null,
    );
    setPlatformFilter(state.platform);
    setAsideSort.current = null;
    performanceNow.current = state.performance;
    setPerformanceFilter(state.performance);
    setSourceFilter(state.source);
    setStageFilter(state.stage);
    setTagFilter(state.tags);
    setTagMatch(state.tagMatch);
    setWorkFilter(state.work);
    setFrequencyFilter(state.frequency);
    setSearch(state.search);
    // A null state, as every sort here: Next then hands the new sort to the table.
    const params = new URLSearchParams(window.location.search);
    const want = {
      platform: state.platform,
      performance: null,
      sort: state.sort?.key ?? null,
      dir: state.sort?.dir ?? null,
    };
    for (const [key, value] of Object.entries(want)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    window.history.replaceState(null, '', `?${params.toString()}${window.location.hash}`);
  };
  const openView = (view: SavedView | null) => {
    savedViews.open(view);
    putOnTable(view ? openable(view).state : EMPTY_PROMPT_VIEW);
    setViewColumns(view?.config.columns ? readColumnsView(view.config.columns) : null);
  };
  // The ready views (READY_PROMPT_VIEWS): one is open while the picks are the
  // same as its own, however they were made. It opens with nothing else picked,
  // so its count holds only while nothing else narrows the table.
  const readyOpen = openedView
    ? null
    : (READY_PROMPT_VIEWS.find(
        (view) =>
          readyMenu.shown?.includes(view.id) &&
          sameFilters(promptViewFilters(readyViewState(view)), pickedFilters),
      ) ?? null);
  const openReadyView = (id: string) => {
    const view = READY_PROMPT_VIEWS.find((v) => v.id === id);
    if (!view) return;
    savedViews.open(null);
    putOnTable(readyViewState(view));
    setViewColumns(null);
  };
  const nothingElsePicked =
    Object.keys(promptViewFilters({ ...pickedState, performance: 'all', stage: 'all', sort: null }))
      .length === 0;
  const readyCount = (view: ReadyPromptView | null): string | null => {
    if (!nothingElsePicked || (server && !serverPage)) return null;
    const { performance = 'all', stage = 'all' } = view?.picks ?? {};
    if (!performanceCountShown(performance) || (stage !== 'all' && volumesPending)) return null;
    // Performance is counted out of the stage picked; a large brand's rows
    // aren't all here to count another stage's.
    if (stage === stageFilter) return format.number(performanceCounts[performance]);
    if (server) return null;
    return format.number(
      countPerformance(
        stagePrompts(platformed, stage, stageOf),
        positions,
        movedPrompts,
        unsteadyRows,
      )[performance],
    );
  };
  const describeState = (state: PromptViewState): string[] => {
    const chip = (name: string, value: string) => tChips('chip', { name, value });
    return [
      ...(state.platform ? [chip(tChips('platform'), platformFilterLabel(state.platform))] : []),
      ...(state.region ? [chip(tViews('location'), regionLabel(state.region, locale))] : []),
      ...(state.status !== 'tracked' ? [chip(tStatus('label'), statusLabel(state.status))] : []),
      ...(state.performance !== 'all'
        ? [chip(tPerformance('label'), tPerformance(state.performance))]
        : []),
      ...(state.source ? [chip(tColumns('labels.source'), sourceName(state.source))] : []),
      ...(state.stage !== 'all' ? [chip(tChips('stage'), stageName(state.stage))] : []),
      ...(state.rival
        ? [
            chip(
              tRival('label'),
              savedViews.rivals?.[state.rival] ??
                (rival?.id === state.rival ? rival.name : tViews('removed')),
            ),
          ]
        : []),
      ...(state.tags.length > 0 ? [chip(tChips('tags'), state.tags.join(', '))] : []),
      ...(state.work !== 'all'
        ? [chip(tChips('work'), tPrompts(WORK_FILTER_LABELS[state.work]))]
        : []),
      ...(state.frequency !== 'all'
        ? [chip(tColumns('labels.perDay'), tPrompts(`frequency.${state.frequency}`))]
        : []),
      ...(state.search.trim() ? [chip(tViews('search'), state.search.trim())] : []),
      ...(state.sort
        ? [
            chip(
              tViews('sort'),
              `${tColumns(`labels.${state.sort.key === 'position' ? 'positions' : state.sort.key}`)} ${state.sort.dir === 'asc' ? '↑' : '↓'}`,
            ),
          ]
        : []),
    ];
  };
  const gone = opened?.gone;
  const goneNames = gone
    ? [
        ...(gone.tags.length > 0
          ? [tChips('chip', { name: tChips('tags'), value: gone.tags.join(', ') })]
          : []),
        ...(gone.region
          ? [
              tChips('chip', {
                name: tViews('location'),
                value: regionLabel(gone.region, locale),
              }),
            ]
          : []),
        ...(gone.rival ? [tRival('label')] : []),
      ]
    : [];
  const pickedRivalName = rival ? { [rival.id]: rival.name } : {};

  const saveView: SaveProps = {
    brandName,
    canManage,
    holds: describeState(pickedState),
    onSave: async ({ name, shared, columns: withColumns }) => {
      const saved = await savedViews.create(
        {
          name,
          shared,
          config: {
            filters: pickedFilters,
            ...(withColumns && { columns: columnsView }),
          },
        },
        pickedRivalName,
      );
      if (saved) setViewColumns(withColumns ? columnsView : null);
      return saved;
    },
  };

  const clearFilters = () => {
    // Everything off is no view: the open one stays as it was saved.
    savedViews.open(null);
    if (statusOn) onStatusFilterChange(openStatus);
    changePerformance('all');
    changePlatform(null);
    setSourceFilter(null);
    onRivalChange?.(null);
    setStageFilter('all');
    setWorkFilter('all');
    setFrequencyFilter('all');
    setTagFilter([]);
    setSearch('');
  };

  return (
    // overflow-clip, not hidden: the card still rounds its corners, and its
    // header can pin to the page's scroller. From md up the header (the
    // toolbar and the count) stays at the top while the page scrolls (owner,
    // 22 Dec 2026); the table's own header pins under it, in its scroller.
    // That scroller is capped to the screen less the pinned header and what
    // sits around the table (the page's 1.5rem top and bottom padding, the
    // pager, the card's 1rem bottom padding: 7.5rem, plus 0.5rem slack), so
    // with the page scrolled to the end its header row sits just under the
    // toolbar instead of behind it (23 Dec 2026).
    <Card
      data-tour="positions"
      data-toolbar-stuck={(!focus && toolbarStuck) || undefined}
      // The page's shell reads it (globals.css): the menu steps aside, the
      // main column loses its padding and its scroll.
      data-table-focus={focus || undefined}
      style={{ '--toolbar-h': `${toolbarHeight}px` } as CSSProperties}
      className={cn(
        'overflow-clip pt-0 [&>[data-slot=card-header]]:bg-card [&>[data-slot=card-header]]:pt-4',
        focus
          ? FOCUS_CARD_CLASSES
          : 'md:[&_[data-slot=table-container]]:max-h-[calc(100dvh_-_var(--toolbar-h,0px)_-_8rem)] md:[&>[data-slot=card-header]]:sticky md:[&>[data-slot=card-header]]:top-0 md:[&>[data-slot=card-header]]:z-20 md:data-[toolbar-stuck]:[&>[data-slot=card-header]]:rounded-none md:data-[toolbar-stuck]:[&>[data-slot=card-header]]:shadow-[0_6px_12px_-8px_rgb(0_0_0/0.18)] dark:md:data-[toolbar-stuck]:[&>[data-slot=card-header]]:shadow-[0_6px_12px_-8px_rgb(0_0_0/0.6)]',
      )}
    >
      {/* Out of the card's flow (no extra gap): only marks where the header starts. */}
      <div ref={toolbarMarker} aria-hidden data-toolbar-marker className="absolute h-px w-px" />
      {/* The filters first, then what they show: the count, the status
          filter's note and, at the right, the quiet notes. The line sits
          apart from the filters, with the table. */}
      <CardHeader ref={toolbarRef} className="gap-2 pb-2">
        {/* Two lines that never wrap (owner, 22 Dec 2026): the views and the
            table's own buttons, then only filters and, pinned at the right,
            Suggest prompts. Filters that don't fit move, from the end, into More.
            On a phone Suggest prompts goes under them rather than over them. */}
        {/* min-w-0: at 1024px the row shrinks inside the card instead of
            pushing Suggest prompts past its edge. */}
        <div
          className="@container/filters flex min-w-0 flex-col gap-2"
          data-filter-row
          data-card-image="skip"
        >
          {toolbarViews}
          <div
            className="flex min-w-0 items-center gap-1.5 @max-[560px]/filters:flex-wrap"
            data-toolbar-filters
          >
            <FilterOverflow
              pinned={2}
              filters={[
                // Named views (#4238), before the filters they set.
                {
                  key: 'views',
                  active: openedView !== null || readyOpen !== null,
                  node: (
                    <SavedViewsMenu
                      saved={savedViews}
                      ready={READY_PROMPT_VIEWS.map((view) => ({
                        id: view.id,
                        name: tViews(`readyPrompts.${view.id}`),
                        holds: describeState(readyViewState(view)).join(' · '),
                        count: readyCount(view),
                      }))}
                      readyMenu={readyMenu as ReadyViewsState}
                      readyOpen={readyOpen?.id ?? null}
                      onOpenReady={openReadyView}
                      allCount={readyCount(null)}
                      save={saveView}
                      allLabel={tViews('allPrompts')}
                      plain={nothingPicked}
                      changed={viewChanged}
                      describe={(view) => describeState(promptViewState(view.config.filters))}
                      onOpen={openView}
                      triggerClass={filterTriggerClass}
                    />
                  ),
                },
                // With no platform to pick (none of the prompts' engines read yet), none.
                ...(platformItems.length > 0
                  ? [
                      {
                        key: 'platform',
                        active: platformFilter !== null,
                        node: (
                          <PlatformFilter
                            value={platformFilter}
                            options={platformItems}
                            onChange={changePlatform}
                          />
                        ),
                      },
                    ]
                  : []),
                ...(locationFilter
                  ? [{ key: 'location', active: locationFilterActive, node: locationFilter }]
                  : []),
                {
                  key: 'status',
                  active: statusOn,
                  node: (
                    <Select
                      value={statusFilter}
                      onValueChange={(v) =>
                        onStatusFilterChange((v as PromptStatusFilter | null) ?? 'all')
                      }
                      items={STATUS_FILTERS.map((value) => ({ value, label: statusLabel(value) }))}
                    >
                      {/* Each filter is as wide as its choice (owner, 12 Dec 2026). Status
                          always says its choice: it starts on Active + New. */}
                      <SelectTrigger
                        className={filterTriggerClass(statusOn)}
                        aria-label={tStatus('label')}
                      >
                        <SelectValue>
                          {(value) => (
                            <FilterText
                              name={tStatus('label')}
                              value={statusLabel(value as PromptStatusFilter)}
                              on={statusOn}
                            />
                          )}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {STATUS_FILTERS.map((value) => (
                          <SelectItem key={value} value={value}>
                            {statusLabel(value)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ),
                },
                {
                  key: 'performance',
                  active: performanceFilter !== 'all',
                  node: (
                    <Select
                      value={performanceFilter}
                      onValueChange={(v) =>
                        changePerformance((v as PerformanceFilter | null) ?? 'all')
                      }
                      items={performanceItems}
                    >
                      <SelectTrigger
                        className={filterTriggerClass(performanceFilter !== 'all')}
                        aria-label={tPerformance('label')}
                        title={performanceTitle}
                      >
                        <SelectValue>
                          {(value) => (
                            <FilterText
                              name={tPerformance('label')}
                              value={
                                value === 'all'
                                  ? undefined
                                  : performanceItems.find((item) => item.value === value)?.label
                              }
                            />
                          )}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {performanceItems.map((item) => (
                          <SelectItem key={item.value} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ),
                },
                {
                  key: 'source',
                  active: sourceFilter !== null,
                  node: (
                    <SourceFilter
                      value={sourceFilter}
                      counts={sourceCounts}
                      loading={originsLoading}
                      onOpen={() => setSourceMenuOpened(true)}
                      onChange={setSourceFilter}
                    />
                  ),
                },
                {
                  key: 'stage',
                  active: stageFilter !== 'all',
                  node: (
                    <Select
                      value={stageFilter}
                      onValueChange={(v) => setStageFilter((v as StageFilter | null) ?? 'all')}
                      items={stageItems}
                    >
                      <SelectTrigger
                        className={filterTriggerClass(stageFilter !== 'all')}
                        aria-label={tFunnel('filter')}
                        title={tStage('title')}
                      >
                        <SelectValue>
                          {(value) => (
                            <FilterText
                              name={tChips('stage')}
                              value={value === 'all' ? undefined : stageName(value as StageFilter)}
                            />
                          )}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {stageItems.map((item) => (
                          <Fragment key={item.value}>
                            {item.value === 'none' && <SelectSeparator />}
                            <SelectItem
                              value={item.value}
                              title={
                                item.value === 'all'
                                  ? undefined
                                  : item.value === 'none'
                                    ? tStage('noneHint')
                                    : tFunnel(`stage.${item.value}.hint`)
                              }
                            >
                              <span>{item.label}</span>
                              {stageNumbers(item.value) !== null && (
                                <span
                                  data-stage-numbers
                                  className="ms-auto ps-4 text-xs text-muted-foreground tabular-nums"
                                >
                                  {stageNumbers(item.value)}
                                </span>
                              )}
                            </SelectItem>
                            {item.value === 'all' && <SelectSeparator />}
                          </Fragment>
                        ))}
                      </SelectContent>
                    </Select>
                  ),
                },
                // Right before More (owner, 29 Dec 2026).
                ...(!server && onRivalChange
                  ? [
                      {
                        key: 'rival',
                        active: rivalOn,
                        node: (
                          <RivalFilter
                            value={rival}
                            counts={rivalCounts}
                            loading={rivalsLoading}
                            onOpen={() => setRivalMenuOpened(true)}
                            onChange={onRivalChange}
                          />
                        ),
                      },
                    ]
                  : []),
                // Tags, Work and Frequency are always in More (owner, 28 Dec 2026).
                ...((tagOptions ?? tagFilter).length > 0
                  ? [
                      {
                        key: 'tags',
                        inMore: true,
                        active: tagFilter.length > 0,
                        node: (
                          <TagFilter
                            tagOptions={tagOptions ?? tagFilter}
                            tagFilter={tagFilter}
                            tagMatch={tagMatch}
                            onFilterChange={setTagFilter}
                            onMatchChange={setTagMatch}
                          />
                        ),
                      },
                    ]
                  : []),
                // The Board has no Work filter: its columns are the work statuses.
                ...(board
                  ? []
                  : [
                      {
                        key: 'work',
                        inMore: true,
                        active: workFilter !== 'all',
                        node: (
                          <Select
                            value={workFilter}
                            onValueChange={(v) => setWorkFilter((v as typeof workFilter) ?? 'all')}
                          >
                            <SelectTrigger
                              className={filterTriggerClass(workFilter !== 'all')}
                              aria-label={tPrompts('filterChips.work')}
                            >
                              <SelectValue>
                                {(value) => (
                                  <FilterText
                                    name={tChips('work')}
                                    value={
                                      value && value !== 'all'
                                        ? tPrompts(
                                            WORK_FILTER_LABELS[value as string] ?? 'workFilter.all',
                                          )
                                        : undefined
                                    }
                                  />
                                )}
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              {Object.entries(WORK_FILTER_LABELS).map(([value, key]) => (
                                <SelectItem key={value} value={value}>
                                  {tPrompts(key)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ),
                      },
                    ]),
                ...(runsShown
                  ? [
                      {
                        key: 'frequency',
                        inMore: true,
                        active: frequencyFilter !== 'all',
                        node: (
                          <Select
                            value={frequencyFilter}
                            onValueChange={(v) =>
                              setFrequencyFilter((v as FrequencyFilter | null) ?? 'all')
                            }
                          >
                            <SelectTrigger
                              className={filterTriggerClass(frequencyFilter !== 'all')}
                              aria-label={tColumns('labels.perDay')}
                            >
                              <SelectValue>
                                {(value) => (
                                  <FilterText
                                    name={tColumns('labels.perDay')}
                                    value={
                                      value === 'daily' || value === 'weekly'
                                        ? tPrompts(`frequency.${value}`)
                                        : undefined
                                    }
                                  />
                                )}
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="all">{tPrompts('frequency.all')}</SelectItem>
                              <SelectItem value="daily">{tPrompts('frequency.daily')}</SelectItem>
                              <SelectItem value="weekly">{tPrompts('frequency.weekly')}</SelectItem>
                            </SelectContent>
                          </Select>
                        ),
                      },
                    ]
                  : []),
              ]}
            />
            {onSuggestPrompts && (
              <Tooltip>
                {/* Shown at once: the browser's own note waits, and few saw it. */}
                <TooltipTrigger
                  delay={150}
                  closeDelay={0}
                  render={
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-action="prompts.suggestPrompts"
                      onClick={onSuggestPrompts}
                      className={cn('ms-auto h-8 shrink-0 gap-1.5 text-xs', GOLD_BUTTON)}
                    />
                  }
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  {tPrompts('suggestButton.label')}
                  {suggestionCount ? (
                    <span className="rounded-full bg-[color-mix(in_oklab,var(--gold)_22%,var(--card))] px-1.5 py-px text-[11px] font-semibold tabular-nums">
                      {tPrompts('suggestButton.ready', { count: suggestionCount })}
                    </span>
                  ) : null}
                </TooltipTrigger>
                <TooltipContent side="bottom">{tPrompts('suggestButton.title')}</TooltipContent>
              </Tooltip>
            )}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <CardTitle className="text-sm font-medium">
              {statusFilter === 'waiting'
                ? tWaiting('table', { count: format.number(statusCounts.waiting) })
                : statusFilter === 'all'
                  ? tUsage('table.all', {
                      count:
                        narrowed && listLoaded
                          ? tUsage('table.shownOf', {
                              shown: format.number(matchCount),
                              count: format.number(statusCounts.all),
                            })
                          : format.number(statusCounts.all),
                    })
                  : // What the table shows out of all the brand's prompts (owner, 22 Dec 2026).
                    tUsage('table.ofAll', {
                      shown: format.number(
                        narrowed && listLoaded ? matchCount : statusCounts[statusFilter],
                      ),
                      count: format.number(statusCounts.all),
                    })}
            </CardTitle>
            {platformName && (
              <span data-platform-hint className="inline-flex self-center">
                <InfoTip
                  content={[
                    tPlatform('hint', { platform: platformName }),
                    ...(regionFilter ? [tPlatform('noVisibilityForLocation')] : []),
                  ].join(' ')}
                />
              </span>
            )}
            {/* Where the line above the table doesn't say it. */}
            {rivalAhead && (
              <span data-rival-ahead className="text-xs text-muted-foreground">
                {tFirstResults('rival', rivalAhead)}
              </span>
            )}
            {/* Each filter says its own choice; here is only the way out of them all. */}
            {filtersOn && (
              <button
                type="button"
                data-clear-filters
                onClick={clearFilters}
                className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
              >
                {tChips('clear')}
              </button>
            )}
            <SavedViewLine
              open={openedView !== null}
              changed={viewChanged}
              canUpdate={openedView !== null && (!openedView.shared || canManage)}
              canSave={!nothingPicked}
              gone={goneNames}
              busy={savedViews.busy}
              onUpdate={() =>
                openedView &&
                void savedViews.update(
                  openedView,
                  {
                    config: {
                      filters: pickedFilters,
                      ...(namedColumns && { columns: columnsView }),
                    },
                  },
                  pickedRivalName,
                )
              }
              onUndo={() => openView(openedView)}
              {...saveView}
            />
          </div>
          <div className="ms-auto flex items-center gap-1.5">
            <div
              className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1"
              data-notices
              data-card-image="skip"
            >
              {notices}
            </div>
            {layout === 'table' && pageRows.length > 0 && picture('prompts')}
          </div>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {onEditPrompt && !board && (selectedPrompts.length > 0 || showDeleteProgress) && (
          <BulkActionBar
            count={selectedPrompts.length}
            activeCount={selectedPrompts.filter((p) => p.isActive).length}
            busy={bulkBusy || bulkSuggesting}
            suggesting={bulkSuggesting}
            suggestBlockedReason={
              suggestDisabledReason ??
              (!bulkSuggesting && suggestingIds.size > 0
                ? tPrompts('table.waitForSuggestion')
                : bulkSuggestBlock(
                    selectedPrompts.length,
                    contentUsage,
                    { unavailable: contentUsageFailed, isLocked },
                    (key, values) => tBulk(key, values),
                  ))
            }
            deleting={showDeleteProgress ? deleteProgress : null}
            trackNowCount={trackable.length}
            trackNowBusy={trackNow?.busy ?? false}
            onTrackNow={trackNow ? () => trackNow.onTrack(trackable) : undefined}
            onPause={guard(() => void setActiveFor(selectedPrompts, false), {
              action: tActions('pausePrompts'),
            })}
            onResume={guard(() => void setActiveFor(selectedPrompts, true), {
              action: tActions('resumePrompts'),
            })}
            resumeQuota={bulkResumeQuota}
            resumeUpgrade={
              locationQuota ? (
                <PlanLimitButtons planId={locationQuota.planId} source="resume" size="sm" />
              ) : undefined
            }
            onSuggestContent={guard(() => void suggestFor(selectedPrompts), {
              action: tActions('suggestContent'),
            })}
            onFrequency={
              frequencyChoices
                ? guard(() => setFrequencyFor(new Set(selectedIds)), {
                    action: tActions('setFrequency'),
                  })
                : undefined
            }
            onAddLocations={guard(() => setAddLocations({ open: true, preset: { mode: 'add' } }), {
              action: tActions('changeLocations'),
            })}
            onRemoveLocations={guard(
              () => setAddLocations({ open: true, preset: { mode: 'remove' } }),
              { action: tActions('removeLocations') },
            )}
            onReplace={guard(() => setReplacing(true), { action: tActions('editPrompts') })}
            onTopic={guard(() => setTopicFor(new Set(selectedIds)), {
              action: tActions('changeTopic'),
            })}
            onAddTags={guard(() => setBulkTags({ open: true, preset: { mode: 'add' } }), {
              action: tActions('changeTags'),
            })}
            onRemoveTags={guard(() => setBulkTags({ open: true, preset: { mode: 'remove' } }), {
              action: tActions('removeTags'),
            })}
            onAddPlatforms={
              slots
                ? guard(() => setBulkPlatforms({ open: true, preset: { mode: 'add' } }), {
                    action: tActions('changePlatforms'),
                  })
                : undefined
            }
            onRemovePlatforms={
              slots
                ? guard(() => setBulkPlatforms({ open: true, preset: { mode: 'remove' } }), {
                    action: tActions('changePlatforms'),
                  })
                : undefined
            }
            onDelete={guard(() => setConfirmDelete(selectedPrompts), {
              action: tActions('deletePrompts'),
            })}
            onClear={clearSelection}
          />
        )}
        {onEditPrompt && offerAllMatching && (
          <div
            data-slot="select-all-matching"
            data-card-image="skip"
            className="flex flex-wrap items-center justify-center gap-x-2 border-b bg-muted/40 px-6 py-2 text-xs text-muted-foreground"
          >
            {selectedPrompts.length < (allMatching ? bulkRows.length : matchCount) ? (
              <>
                <span>{tPrompts('table.pageSelected', { count: pageIds.length })}</span>
                <button
                  type="button"
                  className="font-medium text-foreground underline-offset-2 hover:underline"
                  disabled={matching.reading}
                  onClick={() => void selectAll()}
                >
                  {tPrompts('table.selectAllMatching', { count: matchCount })}
                </button>
              </>
            ) : (
              <>
                <span>{tPrompts('table.allMatchingSelected', { count: bulkRows.length })}</span>
                <button
                  type="button"
                  className="font-medium text-foreground underline-offset-2 hover:underline"
                  onClick={clearSelection}
                >
                  {tPrompts('table.clearSelection')}
                </button>
              </>
            )}
          </div>
        )}
        {layout === 'locations' ? (
          <LocationMatrix
            brandId={activeBrandId}
            rows={filtered}
            pageRows={pageRows}
            window={positionsWindow}
            picture={pageRows.length > 0 && picture('prompt-locations')}
            onOpenCell={(promptId, region) => openPositionsPanel(promptId, 'platforms', region)}
            onTrack={
              onEditPrompt
                ? guard(
                    (prompt: Prompt, region: string) =>
                      setAddLocations({
                        open: true,
                        preset: { promptId: prompt.id, locations: [region] },
                      }),
                    { action: tActions('changeLocations') },
                  )
                : undefined
            }
            onStopTracking={
              onEditPrompt
                ? guard(
                    (prompt: Prompt | null, region: string) =>
                      setAddLocations({
                        open: true,
                        preset: { mode: 'remove', promptId: prompt?.id, locations: [region] },
                      }),
                    { action: tActions('removeLocations') },
                  )
                : undefined
            }
            onAddLocations={
              onEditPrompt
                ? guard(() => setAddLocations({ open: true, preset: null }), {
                    action: tActions('changeLocations'),
                  })
                : undefined
            }
          />
        ) : board ? (
          filtered.length > 0 && (
            <div className="px-4 pb-4 pt-1 sm:px-6">
              {server && matchCount > BOARD_SERVER_ROWS && (
                <p data-board-first-shown className="pb-2 text-xs text-muted-foreground">
                  {tBoard('firstShown', {
                    shown: format.number(BOARD_SERVER_ROWS),
                    total: format.number(matchCount),
                  })}
                </p>
              )}
              <PromptBoard
                prompts={filtered}
                statusOf={statusOf}
                visibility={visibility}
                positions={positions}
                onStatusChange={
                  onEditPrompt
                    ? guard(
                        (prompt: Prompt, status: PromptWorkStatus | null) =>
                          handleStatusChange(prompt, status),
                        { action: tActions('setWorkStatus') },
                      )
                    : undefined
                }
              />
            </div>
          )
        ) : (
          <Table
            stickyHeader
            stickyFirstColumn
            scrollHint
            aria-rowcount={pageRows.length + 1}
            // Set widths: read from the rows drawn, the columns moved as it scrolled.
            className="table-fixed"
            style={{ minWidth: tableWidths.minWidth + (runRows ? TODAY_COLUMN : 0) }}
          >
            {latenessOrder && (
              <TableCaption className="sr-only">{tPerformance('order')}</TableCaption>
            )}
            <TableWidths
              widths={runRows ? [TODAY_COLUMN, ...tableWidths.widths] : tableWidths.widths}
            />
            <TableHeader>
              <TableRow>
                <TableHead className="group/head ps-6">
                  {onEditPrompt ? (
                    <div className="flex items-center gap-3">
                      <Checkbox
                        checked={allSelected(pageIds, selectedIds)}
                        onCheckedChange={() =>
                          allMatching
                            ? clearSelection()
                            : setSelectedIds(toggleAll(pageIds, selectedIds))
                        }
                        aria-label={tPrompts('table.selectPage')}
                      />
                      <span className="inline-flex items-center gap-1">
                        {tCommon('prompt')}
                        <InfoTip content={tTips('prompt')} inHeader />
                      </span>
                    </div>
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      {tCommon('prompt')}
                      <InfoTip content={tTips('prompt')} inHeader />
                    </span>
                  )}
                </TableHead>
                {runRows && (
                  <ColHead tooltip={tPrompts('today.hint')}>{tPrompts('today.title')}</ColHead>
                )}
                {columns.map((id) => {
                  const loc = parseLocationColumn(id);
                  return loc ? (
                    <TableHead key={id} className="bg-muted/40 text-end">
                      <span className="block text-xs font-medium">{tMetrics(loc.metric)}</span>
                      <span className="block text-[11px] font-normal text-muted-foreground">
                        {regionLabel(loc.region, locale)}
                      </span>
                    </TableHead>
                  ) : (
                    headCells[id as PromptColumnId]
                  );
                })}
                {/* + Add column, then the row menus' column. */}
                <TableHead className="text-end pe-6">
                  <AddColumnButton
                    brandId={activeBrandId}
                    canManage={canManage}
                    views={tableViews}
                    onViewsChange={onTableViewsChange}
                    runsShown={runsShown}
                    named={namedColumns}
                  />
                  {onEditPrompt && <span className="sr-only">{tPrompts('table.actions')}</span>}
                </TableHead>
              </TableRow>
            </TableHeader>
            {/* Only the rows in sight are drawn: a page of 1,000 costs what a screenful does. */}
            <WindowedTableBody
              items={pageRows}
              itemKey={promptId}
              layoutKey={`${focus}|${runRows !== null}|${columns.join(',')}`}
              colSpan={columns.length + (runRows ? 3 : 2)}
              fixedColumns
            >
              {(p) => {
                const vol = volumeByPromptId.get(p.id);
                const demand = demandByPromptId.get(p.id);
                const stage = stageOf(p);
                const vis = visibility[p.id];
                const status = promptStatus(p, now);
                // With no answers (in a location column, or at all), it waits for
                // its first ones only while it's new, or answered elsewhere (a
                // location just added); otherwise a dash.
                const awaiting = awaitsFirstAnswers(
                  p,
                  Boolean(vis) ||
                    Object.values(locationMatrix?.[p.id] ?? {}).some((c) => c.runs > 0),
                  now,
                );
                // No answers in the window yet: when they come, or why not, said
                // once in the first answer column shown, the others a dash.
                const pendingAt = pendingColumn(p, {
                  hasAnswers: Boolean(vis),
                  region: regionFilter,
                  columns,
                });
                const noAnswers = (id: PromptColumnId) =>
                  pendingAt === id ? (
                    <LocationPending
                      prompt={p}
                      region={regionFilter || undefined}
                      window={positionsWindow}
                      awaiting={awaiting}
                      trackedNow={trackNow?.arriving.has(p.id)}
                    />
                  ) : (
                    <span className="text-xs text-muted-foreground">—</span>
                  );
                const cells: Record<PromptColumnId, React.ReactNode> = {
                  topic: (
                    <TableCell key="topic">
                      {p.category?.trim() ? (
                        <ClampedText
                          handle={fullText}
                          text={p.category}
                          render={
                            <span className="text-xs text-muted-foreground truncate inline-block max-w-[140px] align-middle" />
                          }
                        />
                      ) : (
                        <span className="text-xs text-muted-foreground inline-block align-middle">
                          —
                        </span>
                      )}
                    </TableCell>
                  ),
                  stage: (
                    <TableCell key="stage" className="text-center">
                      {volumesPending ? (
                        <Skeleton data-volume-pending className="mx-auto h-4 w-10" />
                      ) : !stage && volumeOnItsWay(p) ? (
                        // Read from the prompt's intent by the analysis on its way.
                        <span
                          data-stage-analyzing
                          role="img"
                          aria-label={tVolumes('analyzing')}
                          title={tVolumes('analyzing')}
                          className="inline-flex text-muted-foreground"
                        >
                          <Loader2 className="h-3 w-3 animate-spin" />
                        </span>
                      ) : stage ? (
                        <span
                          className="text-xs font-medium text-muted-foreground"
                          title={tStage('cell', {
                            stage: stageName(stage),
                            hint: tFunnel(`stage.${stage}.hint`),
                          })}
                        >
                          {tFunnel(`stage.${stage}.code`)}
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  ),
                  status: (
                    <TableCell key="status" className="text-center">
                      <Badge
                        variant="outline"
                        className={cn('text-xs', STATUS_BADGE[status])}
                        title={
                          status === 'new'
                            ? tStatus('newHint')
                            : status === 'waiting'
                              ? tWaiting('statusHint')
                              : undefined
                        }
                      >
                        {statusLabel(status)}
                      </Badge>
                    </TableCell>
                  ),
                  platforms: (
                    <TableCell key="platforms" className="whitespace-nowrap">
                      <PlatformMarks platforms={p.platforms} picked={platformFilter} />
                    </TableCell>
                  ),
                  perDay: (
                    <TableCell
                      key="perDay"
                      className={cn(
                        'whitespace-nowrap text-center text-xs tabular-nums',
                        (p.dailyRuns ?? 1) > 1 || p.trackingFrequency === 'weekly'
                          ? 'font-medium'
                          : 'text-muted-foreground',
                      )}
                      data-daily-runs={p.dailyRuns ?? 1}
                      data-frequency={p.trackingFrequency ?? 'daily'}
                    >
                      {p.trackingFrequency === 'weekly'
                        ? tPrompts('frequency.cellWeekly', {
                            day: format.dateTime(weeklyDayDate(p.weeklyDay), {
                              weekday: 'short',
                              timeZone: 'UTC',
                            }),
                          })
                        : tPrompts('frequency.cellDaily', { count: p.dailyRuns ?? 1 })}
                    </TableCell>
                  ),
                  work: (
                    <TableCell key="work" className="text-center">
                      <div className="inline-flex flex-col items-center gap-0.5">
                        <WorkStatusBadge
                          status={statusOf(p)}
                          onChange={
                            onEditPrompt
                              ? guard((s: PromptWorkStatus | null) => handleStatusChange(p, s), {
                                  action: tActions('setWorkStatus'),
                                })
                              : undefined
                          }
                        />
                        {p.targetUrlCount > 0 && (
                          <span
                            className={cn(
                              'text-[10px] tabular-nums',
                              p.citedUrlCount > 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-muted-foreground',
                            )}
                            title={tPrompts('table.citedTitle', {
                              cited: p.citedUrlCount,
                              total: p.targetUrlCount,
                            })}
                          >
                            {tPrompts('table.cited', {
                              cited: p.citedUrlCount,
                              total: p.targetUrlCount,
                            })}
                          </span>
                        )}
                        {improving[p.id] && (
                          <ImprovingLink
                            action={improving[p.id]}
                            onOpen={() => openPositionsPanel(p.id, 'improve')}
                          />
                        )}
                      </div>
                    </TableCell>
                  ),
                  visibility: (
                    <TableCell key="visibility" className="text-center">
                      {vis ? (
                        <div className="inline-flex items-center gap-2">
                          <VisibilityScore
                            vis={vis}
                            avgPosition={positions[p.id]?.avg ?? null}
                            rangeLabel={rangeLabel}
                          />
                          <VisibilityChange score={vis.score} previous={vis.previousScore} />
                        </div>
                      ) : (
                        noAnswers('visibility')
                      )}
                    </TableCell>
                  ),
                  source: (
                    <TableCell key="source">
                      <SourceCell origin={origins?.[p.id]} loading={originsLoading} />
                    </TableCell>
                  ),
                  citationPosition: (
                    <TableCell key="citationPosition" className="text-center">
                      {pendingAt === 'citationPosition' ? (
                        noAnswers('citationPosition')
                      ) : (
                        <CitationPositionValue
                          summary={citationPositions?.[p.id]}
                          loading={citationPositions === null}
                          platform={platformFilter}
                        />
                      )}
                    </TableCell>
                  ),
                  mentions: (
                    <TableCell key="mentions" className="text-center tabular-nums text-sm">
                      {vis ? formatNumber(vis.totalMentions) : noAnswers('mentions')}
                    </TableCell>
                  ),
                  citations: (
                    <TableCell key="citations" className="text-center tabular-nums text-sm">
                      {vis ? formatNumber(vis.totalCitations) : noAnswers('citations')}
                    </TableCell>
                  ),
                  positions: (
                    <TableCell key="positions" className="ps-8">
                      {/* Fixed widths so the value, dots and See line up on every row. */}
                      <div className="inline-flex items-center gap-2">
                        <div className="w-[5.5rem] whitespace-nowrap">
                          {pendingAt === 'positions' ? (
                            noAnswers('positions')
                          ) : (
                            <>
                              <PositionValue cell={positions[p.id]} vis={vis} />
                              <LeaderLine leader={firstResults?.leaders[p.id]} />
                            </>
                          )}
                          {!workShown && improving[p.id] && (
                            <div>
                              <ImprovingLink
                                action={improving[p.id]}
                                onOpen={() => openPositionsPanel(p.id, 'improve')}
                              />
                            </div>
                          )}
                        </div>
                        <div className={firstDays ? undefined : 'w-6'}>
                          {/* Whenever it has answers: a prompt never named is the one to open.
                              In the first days it says so in words: See answer. */}
                          {opensPositionsPanel(vis) && firstDays && (
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              aria-label={tPrompts('table.viewPositions', { prompt: p.text })}
                              data-guide="positions"
                              onClick={() => openPositionsPanel(p.id)}
                            >
                              {tFirstResults('seeAnswer')}
                            </Button>
                          )}
                          {opensPositionsPanel(vis) && !firstDays && (
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="outline"
                              aria-label={tPrompts('table.viewPositions', { prompt: p.text })}
                              data-guide="positions"
                              title={tPrompts('table.seePositions')}
                              onClick={() => openPositionsPanel(p.id)}
                            >
                              <BarChart3 />
                            </Button>
                          )}
                        </div>
                      </div>
                    </TableCell>
                  ),
                  volume: (
                    <TableCell key="volume">
                      {volumesPending ? (
                        <Skeleton data-volume-pending className="h-4 w-16" />
                      ) : demand ? (
                        <DemandCell handle={demandCard} prompt={p.text} detail={demand} />
                      ) : volumeOnItsWay(p) ? (
                        <span
                          data-volume-analyzing
                          title={tVolumes('cellAnalyzingHint')}
                          className="inline-flex items-center gap-1 text-xs text-muted-foreground"
                        >
                          <Loader2 className="h-3 w-3 animate-spin" />
                          {tVolumes('analyzing')}
                        </span>
                      ) : (
                        <span data-demand-none className="text-xs text-muted-foreground">
                          {tColumns('demandNone')}
                        </span>
                      )}
                    </TableCell>
                  ),
                  competition: (
                    <TableCell key="competition" className="text-center">
                      <div className="flex justify-center">
                        {volumesPending ? (
                          <Skeleton data-volume-pending className="h-4 w-10" />
                        ) : !vol && volumeOnItsWay(p) ? (
                          // Empty bars, pulsing: the figure is on its way.
                          <div
                            data-volume-analyzing
                            role="img"
                            aria-label={tVolumes('analyzing')}
                            title={tVolumes('cellAnalyzingHint')}
                            className="inline-flex animate-pulse items-center gap-0.5"
                          >
                            {Array.from({ length: 5 }, (_, i) => (
                              <div key={i} className="h-4 w-1 rounded-sm bg-muted-foreground/25" />
                            ))}
                          </div>
                        ) : (
                          <CompetitionBars
                            index={vol?.competitionIndex ?? null}
                            label={vol?.competition ?? null}
                          />
                        )}
                      </div>
                    </TableCell>
                  ),
                  runs: (
                    <TableCell
                      key="runs"
                      className="text-center tabular-nums text-sm"
                      title={
                        vis
                          ? runsCellTitle(
                              vis.runs,
                              platformFilter ? 1 : p.platforms.length,
                              Boolean(regionFilter) || p.regions.length <= 1,
                            )
                          : undefined
                      }
                    >
                      {vis ? formatNumber(vis.runs) : noAnswers('runs')}
                    </TableCell>
                  ),
                  added: (
                    <TableCell
                      key="added"
                      className="text-center text-xs whitespace-nowrap text-muted-foreground"
                      title={new Date(p.createdAt).toLocaleString(locale, {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    >
                      {formatDate(p.createdAt)}
                    </TableCell>
                  ),
                  lastRun: (
                    <TableCell key="lastRun" className="text-center text-xs text-muted-foreground">
                      {pendingAt === 'lastRun'
                        ? noAnswers('lastRun')
                        : formatRelative(vis?.lastRunAt, tCommon)}
                      {/* A weekly prompt (00659): the day it runs next. */}
                      {p.trackingFrequency === 'weekly' && p.isActive && (
                        <span className="block text-[11px]" data-slot="next-run">
                          {tPrompts('frequency.next', {
                            day: format.dateTime(weeklyDayDate(p.weeklyDay), {
                              weekday: 'short',
                              timeZone: 'UTC',
                            }),
                          })}
                        </span>
                      )}
                    </TableCell>
                  ),
                };
                return (
                  <TableRow
                    key={p.id}
                    className={cn(
                      'hover:bg-muted/50 transition-colors duration-700',
                      opensPositionsPanel(vis) && 'cursor-pointer',
                      justIn?.has(p.id) && 'bg-[var(--gold-glow)]',
                    )}
                    data-just-in={justIn?.has(p.id) || undefined}
                    data-state={selectedIds.has(p.id) ? 'selected' : undefined}
                    // A click on the row's free space opens See positions, as the
                    // chart button does (which stays, for the keyboard).
                    onClick={(event) => {
                      if (opensPositionsPanel(vis) && isRowOwnClick(event, window.getSelection()))
                        openPositionsPanel(p.id);
                    }}
                  >
                    {/* Pinned on the left with the checkbox (stickyFirstColumn, from md up), on the
                        card's background, so the prompt stays in view as the table
                        scrolls sideways; the widest column, never narrower than 320px. */}
                    {/* Compact cuts it at two lines; its own "Show full text" tooltip then
                        says it in full (no title on top of it). */}
                    <TableCell className="ps-6 font-medium text-sm" data-prompt-cell>
                      <div className="flex min-w-[320px] items-start gap-3">
                        {onEditPrompt && (
                          <Checkbox
                            className="mt-0.5"
                            checked={selectedIds.has(p.id)}
                            onCheckedChange={(v) => toggleRow(p.id, v === true)}
                            aria-label={tPrompts('table.selectRow', { prompt: p.text })}
                          />
                        )}
                        <PromptCellText
                          handle={fullText}
                          id={p.id}
                          text={p.text}
                          previewLabel={tPrompts('showFullText')}
                        />
                        <AskAboutThis
                          reference={{ type: 'prompt', id: p.id, label: p.text }}
                          className="-mt-0.5 shrink-0"
                        />
                        {justIn?.has(p.id) && (
                          <Badge
                            variant="secondary"
                            className="shrink-0 bg-[var(--gold-glow)] text-[10px] text-gold-foreground"
                          >
                            {tFirstRun('justIn')}
                          </Badge>
                        )}
                      </div>
                      {fixFirstId === p.id && (
                        <button
                          type="button"
                          data-card-image="skip"
                          className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-gold/20 px-2.5 py-0.5 text-[11px] font-semibold text-gold-foreground hover:bg-gold/30"
                          title={tFirstResults('fixFirstTip')}
                          onClick={() => openPositionsPanel(p.id, 'improve')}
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-gold" aria-hidden />
                          {tFirstResults('fixFirst')}
                        </button>
                      )}
                      {((p.tags ?? []).length > 0 || unsteadyOf(p.id)) && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          <UnsteadyLabel on={unsteadyOf(p.id)} />
                          {(p.tags ?? []).map((tag) => (
                            <Badge key={tag} variant="secondary" className="text-[10px]">
                              {tag}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </TableCell>
                    {runRows && (
                      <TableCell>
                        <TodayCell row={runRows[p.id]} />
                      </TableCell>
                    )}
                    {columns.map((id) => {
                      const loc = parseLocationColumn(id);
                      if (!loc) return cells[id as PromptColumnId];
                      const located = locationMatrix?.[p.id]?.[loc.region];
                      const value = metricValue(located, loc.metric);
                      // Tracked there, no answers yet: when they'll come, or why not.
                      const pending =
                        locationMatrix !== null &&
                        p.regions.includes(loc.region) &&
                        (!located || located.runs === 0);
                      return (
                        <TableCell
                          key={id}
                          className="bg-muted/20 text-end text-sm font-semibold tabular-nums"
                        >
                          {pending ? (
                            <LocationPending
                              prompt={p}
                              region={loc.region}
                              window={positionsWindow}
                              awaiting={awaiting}
                              trackedNow={trackNow?.arriving.has(p.id)}
                              className="font-normal whitespace-normal"
                            />
                          ) : value === null ? (
                            <span className="text-xs font-normal text-muted-foreground">—</span>
                          ) : loc.metric === 'position' ? (
                            `#${value.toFixed(1)}`
                          ) : (
                            formatNumber(Math.round(value))
                          )}
                        </TableCell>
                      );
                    })}
                    {onEditPrompt && (
                      <TableCell className="text-end pe-6">
                        <RowActionsMenu
                          prompt={p}
                          brandId={activeBrandId}
                          onEdit={() => onEditPrompt(p)}
                          onToggleActive={guard(() => void toggleActive(p), {
                            action: tActions(p.isActive ? 'pausePrompts' : 'resumePrompts'),
                          })}
                          onFrequency={
                            frequencyChoices
                              ? guard(() => setFrequencyFor(new Set([p.id])), {
                                  action: tActions('setFrequency'),
                                })
                              : undefined
                          }
                          onChangeTopic={guard(() => setTopicFor(new Set([p.id])), {
                            action: tActions('changeTopic'),
                          })}
                          workStatus={statusOf(p)}
                          onWorkStatusChange={guard(
                            (s: PromptWorkStatus | null) => handleStatusChange(p, s),
                            { action: tActions('setWorkStatus') },
                          )}
                          onImprove={() => openPositionsPanel(p.id, 'improve')}
                          onSuggestContent={guard(() => void suggestContent(p), {
                            action: tActions('suggestContent'),
                          })}
                          onOpenSuggestion={openOpportunity}
                          suggesting={suggestingIds.has(p.id)}
                          noPlan={contentNoPlan}
                          suggestDisabledReason={
                            suggestDisabledReason ??
                            (bulkSuggesting ? tPrompts('table.waitForSelected') : null)
                          }
                          onCreateContent={guard(
                            () =>
                              setContentPreset({
                                kind: 'prompt',
                                id: p.id,
                                text: p.text,
                                method: 'create',
                              }),
                            { action: tActions('createContent') },
                          )}
                          onDelete={guard(() => setConfirmDelete([p]), {
                            action: tActions('deletePrompts'),
                          })}
                        />
                      </TableCell>
                    )}
                  </TableRow>
                );
              }}
            </WindowedTableBody>
          </Table>
        )}
        <ClampedTextTooltip handle={fullText} />
        <DemandCardTooltip handle={demandCard} />
        {!board && (
          <TablePager
            page={promptsPager.page}
            totalPages={promptsPager.totalPages}
            total={matchCount}
            start={promptsPager.start}
            end={promptsPager.end}
            onPage={promptsPager.setPage}
            pageSize={pageSize}
            onPageSize={setPageSize}
          />
        )}
        {filtered.length === 0 &&
          (stageFilter !== 'all' && searched.length > 0 && staged.length === 0 ? (
            // Rows are there, just none at this stage: lead back to them.
            <div className="py-10 text-center text-sm text-muted-foreground">
              {tStage('empty', { stage: stageFilter, label: stageName(stageFilter) })}{' '}
              <button
                type="button"
                onClick={() => setStageFilter('all')}
                className="underline underline-offset-2 hover:text-foreground"
              >
                {tStage('showAll')}
              </button>
            </div>
          ) : performanceFilter !== 'all' && staged.length > 0 ? (
            // Rows are there, just none in this group: lead back to them.
            <div className="py-10 text-center text-sm text-muted-foreground">
              {performanceFilter === 'unsteady'
                ? tPerformance('noneUnsteady')
                : tPerformance('none', { label: tPerformance(performanceFilter) })}{' '}
              <button
                type="button"
                onClick={() => changePerformance('all')}
                className="underline underline-offset-2 hover:text-foreground"
              >
                {tPerformance('showAll')}
              </button>
            </div>
          ) : sourceFilter && stageFilter === 'all' && performanceFilter === 'all' ? (
            // One source picked and none of the rows came from it: lead back to them.
            <div className="py-10 text-center text-sm text-muted-foreground">
              {tOrigin('none', { source: sourceName(sourceFilter) })}{' '}
              <button
                type="button"
                onClick={() => setSourceFilter(null)}
                className="underline underline-offset-2 hover:text-foreground"
              >
                {tOrigin('showAll')}
              </button>
            </div>
          ) : rivalOn && stageFilter === 'all' && performanceFilter === 'all' ? (
            // The competitor picked is ahead on none of the rows: lead back to them.
            <div className="py-10 text-center text-sm text-muted-foreground">
              {tRival('none', { name: rival.name })}{' '}
              <button
                type="button"
                onClick={() => onRivalChange?.(null)}
                className="underline underline-offset-2 hover:text-foreground"
              >
                {tFirstResults('showAll')}
              </button>
            </div>
          ) : statusFilter === 'all' ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              {tPrompts('noSearchMatch')}
            </div>
          ) : (
            // The table opens on Tracked: a brand whose prompts are all paused
            // must not look empty with no way back.
            <div className="py-10 text-center text-sm text-muted-foreground">
              {statusFilter === 'waiting' ? tWaiting('none') : tUsage(`table.none.${statusFilter}`)}{' '}
              <button
                type="button"
                onClick={() => onStatusFilterChange('all')}
                className="underline underline-offset-2 hover:text-foreground"
              >
                {tUsage('table.showAll', { count: format.number(statusCounts.all) })}
              </button>
            </div>
          ))}
      </CardContent>
      {/* Each reads every row the table shows: mounted only while open. */}
      {onEditPrompt && (
        <>
          <WhileOpen open={addLocations.open}>
            <AddLocationsDialog
              open={addLocations.open}
              onOpenChange={(open) => setAddLocations((prev) => ({ ...prev, open }))}
              brandId={activeBrandId}
              prompts={bulkRows}
              selectedIds={selectedIds}
              preset={addLocations.preset}
              onDone={() => {
                // The prompts' locations changed: read the matrix again.
                clearLocationMatrixCache();
                onChanged();
              }}
            />
          </WhileOpen>
          {replacing && (
            <FindReplaceDialog
              selected={selectedPrompts}
              existing={server ? serverTexts : rosterRows.map((p) => p.text)}
              onClose={() => setReplacing(false)}
              onDone={onChanged}
            />
          )}
          <WhileOpen open={bulkTags.open}>
            <BulkTagsDialog
              open={bulkTags.open}
              onOpenChange={(open) => setBulkTags((prev) => ({ ...prev, open }))}
              prompts={bulkRows}
              selectedIds={selectedIds}
              preset={bulkTags.preset}
              onDone={onChanged}
            />
          </WhileOpen>
          <WhileOpen open={topicFor !== null}>
            <ChangeTopicDialog
              open={topicFor !== null}
              onOpenChange={(open) => {
                if (!open) setTopicFor(null);
              }}
              brandId={activeBrandId}
              prompts={bulkRows}
              promptIds={topicFor ?? selectedIds}
              onDone={onChanged}
            />
          </WhileOpen>
          {frequencyChoices && (
            <WhileOpen open={frequencyFor !== null}>
              <FrequencyDialog
                open={frequencyFor !== null}
                onOpenChange={(open) => {
                  if (!open) setFrequencyFor(null);
                }}
                prompts={bulkRows}
                selectedIds={frequencyFor ?? selectedIds}
                maxRuns={maxDailyRuns}
                weekly={weeklyTracking}
                zone={brandZone}
                quota={locationQuota}
                onDone={onChanged}
              />
            </WhileOpen>
          )}
          {slots && (
            <WhileOpen open={bulkPlatforms.open}>
              <BulkPlatformsDialog
                open={bulkPlatforms.open}
                onOpenChange={(open) => setBulkPlatforms((prev) => ({ ...prev, open }))}
                prompts={bulkRows}
                selectedIds={selectedIds}
                preset={bulkPlatforms.preset}
                platforms={platformChoices}
                slots={slots}
                onDone={onChanged}
              />
            </WhileOpen>
          )}
        </>
      )}
      <PromptPositionsSheet
        prompt={openPositions}
        range={positionsRange}
        window={panelWindow}
        onRangeChange={setPositionsRange}
        region={panelRegion ?? regionFilter}
        initialTab={positionsTab}
        // Escape and a click outside belong to Start while it is open over the
        // panel: they close Start, and the panel stays.
        onClose={() => contentPreset === null && setPositionsId(null)}
        brandId={activeBrandId}
        onStartContent={setContentPreset}
        contentSent={contentSent}
        workStatus={positionsRow ? statusOf(positionsRow) : null}
        // Admins and managers set it in the header, as from the row menu.
        onWorkStatusChange={
          onEditPrompt && positionsRow
            ? guard((s: PromptWorkStatus | null) => handleStatusChange(positionsRow, s), {
                action: tActions('setWorkStatus'),
              })
            : undefined
        }
      />
      <NewContentDialog
        open={contentPreset !== null}
        onOpenChange={(open) => !open && setContentPreset(null)}
        brandId={activeBrandId}
        siteType={siteTypeOf(activeBrand ?? {})}
        preset={contentPreset}
        onSent={() => setContentSent((n) => n + 1)}
      />
      <Dialog open={confirmDelete !== null} onOpenChange={(v) => !v && setConfirmDelete(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base">
              {confirmDelete && confirmDelete.length > 1
                ? tPrompts('deleteDialog.titleMany', { count: confirmDelete.length })
                : tPrompts('deleteDialog.titleOne')}
            </DialogTitle>
            <DialogDescription className="break-words">
              {confirmDelete && confirmDelete.length > 1
                ? tPrompts('deleteDialog.bodyMany')
                : tPrompts('deleteDialog.bodyOne', { text: confirmDelete?.[0]?.text ?? '' })}{' '}
              {tPrompts('deleteDialog.undoHint')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfirmDelete(null)}>
              {confirmDelete && confirmDelete.length > 1
                ? tPrompts('deleteDialog.keepThem')
                : tPrompts('editDialog.keep')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                if (confirmDelete) {
                  deleteWithUndo(confirmDelete);
                  setSelectedIds((set) => {
                    const next = new Set(set);
                    for (const p of confirmDelete) next.delete(p.id);
                    return next;
                  });
                }
                setConfirmDelete(null);
              }}
            >
              <Trash2 className="me-2 h-4 w-4" />
              {tCommon('delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

// ─── Similar Topics List ──────────────────────────────────────────────────────
