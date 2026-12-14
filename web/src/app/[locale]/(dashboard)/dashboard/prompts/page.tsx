'use client';

import { Fragment, useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useFormatter, useLocale, useNow, useTranslations } from 'next-intl';
import { useFailureToast } from '@/hooks/use-failure-toast';
import { useServerErrorText } from '@/hooks/use-server-error';
import { useSearchParams } from 'next/navigation';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { PROMPTS_BASE, sectionFor, sectionFromPath } from '@/lib/prompts-routes';
import dynamic from 'next/dynamic';
import { Skeleton } from '@/components/ui/skeleton';

const PlatformVolumeChart = dynamic(() => import('./_charts').then((m) => m.PlatformVolumeChart), {
  ssr: false,
  loading: () => <Skeleton className="h-64 w-full" />,
});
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
  locationsLeftOnPlan,
  locationsWarning,
  planEnded,
  matchesStatusFilter,
  newFirst,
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
  NotAnalyzedLine,
  PromptsExportButton,
  PromptsMoreMenu,
  PromptsSummaryLine,
  PromptsTabs,
  usePromptListCounts,
} from './_prompts-header';
import { INTENT_LABELS, INTENT_COLORS } from '@/config/intent-labels';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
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
import { BulkImportPrompts } from '@/components/prompts/bulk-import-prompts';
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
  Search,
  AlertCircle,
  BarChart3,
  Layers,
  Eye,
  HelpCircle,
  Loader2,
  RefreshCw,
  Pencil,
  Plus,
  ChevronUp,
  ChevronDown,
  Trash2,
  X,
  ArrowUp,
  ArrowDown,
  MoreHorizontal,
  Pause,
  Play,
  Lightbulb,
  FilePlus,
  FileText,
  RotateCw,
  MessageSquareText,
  Sparkles,
  Check,
  ListChecks,
} from 'lucide-react';
import { NewContentDialog, type DialogPreset } from '@/components/content/new-content-dialog';
import { getDraftForPrompt } from '@/lib/actions/content-drafts';
import { contentEditorPath } from '@/lib/content/drafts';
import { siteTypeOf } from '@/lib/content/page-types';
import { cn } from '@/lib/utils';
import { visibilityBarClass, visibilityColorClass } from '@/lib/visibility-tone';
import { rangePresetPhrase } from '@/lib/date-range-labels';
import {
  compareLateness,
  opensPositionsPanel,
  positionCellKind,
  type PlatformDot,
  type PlatformDotState,
  type PromptPerformance,
  type PromptPositionCell,
} from '@/lib/prompt-position-summary';
import { useBrandStore } from '@/stores/use-brand-store';
import { onFirstRunFinished, useFirstRun } from '@/hooks/use-first-run';
import { FirstRunEmptyState } from '@/components/first-run/first-run-empty-state';
import { AskAboutThis } from '@/components/chat/panel/ask-about-this';
import { useChatPageContext } from '@/components/chat/panel/chat-panel-context';
import { rangeChipLabel } from '@/lib/chat/page-context';
import { viewRows, type ChatPageView } from '@/lib/chat/page-view';
import {
  startPromptVolumeAnalysis,
  getVolumeAnalysisStatus,
  refreshVolumes,
  type VolumeAnalysisStatus,
  type VolumeQuota,
  type VolumeErrorCode,
} from '@/lib/actions/volumes';
import {
  deletePrompt,
  deletePrompts,
  importPrompts,
  setPromptActive,
  setPromptsActive,
  updatePrompt,
  type LocationQuota,
} from '@/lib/actions/prompt';
import { readPromptsPageData, readPromptVolumes, VOLUME_READ_RETRIES } from '@/lib/prompts-reads';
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
import { showDataSources } from './_data-sources-panel';
import { VolumesFailedCard } from './_volumes-failed';
import { brandLocation, useAllowedEngines } from './_prompt-defaults';
import { TrackNowLine, useTrackNow } from './_track-now';
import { getPromptUsage, isPromptLimitReached } from '@/lib/prompt-usage';
import { getTopics } from '@/lib/actions/topic';
import type { PromptVisibilitySummary } from '@/lib/actions/tracking';
import { aggregatePromptVolumeClusters } from '@/lib/prompt-volume-clusters';
import {
  OPPORTUNITY_HIGH_VOLUME,
  OPPORTUNITY_MIN_VOLUME,
  opportunityLevel,
} from '@/lib/prompt-volume-opportunity';
import type { PromptVolume, Prompt, Topic } from '@/types';
import { toast } from 'sonner';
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
import { toCsv } from '@/lib/csv';
import { formatRelative } from '@/lib/format-relative';
import { frictionFlow } from '@/lib/friction-events';
import {
  compareNullsLast,
  comparePromptSortRows,
  isAllPromptsSortKey,
  type AllPromptsSortKey,
  type SortDir,
} from './prompt-sort';
import { BulkActionBar } from './_bulk-action-bar';
import { resumeQuota } from './_resume-quota';
import { TagFilter } from './_tag-filter';
import { ColumnsPanel } from './_columns-panel';
import { PlanLimitButtons } from './_plan-limit-buttons';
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
import { BulkTagsDialog, type BulkTagsPreset } from './_bulk-tags-dialog';
import { BulkPlatformsDialog, type BulkPlatformsPreset } from './_bulk-platforms-dialog';
import type { SlotMeter } from '@/lib/prompt-usage-summary';
import type { PromptTableViews } from '@/lib/actions/prompt-table-views';
import type { ImprovingAction } from '@/lib/improve-outcome';
import {
  effectiveView,
  parseLocationColumn,
  pendingColumn,
  visibleColumns,
  type PromptColumnId,
} from '@/lib/prompt-table-columns';
import { stageOfIntent } from '@/lib/funnel-stages';
import {
  STAGE_FILTERS,
  matchesStage,
  stageSummaries,
  type StageFilter,
} from '@/lib/prompt-stage-filter';
import {
  awaitsFirstAnswers,
  matrixLocations,
  metricValue,
  type PromptLocationMatrix,
} from '@/lib/prompt-location-matrix';
import { readUrlChoice, writeUrlParams } from '@/lib/url-state';
import { promptsTableState } from './table-state';
import { formatCompactNumber, formatDate, formatNumber, intlLocaleOf } from '@/lib/format';
import {
  AI_ADOPTION_RATE,
  averageEstimate,
  promptVolumeEstimate,
  sumEstimates,
  type VolumeEstimate,
} from '@/lib/volume-estimate';
import {
  EstimateBadge,
  EstimateNoteTooltip,
  EstimateRange,
  createEstimateNoteHandle,
} from '@/components/prompts/volume-estimate';
import { usePagination, TablePager } from '@/components/table-pager';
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
  panelRangeFromTable,
  parsePositionsRange,
  positionsUrlParams,
  type PositionsRange,
} from '@/lib/positions-range';
import { viewerTimeZone } from '@/lib/time-zone';
import { exportFileName } from '@/lib/white-label/export-name';
import { HeaderWithAiUsage } from '@/components/ai-usage/ai-usage-meter';
import { PromptsInfo } from './_prompts-guide';
import { SEGMENT_ON, SEGMENT_OFF } from '@/components/ui/segmented';

// ─── Info Tooltip ─────────────────────────────────────────────────────────────

function InfoTip({ content }: { content: string }) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const ref = useRef<HTMLSpanElement>(null);

  function show() {
    const r = ref.current?.getBoundingClientRect();
    if (r) setPos({ x: r.left + r.width / 2, y: r.bottom + 6 });
  }

  return (
    <>
      <span
        ref={ref}
        onMouseEnter={show}
        onMouseLeave={() => setPos(null)}
        className="inline-flex items-center cursor-help"
      >
        <HelpCircle className="h-3 w-3 text-muted-foreground/60 hover:text-muted-foreground transition-colors" />
      </span>
      {pos &&
        createPortal(
          <div
            style={{ left: pos.x, top: pos.y, transform: 'translateX(-50%)' }}
            className="pointer-events-none fixed z-[9999] w-56 rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md"
          >
            {content}
          </div>,
          document.body,
        )}
    </>
  );
}

function ColHead({
  children,
  tooltip,
  className,
}: {
  children: React.ReactNode;
  tooltip: string;
  className?: string;
}) {
  return (
    <TableHead className={className}>
      <span className="inline-flex items-center gap-1">
        {children}
        <InfoTip content={tooltip} />
      </span>
    </TableHead>
  );
}

// ─── Sortable column header (All Prompts) ─────────────────────────────────────

/**
 * Clickable header that toggles asc⇄desc for its column and marks the active
 * sort with a chevron. The InfoTip lives outside the button so hovering /
 * clicking the help icon doesn't trigger a sort.
 */
function SortableHead({
  children,
  tooltip,
  className,
  sortKey,
  activeSort,
  dir,
  onSort,
}: {
  children: React.ReactNode;
  tooltip: string;
  className?: string;
  sortKey: AllPromptsSortKey;
  activeSort: AllPromptsSortKey | null;
  dir: SortDir;
  onSort: (key: AllPromptsSortKey) => void;
}) {
  const t = useTranslations('prompts.table');
  const active = activeSort === sortKey;
  return (
    <TableHead
      className={className}
      aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      <span className="inline-flex items-center gap-1">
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
        <InfoTip content={tooltip} />
      </span>
    </TableHead>
  );
}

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
  'est_ai_volume',
  // PROMPT-013: the AI volume is an estimate; these say how sure it is.
  'volume_type',
  'volume_confidence',
  'est_ai_volume_low',
  'est_ai_volume_high',
  'volume_date',
  'total_google_volume',
  'intent',
  `ai_visibility_score_${suffix}`,
  `visibility_rate_${suffix}`,
  `visible_runs_${suffix}`,
  `avg_visibility_${suffix}`,
  `total_mentions_${suffix}`,
  `total_citations_${suffix}`,
  `runs_${suffix}`,
  'last_run_at',
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

const VALID_TABS = ['all', 'topics', 'fanout', 'insights'] as const;

/** Today's columns: no view of the person's or the brand's (PROMPT-015a). */
const NO_TABLE_VIEWS: PromptTableViews = { mine: null, brand: null };
/** No Improve action tracked for any prompt (PROMPT-008). */
const NO_IMPROVING: Record<string, ImprovingAction> = {};

/**
 * The window a tab opens on. Query Fan-out opens on 7 days: one day of
 * answers holds few searches, and an engine that only some answers search
 * with looks absent in it.
 */
function defaultRangeFor(tab: string): PromptRangePreset {
  return tab === 'fanout' ? '7d' : DEFAULT_PROMPT_RANGE_PRESET;
}
type TabId = (typeof VALID_TABS)[number];

/**
 * Whether a tab reads the Location filter: only All Prompts' table does.
 * Topics and Query Fan-out read every location and Insights' volumes carry
 * none, so the filter and Chat's location chip are left off there.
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
            <SelectTrigger className="w-full">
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
          <SelectTrigger className="w-full">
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
                    onClick={() => setScrapers((p) => p.filter((i) => i !== id))}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              );
            })}
            {models.map((id) => {
              const m = ALL_MODELS.find((am) => am.id === id);
              return (
                <Badge key={id} variant="secondary" className="gap-1 text-xs">
                  {m?.label ?? id}
                  <button type="button" onClick={() => setModels((p) => p.filter((i) => i !== id))}>
                    <X className="h-3 w-3" />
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
  shoppingEnabled,
  locationQuota,
  existingTexts,
  defaultRegion,
  open,
  onClose,
  onAdded,
  onAddTopic,
}: {
  brandId: string;
  shoppingEnabled: boolean;
  /** Texts the brand already tracks, for Bulk import's duplicate check. */
  existingTexts: string[];
  /** The brand's location, for Bulk import rows that name none. */
  defaultRegion: string;
  /** When the plan limit is already reached, the dialog explains it instead of the form. */
  locationQuota: LocationQuota | null;
  open: boolean;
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
  const tForm = useTranslations('prompts.form');
  const serverError = useServerErrorText();

  const [text, setText] = useState('');
  const [category, setCategory] = useState('');
  const [scrapers, setScrapers] = useState<string[]>([]);
  const [models, setModels] = useState<string[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  // The brand has no topic yet: the dialog asks for one instead of the form.
  const [noTopics, setNoTopics] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [mode, setMode] = useState<'single' | 'bulk'>('single');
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
    setNoTopics(false);
    setMode('single');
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
  const takenKeys = new Set([...existingTexts, ...staged.map((s) => s.text)].map(promptKey));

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
    setRefocusText((n) => n + 1);
  };

  // What a save writes: the list, plus a typed prompt not queued yet.
  const typed = text.trim().replace(/\s+/g, ' ');
  const typedCounts = !!typed && enginesChosen && !takenKeys.has(promptKey(typed));
  const toSave = [
    ...staged,
    ...(typedCounts ? [{ key: 'typed', text: typed, category, platforms: scrapers, models }] : []),
  ];

  /**
   * Save the list in one locked call (the same path as Bulk import, so the
   * plan limit holds the same way), then close or stay open for more.
   */
  const handleSave = async (closeAfter: boolean) => {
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
      if (closeAfter) onClose();
      else setRefocusText((n) => n + 1);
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
          mode === 'bulk' ? 'sm:max-w-3xl' : 'sm:max-w-md',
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
          <Tabs value={mode} onValueChange={(v) => setMode(v as 'single' | 'bulk')}>
            <TabsList>
              <TabsTrigger value="single">{t('single')}</TabsTrigger>
              <TabsTrigger value="bulk">{t('bulk')}</TabsTrigger>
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
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleSave(false)}
                  disabled={saving || toSave.length === 0}
                >
                  {t('saveAndMore')}
                </Button>
                <Button
                  type="button"
                  onClick={() => handleSave(true)}
                  disabled={saving || toSave.length === 0}
                >
                  {saving ? (
                    <>
                      <Loader2 className="me-2 h-4 w-4 animate-spin" />
                      {tForm('saving')}
                    </>
                  ) : (
                    <>
                      <Plus className="me-2 h-4 w-4" />
                      {toSave.length > 1
                        ? t('saveCountAndClose', { count: toSave.length })
                        : t('saveAndClose')}
                    </>
                  )}
                </Button>
              </DialogFooter>
            </TabsContent>
            <TabsContent value="bulk" className="mt-3">
              <BulkImportPrompts
                brandId={brandId}
                existingTexts={existingTexts}
                topics={topics}
                defaults={{ platforms: scrapers, models }}
                defaultRegion={defaultRegion}
                quota={locationQuota}
                limitActions={
                  locationQuota ? (
                    <PlanLimitButtons planId={locationQuota.planId} source="import" size="sm" />
                  ) : null
                }
                onImported={() => {
                  PROMPT_ADD.completed();
                  onClose();
                  onAdded();
                }}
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
      await deletePrompt(prompt.id);
      onClose();
      toast.success(t('deleted'));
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
 * The Prompt Volumes card's lists: High opportunity first, All a click away
 * (the user, 2026-12-09). Kept in the URL as ?volumes=all: ?view is the
 * Prompts tab's own.
 */
const VOLUMES_VIEWS = ['opportunity', 'all'] as const;
type VolumesView = (typeof VOLUMES_VIEWS)[number];

function TabCount({ count }: { count: number }) {
  return (
    <span className="rounded-full bg-muted px-1.5 text-[11px] font-medium tabular-nums text-muted-foreground">
      {formatNumber(count)}
    </span>
  );
}

function KpiCard({
  title,
  icon: Icon,
  value,
  sub,
  subPositive,
}: {
  title: string;
  icon: React.ElementType;
  value: React.ReactNode;
  sub: React.ReactNode;
  subPositive?: boolean;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1">
        <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
          {title}
        </CardTitle>
        <Icon className="h-3.5 w-3.5 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        <div className="text-3xl font-bold">{value}</div>
        <p
          className={cn(
            'text-xs mt-1 flex items-center gap-0.5',
            subPositive ? 'text-green-600 dark:text-green-400' : 'text-muted-foreground',
          )}
        >
          {sub}
        </p>
      </CardContent>
    </Card>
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

/**
 * Wording for the closed set of failure codes. Server text never reaches a
 * customer: it names batch sizes, upstream APIs and Postgres columns, none of
 * which mean anything to the person reading the toast.
 */
function volumeErrorMessage(
  code: VolumeErrorCode,
  fallback: string,
  t: (key: 'quotaExceeded' | 'notInPlan') => string,
): string {
  switch (code) {
    case 'quota_exceeded':
      return t('quotaExceeded');
    case 'plan_limit':
      return t('notInPlan');
    default:
      return fallback;
  }
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function PromptsPage() {
  const [search, setSearch] = useState('');
  const [volumesView, setVolumesView] = useState<VolumesView>('opportunity');
  useEffect(() => {
    setVolumesView(readUrlChoice('volumes', VOLUMES_VIEWS, 'opportunity'));
  }, []);
  const changeVolumesView = (next: VolumesView) => {
    setVolumesView(next);
    writeUrlParams({ volumes: next }, { volumes: 'opportunity' });
  };
  const [volumes, setVolumes] = useState<PromptVolume[]>([]);
  const [allPrompts, setAllPrompts] = useState<Prompt[]>([]);
  const [visibility, setVisibility] = useState<Record<string, PromptVisibilitySummary>>({});
  const [positions, setPositions] = useState<Record<string, PromptPositionCell>>({});
  const [loading, setLoading] = useState(true);
  // The last read failed: the table says so, rather than that there are no prompts.
  const [loadFailed, setLoadFailed] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisProgress, setAnalysisProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  // Bumped whenever a run is superseded or the brand changes, so a poll that is
  // still in flight cannot write progress for a brand no longer on screen.
  const analysisGenRef = useRef(0);
  const [refreshing, setRefreshing] = useState(false);
  const [quota, setQuota] = useState<VolumeQuota | null>(null);
  const [addPromptOpen, setAddPromptOpen] = useState(false);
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
  const tReadOnly = useTranslations('readOnly');
  const failureToast = useFailureToast();
  const openAddPrompt = guard(() => setAddPromptOpen(true), { action: tActions('addPrompts') });

  const activeBrandId = useBrandStore((s) => s.activeBrandId);
  // A paused brand tracks none of its prompts: the line under the title counts them all.
  const brandPaused = useBrandStore(
    (s) => s.brands.find((b) => b.id === s.activeBrandId)?.isActive === false,
  );
  // The brand's first run while it goes on: the table's answers are still coming.
  const firstRun = useFirstRun();
  const tPrompts = useTranslations('prompts');
  const tVolumes = useTranslations('prompts.volumeInsights');
  const locale = useLocale();
  const tCommon = useTranslations('common');
  const tIntent = useTranslations('prompts.intent');
  // An intent the taxonomy doesn't know shows as it came.
  const intentLabel = (intent: string) => (INTENT_LABELS[intent] ? tIntent(intent) : intent);
  const tChat = useTranslations('chatPanel.suggest');
  const tChatRange = useTranslations('chatPanel.range');
  // One method note per table: these tables list every analyzed prompt.
  const volumeTableNote = useMemo(() => createEstimateNoteHandle(), []);
  const opportunityTableNote = useMemo(() => createEstimateNoteHandle(), []);
  // The All tab cuts long prompts to one line, with "…": one tooltip shows them in full.
  const volumePromptText = useMemo(() => createClampedTextHandle(), []);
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
  // Prompts saved past the plan's limit wait for a spot (00535), with their
  // own Status, a banner, and the swap dialog. Today's "Free up a spot"
  // opens the waiting prompts, and the dialog for the oldest.
  const [statusFilter, setStatusFilter] = useState<PromptStatusFilter>(() =>
    searchParams.get('status') === 'waiting' ? 'waiting' : 'tracked',
  );
  const swapAsked = useRef(searchParams.get('swap') === '1');
  const [swapFor, setSwapFor] = useState<string | null>(null);
  // On /dashboard/prompts/{tracked,suggestions,topics,fan-outs,insights} the route
  // names the view (PROMPT-001); ?tab= / ?view= are the older links' shape.
  const section = sectionFromPath(usePathname());

  const initialTab: TabId = (() => {
    if (section) return section.tab;
    const raw = searchParams.get('tab');
    if ((VALID_TABS as readonly string[]).includes(raw ?? '')) return raw as TabId;
    return 'all';
  })();
  const [tab, setTab] = useState<TabId>(initialTab);
  // Opened on Topics, the page holds back what only the other tabs show (the
  // table, its locations, the volume run's status) until the topics are in or
  // another tab is opened: server actions queue one behind another, and the
  // table's read would otherwise make the topics wait. Once wanted, it stays.
  const [promptDataWanted, setPromptDataWanted] = useState(initialTab !== 'topics');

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
  // What Chat's side panel sees of the Tracked table, which keeps its own sort and search.
  const [tableView, setTableView] = useState<ChatPageView | null>(null);
  // And the Topics table's (step 9).
  const [topicsView, setTopicsView] = useState<ChatPageView | null>(null);

  const initialRange: PromptRangePreset = (() => {
    const raw = searchParams.get('range');
    // Older links carry a bare day count (`range=7`); keep them working rather
    // than silently dropping them back to the default.
    if (isPromptRangePreset(raw)) return raw;
    if (raw && isPromptRangePreset(`${raw}d`)) return `${raw}d` as PromptRangePreset;
    return defaultRangeFor(initialTab);
  })();
  const [rangePreset, setRangePreset] = useState<PromptRangePreset>(initialRange);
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
  // /suggestions, /topics, /fan-outs, /insights — the routes the sidebar's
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
        range: next.rangePreset === defaultRangeFor(next.tab) ? null : next.rangePreset,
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
    [],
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
      const nextRange =
        rangePreset === defaultRangeFor(tab) ? defaultRangeFor(nextTab) : rangePreset;
      writeUrl({
        tab: nextTab,
        view: nextView,
        rangePreset: nextRange,
        customFrom,
        customTo,
        regionFilter,
      });
      setRangePreset(nextRange);
      setView(nextView);
      setTab(nextTab);
      if (nextTab !== 'topics') setPromptDataWanted(true);
    },
    [tab, rangePreset, customFrom, customTo, regionFilter, writeUrl],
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

  // Deep link from the Insights Recommendations row (#459): the target card
  // only exists once the Insights tab's volume data has rendered, so a bare
  // anchor never scrolls on its own — re-apply the hash after loading ends.
  useEffect(() => {
    if (tab !== 'insights' || loading) return;
    if (window.location.hash === '#topic-opportunities') {
      document.getElementById('topic-opportunities')?.scrollIntoView();
    }
  }, [tab, loading]);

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
  // The active prompts with no answers yet (Track now), read with the rows;
  // null when that read failed.
  const [withoutAnswers, setWithoutAnswers] = useState<{
    brandId: string;
    ids: string[] | null;
  } | null>(null);
  // The brand whose first read (with its column views) came back.
  const firstReadFor = useRef<string | null>(null);
  // The latest table read: one sent earlier that lands after it is dropped,
  // so a slow read of the old range never overwrites the new one's rows.
  const loadSeq = useRef(0);

  const loadData = useCallback(
    async (isCancelled?: () => boolean) => {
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
      setLoading(true);
      setLoadFailed(false);
      try {
        // Everything the table shows in one read, run in parallel on the
        // server, through /api/prompts/read: a fetch, so it doesn't wait in
        // Next's server-action queue behind the menu's and the page's other
        // actions, as it did as a server action. The volumes are read beside
        // it (loadVolumes), so the rows never wait for the volumes API.
        const page = await readPromptsPageData(brandId, {
          days: range?.days,
          from: range?.from,
          to: range?.to,
          region: regionFilter || undefined,
          first,
          withoutAnswers: canManage,
          volumes: false,
        });
        if (stale()) return;
        const prompts = page.promptSets.flatMap((ps) => ps.prompts);
        setAllPrompts(prompts);
        setVisibility(page.visibility);
        setPositions(page.positions);
        setImprovingRead({ brandId, byPrompt: page.improving ?? {} });
        if (page.withoutAnswers !== undefined) {
          setWithoutAnswers({ brandId, ids: page.withoutAnswers });
        }
        if (first) {
          firstReadFor.current = brandId;
          setColumnViews(page.tableViews ? { brandId, views: page.tableViews } : null);
        }
        if (page.visibilityDegraded) toast.warning(tPrompts('visibilityDegraded'));
      } catch (err) {
        if (stale()) return;
        console.error('Failed to load prompt data:', err);
        setLoadFailed(true);
        toast.error(tPrompts('page.loadFailed'));
      } finally {
        if (!stale()) setLoading(false);
      }
    },
    [activeBrandId, range, regionFilter, tPrompts, canManage],
  );

  useEffect(() => {
    if (!promptDataWanted) return undefined;
    let cancelled = false;
    loadData(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [loadData, promptDataWanted]);

  // The volumes (and the quota), read beside the rows. They have no date, so
  // a range or location change doesn't read them again. 'loading' until the
  // brand's are in: the Volume and Competition cells wait in place, and
  // neither the not-analyzed line nor Insights' "No volume data yet" is said
  // before the volumes are known. A failed read is tried once more before the
  // page says so ('failed'). A read-only workspace's volumes are refused
  // (402): their columns stay empty, without a warning that something broke.
  const [volumesState, setVolumesState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const volumesSeq = useRef(0);
  // The brand whose volumes are on screen: read again, they stay up meanwhile.
  const volumesFor = useRef<string | null>(null);
  // Whether a volume analysis was running when the brand's volumes first came.
  const [arrivalStatus, setArrivalStatus] = useState<{
    brandId: string;
    status: VolumeAnalysisStatus | null;
  } | null>(null);
  const loadVolumes = useCallback(async () => {
    const seq = ++volumesSeq.current;
    const stale = () => seq !== volumesSeq.current;
    if (!activeBrandId) return;
    const brandId = activeBrandId;
    const shown = volumesFor.current === brandId;
    if (!shown) setVolumesState('loading');
    for (let attempt = 0; ; attempt += 1) {
      try {
        const read = await readPromptVolumes(brandId);
        if (stale()) return;
        volumesFor.current = brandId;
        setVolumes(read.volumes);
        if (read.quota) setQuota(read.quota);
        setVolumesState('ready');
        setArrivalStatus((prev) =>
          prev?.brandId === brandId ? prev : { brandId, status: read.status ?? null },
        );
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
  }, [activeBrandId, isLocked, tPrompts]);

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
    setUsageVersion((v) => v + 1);
    void loadVolumes();
    return loadData();
  }, [loadData, loadVolumes]);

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
  const waitingFirst = useMemo(() => oldestWaiting(allPrompts), [allPrompts]);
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

  // The watch below reaches the current loadVolumes through a ref, so it
  // doesn't restart when that changes.
  const loadVolumesRef = useRef(loadVolumes);
  useEffect(() => {
    loadVolumesRef.current = loadVolumes;
  }, [loadVolumes]);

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
      setAnalysisProgress(status.done === null ? null : { done: status.done, total: status.total });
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
    const { brandId, status } = arrival;
    const gen = ++analysisGenRef.current;
    setAnalyzing(true);
    setAnalysisProgress(status.done === null ? null : { done: status.done, total: status.total });

    (async () => {
      const { finished, superseded } = await watchVolumeAnalysis(brandId, gen);
      if (superseded || analysisGenRef.current !== gen) return;

      setAnalyzing(false);
      setAnalysisProgress(null);
      if (finished) {
        await loadVolumesRef.current();
        toast.success(tVolumeOutcome('finished'));
      }
    })();

    return () => {
      analysisGenRef.current += 1;
      setAnalyzing(false);
      setAnalysisProgress(null);
    };
  }, [arrival, watchVolumeAnalysis, tVolumeOutcome]);

  // Another brand ends any watch of this one's run, the page's own included.
  useEffect(
    () => () => {
      analysisGenRef.current += 1;
      setAnalyzing(false);
      setAnalysisProgress(null);
    },
    [activeBrandId],
  );

  /**
   * Start a run, then follow it to the end.
   *
   * The work outlives the request that starts it: every prompt costs an LLM
   * call plus a DataForSEO call and they run in order, which measures at a 6.4s
   * median — about eleven minutes for a 100-prompt brand. Holding the request
   * open for that would be cut by the platform long before the run finished,
   * and the old shape sent the prompts inline and was refused outright past 50
   * of them. So the server answers as soon as the work is queued and
   * this polls its count; each prompt is saved on its own row as it lands, so
   * whatever finished is kept even if this page goes away.
   */
  const runVolumeAnalysis = async (force: boolean) => {
    if (!activeBrandId) return;

    if (!allPrompts.some((p) => p.isActive)) {
      toast.error(tVolumeOutcome('noActive'));
      return;
    }

    const gen = ++analysisGenRef.current;
    setAnalyzing(true);
    setAnalysisProgress(null);

    try {
      const started = await startPromptVolumeAnalysis(activeBrandId, force);

      if (!started.ok) {
        // The plan ended meanwhile: the upgrade dialog, not "not in your plan".
        if (started.code === 'subscription_inactive') {
          failureToast('subscription');
        } else {
          toast.error(
            volumeErrorMessage(started.code, tVolumeOutcome('startFailed'), tVolumeOutcome),
          );
        }
        return;
      }

      if (!started.running && started.started === 0) {
        toast.success(tVolumeOutcome('allHaveData'));
        return;
      }

      if (started.remaining !== undefined && quota) {
        setQuota({
          ...quota,
          remaining: started.remaining,
          used: quota.limit === -1 ? 0 : quota.limit - started.remaining,
        });
      }

      toast.success(
        started.started > 0
          ? tVolumeOutcome('analyzing', { count: started.started })
          : tVolumeOutcome('alreadyRunning'),
      );

      const { finished, superseded } = await watchVolumeAnalysis(activeBrandId, gen);
      if (superseded) return;

      await loadVolumes();
      if (analysisGenRef.current === gen) {
        toast.success(finished ? tVolumeOutcome('finished') : tVolumeOutcome('stillRunning'));
      }
    } catch (err) {
      console.error('Volume analysis failed:', err);
      toast.error(tVolumeOutcome('startFailed'));
    } finally {
      if (analysisGenRef.current === gen) {
        setAnalyzing(false);
        setAnalysisProgress(null);
      }
    }
  };

  const handleAnalyzeNew = guard(() => runVolumeAnalysis(false), {
    action: tActions('analyzePrompts'),
  });

  const handleRefreshVolumes = async () => {
    if (!activeBrandId || volumes.length === 0) return;

    setRefreshing(true);
    try {
      const result = await refreshVolumes(activeBrandId);
      if (!result.ok) {
        if (result.code === 'subscription_inactive') {
          failureToast('subscription');
        } else {
          toast.error(
            volumeErrorMessage(result.code, tVolumeOutcome('refreshFailed'), tVolumeOutcome),
          );
        }
        return;
      }
      if (result.remaining !== undefined && quota) {
        setQuota({
          ...quota,
          remaining: result.remaining,
          used: quota.limit === -1 ? 0 : quota.limit - result.remaining,
        });
      }
      toast.success(tVolumeOutcome('refreshed', { count: result.refreshed }));
      await loadVolumes();
    } catch (err: unknown) {
      console.error('Volume refresh failed:', err);
      toast.error(tVolumeOutcome('refreshFailed'));
    } finally {
      setRefreshing(false);
    }
  };

  // Volumes are bought per prompt: admins and managers analyze them (2026-11-03); the buttons below follow.
  const handleReanalyzeAll = guard(() => runVolumeAnalysis(true), {
    action: tActions('analyzePrompts'),
  });

  // Each volume as an estimate: a range and how sure it is (PROMPT-013).
  const estimateByPromptId = useMemo(() => {
    const m = new Map<string, VolumeEstimate>();
    for (const v of volumes) m.set(v.promptId, promptVolumeEstimate(v));
    return m;
  }, [volumes]);
  const totalGoogleVol = volumes.reduce((s, v) => s + v.totalGoogleVolume, 0);
  const totalAiVol = volumes.reduce((s, v) => s + v.estAiVolume, 0);
  const totalEstimate = sumEstimates(volumes.map((v) => estimateByPromptId.get(v.promptId)!));
  const averagePerPrompt = averageEstimate(totalEstimate);
  // The rate the volumes were estimated with, as the AI Adoption Rate card
  // and the Prompt Volumes caption both say it.
  const adoptionRate = `${((volumes[0]?.aiVolumeMultiplier ?? AI_ADOPTION_RATE) * 100).toFixed(0)}%`;
  const estimateOf = (v: PromptVolume) => estimateByPromptId.get(v.promptId)!;
  // High Opportunity Prompts: a low-confidence estimate isn't listed on its own.
  const opportunityRows = volumes
    .filter((v) => opportunityLevel(v.estAiVolume, estimateOf(v).confidence))
    .sort((a, b) => b.estAiVolume - a.estAiVolume);
  // Distinct keywords: prompts share many, as Similar Topics counts them.
  const totalKeywords = new Set(
    volumes.flatMap((v) => v.keywords.map((k) => k.trim().toLowerCase())),
  ).size;

  const matchesSearch = (v: PromptVolume) =>
    v.promptText.toLowerCase().includes(search.toLowerCase()) ||
    v.intent.toLowerCase().includes(search.toLowerCase());
  const filtered = volumes.filter(matchesSearch);
  // The search reads both lists of the Prompt Volumes card.
  const filteredOpportunities = opportunityRows.filter(matchesSearch);
  // With no prompt on the High opportunity list, the card shows All alone.
  const shownVolumesView: VolumesView = opportunityRows.length > 0 ? volumesView : 'all';

  // Without an active plan the quota reads 0 of 0: not used up. The analyses
  // stay clickable, and open the plan dialog.
  const noPlan = isNoPlan(quota, isLocked);
  const quotaExhausted = !noPlan && quota !== null && quota.limit !== -1 && quota.remaining <= 0;

  // Reads "Analyzing 32/100..." once the first poll lands, so a run measured in
  // minutes shows movement instead of an indefinite spinner. A count is only
  // shown while it is one: a server that does not report live progress leaves
  // it out rather than parking on 0/100, which says less than no number at all.
  const analyzingLabel = analysisProgress
    ? tVolumes('analyzingProgress', {
        done: analysisProgress.done,
        total: analysisProgress.total,
      })
    : tVolumes('analyzing');

  // Join prompts with their volume + visibility summaries once, reused by the
  // All Prompts table.
  const volumeByPromptId = useMemo(() => {
    const m = new Map<string, PromptVolume>();
    for (const v of volumes) m.set(v.promptId, v);
    return m;
  }, [volumes]);

  // Active prompts that have no volume row yet — their Volume/Competition cells
  // render blank. Drives the "unanalyzed keywords" banner + one-click Analyze.
  const unanalyzedCount = useMemo(
    () => allPrompts.filter((p) => p.isActive && !volumeByPromptId.has(p.id)).length,
    [allPrompts, volumeByPromptId],
  );

  // Track now (moved from the brand's Manage prompts page): the active
  // prompts with no answers yet, for admins and managers, who can track them
  // now. They come with the table's read (getPromptsPageData), again after
  // a change, rather than from a read of their own once the table is in.
  const activePromptIds = useMemo(
    () => new Set(allPrompts.filter((p) => p.isActive).map((p) => p.id)),
    [allPrompts],
  );
  const trackNow = useTrackNow({
    brandId: activeBrandId,
    ids: canManage && withoutAnswers?.brandId === activeBrandId ? withoutAnswers.ids : null,
    activeIds: activePromptIds,
  });
  const startTrackNow = guard((ids: string[]) => void trackNow.start(ids), {
    action: tActions('trackPrompts'),
  });

  // The period beside the tabs: on Tracked, Topics and Query Fan-out, the
  // tabs whose figures are read over it.
  const showsRange = tab === 'topics' || tab === 'fanout' || (tab === 'all' && view === 'tracked');

  // The export carries the volumes: it waits for them, as the table's cells do.
  const canExport = !loading && volumesState !== 'loading' && allPrompts.length > 0;

  // Tracked's count beside its tab and under the title: the table's own
  // (Active + New), once the prompts are read.
  const trackedCount =
    allPrompts.length > 0 || (!loading && !loadFailed)
      ? countByStatus(allPrompts, now.getTime()).tracked
      : undefined;
  // The plan's prompt locations once nearly or fully used: said beside the
  // menu's Show usage and in the table's status line. Plan & usage's link.
  const usageWarning = locationsWarning(usageState);
  const planHref = planUsageHref(usageState);

  const handleExportCsv = useCallback(async () => {
    if (!canExport) return;

    const rangeSuffix = rangePreset;
    const rows = allPrompts.map((p) => ({
      text: p.text,
      topic_id: p.topicId ?? '',
      category: p.category ?? '',
      platforms: p.platforms.join(', '),
      models: p.models.join(', '),
      regions: p.regions.join(', '),
      is_active: p.isActive,
      created_at: p.createdAt,
      est_ai_volume: volumeByPromptId.get(p.id)?.estAiVolume ?? '',
      volume_type: estimateByPromptId.has(p.id) ? 'estimate' : '',
      volume_confidence: estimateByPromptId.get(p.id)?.confidence ?? '',
      est_ai_volume_low: estimateByPromptId.get(p.id)?.low ?? '',
      est_ai_volume_high: estimateByPromptId.get(p.id)?.high ?? '',
      volume_date: volumeByPromptId.get(p.id)?.fetchedAt ?? '',
      total_google_volume: volumeByPromptId.get(p.id)?.totalGoogleVolume ?? '',
      intent: volumeByPromptId.get(p.id)?.intent ?? '',
      [`ai_visibility_score_${rangeSuffix}`]: visibility[p.id]?.score ?? '',
      [`visibility_rate_${rangeSuffix}`]: visibility[p.id]?.visibilityRate ?? '',
      [`visible_runs_${rangeSuffix}`]: visibility[p.id]?.visibleRuns ?? '',
      [`avg_visibility_${rangeSuffix}`]: visibility[p.id]?.avgVisibility ?? '',
      [`total_mentions_${rangeSuffix}`]: visibility[p.id]?.totalMentions ?? '',
      [`total_citations_${rangeSuffix}`]: visibility[p.id]?.totalCitations ?? '',
      [`runs_${rangeSuffix}`]: visibility[p.id]?.runs ?? '',
      last_run_at: visibility[p.id]?.lastRunAt ?? '',
    }));

    const csv = toCsv(rows, promptExportHeaders(rangeSuffix));
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const date = new Date().toISOString().slice(0, 10);
    const slug = activeBrand?.slug ?? 'brand';

    link.href = url;
    link.download = await exportFileName(`${slug}_prompts_${date}.csv`);
    link.click();

    URL.revokeObjectURL(url);
  }, [
    activeBrand?.slug,
    canExport,
    allPrompts,
    visibility,
    volumeByPromptId,
    estimateByPromptId,
    rangePreset,
  ]);

  // Chat's side panel sees the page (W1-08): its range, its location where
  // the tab reads one, and a tracked prompt the brand doesn't show up for
  // (the one asked most).
  const tracked = tab === 'all' && view === 'tracked';
  const unseen = allPrompts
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
      {/* Header: the title and its line, with the AI meter and Ask Chat at the right.
          The meter keeps its room on every tab, read or not, so the row never moves. */}
      <HeaderWithAiUsage reserveMeter>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">{tHeader('title')}</h1>
          <PromptsInfo brandId={activeBrandId} />
        </div>
        <PromptsSummaryLine
          tracked={trackedCount}
          // Every prompt, paused ones too, as Visibility counts them for a paused brand.
          pausedBrandPrompts={
            brandPaused && trackedCount !== undefined ? allPrompts.length : undefined
          }
          locationsLeft={locationsLeftOnPlan(usageState)}
        />
      </HeaderWithAiUsage>

      <div className="flex flex-col gap-2">
        {/* One row (the owner's mockup, 2026-11-30): the five tabs on the left;
            on the right the period, then the tab's actions. The range governs
            Tracked, Topics and Query Fan-out. It is left off Suggestions and
            Volumes: suggestions aren't read over a period, and Volumes shows
            keyword volume estimates, which carry no date dimension, so a range
            there would be a control that changes nothing. Location, which
            only the table reads, is in the table's own filter row. */}
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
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
            {showsRange && (
              // Its own group, so a custom range's From and To keep their room.
              <div className="flex flex-wrap items-end gap-3">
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
            )}
            {showsRange && (tab === 'all' || tab === 'topics') && (
              <span aria-hidden className="mx-2 mb-1.5 h-5 w-px bg-border" />
            )}
            {/* A tab's own buttons, portalled in (Topics). `contents` keeps
                them in this row's flex and gap. */}
            <div ref={setHeaderActions} className="contents" />
            {/* Tracked's and Suggestions': Export CSV, "…" (Plan & usage and
                the usage cards), then Add prompt. Topics has its own buttons
                in their place; Query Fan-out and Volumes have none here. */}
            {tab === 'all' && (
              <PromptsExportButton onExport={handleExportCsv} disabled={!canExport} />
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
                onShowSources={() => {
                  showDataSources();
                  if (view !== 'suggestions') showSection('all', 'suggestions');
                }}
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
        <TabPanel open={tab === 'all'} className="mt-4 space-y-4">
          {view === 'suggestions' ? (
            activeBrandId && (
              <>
                <SuggestionsTab
                  brandId={activeBrandId}
                  onAccepted={reloadAfterChange}
                  onAddTopic={addTopicInPlace}
                  onCountChange={(count) => listCounts.report('suggestions', count)}
                  limitActions={
                    locationQuota ? (
                      <PlanLimitButtons
                        planId={locationQuota.planId}
                        source="suggestions"
                        size="sm"
                      />
                    ) : null
                  }
                />
              </>
            )
          ) : (
            <>
              {usageOpen && (
                <PromptUsageCards
                  state={usageState}
                  brandName={activeBrand?.name}
                  prompts={allPrompts}
                  filter={statusFilter}
                  onFilter={setStatusFilter}
                  onRetry={retryUsage}
                  onHide={() => setUsageOpen(false)}
                />
              )}
              {!loading && waitingFirst && (
                <WaitingBanner
                  prompts={allPrompts}
                  quota={locationQuota}
                  onShow={() => setStatusFilter('waiting')}
                  onFreeUp={canSwap ? () => setSwapFor(waitingFirst.id) : undefined}
                  addMore={canSwap && locationQuota?.planId === 'growth'}
                />
              )}
              {firstRun && allPrompts.length > 0 && <FirstRunEmptyState run={firstRun} />}
              <AllPromptsTab
                suggestionCount={listCounts.suggestions}
                onSuggestPrompts={() => showSection('all', 'suggestions')}
                slots={usage?.slots}
                locationQuota={locationQuota}
                loading={loading}
                failed={loadFailed}
                onRetry={() => void loadData()}
                prompts={allPrompts}
                activeBrandId={activeBrandId}
                volumeByPromptId={volumeByPromptId}
                estimateByPromptId={estimateByPromptId}
                visibility={visibility}
                positions={positions}
                rangeLabel={rangeLabel}
                positionsWindow={positionsWindow}
                positionsPreset={range ? rangePreset : '30d'}
                regionFilter={regionFilter}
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
                locationFilter={
                  !tabUsesLocation(tab) ? null : availableRegions.length > 1 ? (
                    <LocationFilter
                      regions={availableRegions}
                      value={regionFilter}
                      onChange={setRegionFilter}
                    />
                  ) : regionsFor !== activeBrandId && matrixLocations(allPrompts).length > 1 ? (
                    <Skeleton data-location-filter-pending className="h-8 w-32" />
                  ) : null
                }
                // The status line's quiet notes: the plan's prompt locations
                // near the limit, kept in sight with the usage cards folded;
                // active prompts with no volume yet, whose Volume and
                // Competition cells are blank until Analyze fills them in; and
                // active prompts with no answers yet, which Track now runs.
                notices={
                  <>
                    {usageWarning && (
                      <LocationsWarningLine warning={usageWarning} planHref={planHref} />
                    )}
                    {planEnded(usageState) && <PlanEndedLine planHref={planHref} />}
                    {!loading && volumesState === 'ready' && unanalyzedCount > 0 && (
                      <NotAnalyzedLine
                        count={unanalyzedCount}
                        onAnalyze={canManage ? handleAnalyzeNew : undefined}
                        analyzing={analyzing}
                        progress={analysisProgress}
                        limitReached={quotaExhausted}
                      />
                    )}
                    {/* Not while the first run asks them: their answers are coming. */}
                    {!loading && canManage && !firstRun && (
                      <TrackNowLine
                        count={trackNow.noAnswers.size}
                        starting={trackNow.starting}
                        startedCount={trackNow.startedCount}
                        onTrack={() => startTrackNow([...trackNow.noAnswers])}
                      />
                    )}
                  </>
                }
                trackNow={
                  canManage
                    ? {
                        noAnswers: trackNow.noAnswers,
                        busy: trackNow.starting,
                        onTrack: (prompts: Prompt[]) => startTrackNow(prompts.map((p) => p.id)),
                      }
                    : undefined
                }
                statusFilter={statusFilter}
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
            <TopicsTab
              actionsSlot={headerActions}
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
          )}
        </TabPanel>

        {/* ─── Query Fan-out tab ───────────────────────────────────────── */}
        <TabPanel open={tab === 'fanout'} className="mt-4">
          {activeBrandId && (
            <QueryFanoutTab
              brandId={activeBrandId}
              range={range}
              rangeLabel={rangeLabel}
              onTracked={reloadAfterChange}
              onAddTopic={addTopicInPlace}
            />
          )}
        </TabPanel>

        {/* ─── Volumes tab (its route: insights) ───────────────────────── */}
        <TabPanel open={tab === 'insights'} className="mt-4">
          {/* Action toolbar */}
          <div className="flex items-center justify-end gap-2 flex-wrap mb-4">
            {quota && quota.limit !== -1 && (
              <span
                className={cn(
                  'text-xs tabular-nums',
                  quotaExhausted ? 'text-red-500' : 'text-muted-foreground',
                )}
              >
                {noPlan
                  ? tReadOnly('noPlan')
                  : tVolumes('analysesLeft', { remaining: quota.remaining, limit: quota.limit })}
              </span>
            )}
            {volumes.length > 0 && canManage && (
              <>
                <Button
                  onClick={guard(handleRefreshVolumes, { action: tActions('refreshVolumes') })}
                  disabled={refreshing || analyzing || loading || quotaExhausted}
                  size="sm"
                  variant="outline"
                  className="gap-2"
                >
                  {refreshing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <RefreshCw className="h-4 w-4" />
                  )}
                  {refreshing ? tVolumes('refreshing') : tVolumes('refresh')}
                </Button>
                <Button
                  onClick={handleReanalyzeAll}
                  disabled={analyzing || refreshing || loading || quotaExhausted}
                  size="sm"
                  variant="outline"
                  className="gap-2"
                >
                  {analyzing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <BarChart3 className="h-4 w-4" />
                  )}
                  {analyzing ? analyzingLabel : tVolumes('reanalyze')}
                </Button>
              </>
            )}
            {volumes.length > 0 &&
              canManage &&
              allPrompts.filter((p) => p.isActive && !volumes.find((v) => v.promptId === p.id))
                .length > 0 && (
                <Button
                  onClick={handleAnalyzeNew}
                  disabled={analyzing || refreshing || loading || quotaExhausted}
                  size="sm"
                  className="gap-2"
                >
                  {analyzing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <BarChart3 className="h-4 w-4" />
                  )}
                  {analyzing ? analyzingLabel : tVolumes('analyzeNew')}
                </Button>
              )}
          </div>

          {/* "No volume data yet" only once the read has said so: while the
              volumes are on their way, their cards and chart wait in place. */}
          {loading || volumesState === 'loading' ? (
            <InsightsSkeleton />
          ) : volumesState === 'failed' ? (
            <VolumesFailedCard onRetry={() => void loadVolumes()} />
          ) : volumes.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-16 gap-4">
                <BarChart3 className="h-12 w-12 text-muted-foreground/40" />
                <div className="text-center space-y-1">
                  <p className="text-sm font-medium">{tVolumes('emptyTitle')}</p>
                  <p className="text-xs text-muted-foreground">
                    {allPrompts.length > 0 ? tVolumes('emptyHint') : tVolumes('emptyNoPrompts')}
                  </p>
                </div>
                {allPrompts.length > 0 && canManage && (
                  <>
                    <Button
                      onClick={handleAnalyzeNew}
                      disabled={analyzing || quotaExhausted}
                      size="sm"
                      className="gap-2"
                    >
                      {analyzing ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <BarChart3 className="h-4 w-4" />
                      )}
                      {analyzing ? analyzingLabel : tVolumes('analyze')}
                    </Button>
                    {quotaExhausted && (
                      <p className="text-xs text-red-500">{tVolumes('limitReached')}</p>
                    )}
                    {quota && quota.limit !== -1 && !quotaExhausted && (
                      <p className="text-xs text-muted-foreground">
                        {noPlan
                          ? tReadOnly('noPlan')
                          : tVolumes('analysesRemaining', {
                              remaining: quota.remaining,
                              limit: quota.limit,
                            })}
                      </p>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-6">
              {/* KPI Cards */}
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <KpiCard
                  title={tVolumes('analyzedTitle')}
                  icon={Layers}
                  value={volumes.length}
                  sub={tVolumes('analyzedSub', { count: totalKeywords })}
                />
                <KpiCard
                  title={tVolumes('totalTitle')}
                  icon={BarChart3}
                  value={
                    // The range, then its Estimate badge beneath (PROMPT-013 mockup).
                    <span className="flex flex-col items-start gap-1">
                      <EstimateRange
                        estimate={totalEstimate}
                        kind="total"
                        compact
                        className="text-2xl"
                      />
                      <EstimateBadge estimate={totalEstimate} kind="total" />
                    </span>
                  }
                  sub={tVolumes('totalSub', { google: formatCompactNumber(totalGoogleVol) })}
                />
                <KpiCard
                  title={tVolumes('adoptionTitle')}
                  icon={TrendingUp}
                  value={adoptionRate}
                  sub={tVolumes('adoptionSub')}
                />
                <KpiCard
                  title={tVolumes('averageTitle')}
                  icon={BarChart3}
                  value={
                    <span className="flex flex-col items-start gap-1">
                      <EstimateRange
                        estimate={averagePerPrompt}
                        kind="average"
                        compact
                        className="text-2xl"
                      />
                      <EstimateBadge estimate={averagePerPrompt} kind="average" />
                    </span>
                  }
                  sub={tVolumes('averageSub')}
                />
              </div>

              {/* Charts row */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <Card className="lg:col-span-2">
                  <CardHeader className="pb-2">
                    {/* The chart splits the total estimate: the same badge and note as its card. */}
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="text-sm font-medium">{tPrompts('title')}</CardTitle>
                      {totalAiVol > 0 && <EstimateBadge estimate={totalEstimate} kind="total" />}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {tVolumes('chartCaption', { rate: adoptionRate })}
                    </p>
                  </CardHeader>
                  <CardContent>
                    <PlatformVolumeChart totalVolume={totalAiVol} totalRange={totalEstimate} />
                  </CardContent>
                </Card>

                <Card id="topic-opportunities">
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <CardTitle className="text-sm font-medium">
                          {tPrompts('similarTopics.title')}
                        </CardTitle>
                        <p className="text-xs text-muted-foreground">
                          {tPrompts('similarTopics.cardHint')}
                        </p>
                      </div>
                      <Link
                        href="/dashboard/prompts/similar-topics"
                        className="shrink-0 text-xs font-medium text-primary underline-offset-2 hover:underline"
                      >
                        {tPrompts('similarTopics.seeAll')}
                      </Link>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <SimilarTopicsList volumes={volumes} />
                  </CardContent>
                </Card>
              </div>

              {/* Prompt Volumes: High opportunity first, All a click away (the user, 2026-12-09). */}
              <Card>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between gap-4 flex-wrap">
                    <CardTitle className="text-sm font-medium">{tPrompts('title')}</CardTitle>
                    <div className="relative w-60">
                      <Search className="absolute start-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                      <Input
                        placeholder={tCommon('searchPrompts')}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="ps-8 h-8 text-xs"
                      />
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="p-0">
                  <Tabs
                    value={shownVolumesView}
                    onValueChange={(v) => changeVolumesView(v as VolumesView)}
                    className="gap-0"
                  >
                    {opportunityRows.length > 0 && (
                      <div className="px-6 pb-2">
                        <TabsList variant="line" aria-label={tPrompts('title')}>
                          <TabsTrigger value="opportunity">
                            <Eye className="size-3.5 text-emerald-500" />
                            {tVolumes('tabOpportunity')}
                            <TabCount count={filteredOpportunities.length} />
                          </TabsTrigger>
                          <TabsTrigger value="all">
                            {tCommon('all')}
                            <TabCount count={filtered.length} />
                          </TabsTrigger>
                        </TabsList>
                      </div>
                    )}
                    <TabsContent value="opportunity">
                      <p className="px-6 pb-1 text-xs text-muted-foreground">
                        {tVolumes('opportunitySub')}
                      </p>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="ps-6">{tCommon('prompt')}</TableHead>
                            <ColHead
                              className="text-end"
                              tooltip={tVolumes('opportunityVolumeTip')}
                            >
                              {tPrompts('similarTopics.aiTitle')}
                            </ColHead>
                            <ColHead className="text-center" tooltip={tVolumes('intentTipShort')}>
                              {tVolumes('intent')}
                            </ColHead>
                            <ColHead
                              className="text-end pe-6"
                              tooltip={tVolumes('opportunityLevelTip', {
                                high: formatCompactNumber(OPPORTUNITY_HIGH_VOLUME),
                                min: formatCompactNumber(OPPORTUNITY_MIN_VOLUME),
                              })}
                            >
                              {tVolumes('opportunity')}
                            </ColHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {filteredOpportunities.map((row) => (
                            <TableRow key={row.id} className="hover:bg-muted/50">
                              <TableCell className="ps-6 font-medium text-sm">
                                {row.promptText}
                              </TableCell>
                              <TableCell className="text-end">
                                <EstimateRange
                                  estimate={estimateOf(row)}
                                  handle={opportunityTableNote}
                                  compact
                                  className="text-sm font-semibold"
                                />
                              </TableCell>
                              <TableCell className="text-center">
                                <Badge
                                  variant="outline"
                                  className={cn('text-xs', INTENT_COLORS[row.intent] || '')}
                                >
                                  {intentLabel(row.intent)}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-end pe-6">
                                <Badge
                                  variant="outline"
                                  className={cn(
                                    'text-xs',
                                    opportunityLevel(
                                      row.estAiVolume,
                                      estimateOf(row).confidence,
                                    ) === 'high'
                                      ? 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400'
                                      : 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400',
                                  )}
                                >
                                  {opportunityLevel(row.estAiVolume, estimateOf(row).confidence) ===
                                  'high'
                                    ? tVolumes('levelHigh')
                                    : tVolumes('levelMedium')}
                                </Badge>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                      <EstimateNoteTooltip handle={opportunityTableNote} />
                      {filteredOpportunities.length === 0 && (
                        <div className="py-10 text-center text-sm text-muted-foreground">
                          {tPrompts('noSearchMatch')}
                        </div>
                      )}
                    </TabsContent>
                    <TabsContent value="all">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="ps-6">{tCommon('prompt')}</TableHead>

                            <ColHead className="text-end" tooltip={tVolumes('googleTip')}>
                              {tVolumes('googleColumn')}
                            </ColHead>
                            <ColHead className="text-end" tooltip={tVolumes('aiTip')}>
                              {tVolumes('aiColumn')}
                            </ColHead>
                            <ColHead className="text-center" tooltip={tVolumes('intentTip')}>
                              {tVolumes('intent')}
                            </ColHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {filtered.map((row) => (
                            <TableRow key={row.id} className="hover:bg-muted/50">
                              <TableCell className="ps-6 font-medium text-sm max-w-[280px]">
                                <ClampedText
                                  handle={volumePromptText}
                                  text={row.promptText}
                                  render={<span className="block truncate" />}
                                />
                              </TableCell>

                              <TableCell className="text-end tabular-nums text-sm text-muted-foreground">
                                {formatNumber(row.totalGoogleVolume)}
                              </TableCell>
                              <TableCell className="text-end">
                                <EstimateRange
                                  estimate={estimateOf(row)}
                                  handle={volumeTableNote}
                                  compact
                                  className="text-sm font-semibold"
                                />
                              </TableCell>
                              <TableCell className="text-center">
                                <Badge
                                  variant="outline"
                                  className={cn(
                                    'text-xs whitespace-nowrap',
                                    INTENT_COLORS[row.intent] || '',
                                  )}
                                >
                                  {intentLabel(row.intent)}
                                </Badge>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                      <EstimateNoteTooltip handle={volumeTableNote} />
                      <ClampedTextTooltip handle={volumePromptText} />
                      {filtered.length === 0 && (
                        <div className="py-10 text-center text-sm text-muted-foreground">
                          {tPrompts('noSearchMatch')}
                        </div>
                      )}
                    </TabsContent>
                  </Tabs>
                  <div className="px-6 py-2 border-t">
                    <p className="text-xs text-muted-foreground">{tVolumes('footnote')}</p>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}
        </TabPanel>
      </div>

      {activeBrandId && (
        <AddPromptDialog
          brandId={activeBrandId}
          shoppingEnabled={!!activeBrand?.shoppingModeEnabled}
          locationQuota={locationQuota}
          existingTexts={allPrompts.map((p) => p.text)}
          defaultRegion={brandLocation(activeBrand?.region, activeBrand?.state)}
          open={addPromptOpen}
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

/** Insights while its volumes load: the KPI cards and the chart, in place. */
function InsightsSkeleton() {
  return (
    <div data-insights-loading className="space-y-6" aria-busy="true">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-28 w-full rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-72 w-full rounded-xl" />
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
    return (
      <span
        className="text-xs text-muted-foreground"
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
function PlatformMarks({ platforms }: { platforms: readonly string[] }) {
  const t = useTranslations('prompts.table');
  const providers = platformMarks(platforms);
  if (providers.length === 0) return <span className="text-xs text-muted-foreground">—</span>;
  const shown = providers.slice(0, PLATFORM_MARKS_SHOWN);
  const rest = providers.slice(PLATFORM_MARKS_SHOWN);
  return (
    <div data-platforms className="inline-flex flex-nowrap items-center gap-1.5">
      {shown.map((provider) => (
        <AIProviderAvatar key={provider} provider={provider} plain className="h-3 w-3" />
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
                className="cursor-default rounded-sm text-xs text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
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

type PerformanceFilter = 'all' | PromptPerformance;

const PERFORMANCE_FILTERS: PerformanceFilter[] = ['all', 'best', 'good', 'late', 'missing'];

/** Late and Missing order the table furthest behind first (see compareLateness). */
const isBehind = (filter: PerformanceFilter) => filter === 'late' || filter === 'missing';

/** The Work filter's options, each named by its key under prompts. */
const WORK_FILTER_LABELS: Record<string, string> = {
  all: 'workFilter.all',
  todo: 'workStatus.todo',
  in_progress: 'workStatus.in_progress',
  done: 'workStatus.done',
  none: 'workStatus.none',
};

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
  loading,
  failed,
  onRetry,
  prompts: allRows,
  activeBrandId,
  volumeByPromptId,
  estimateByPromptId,
  visibility,
  positions,
  rangeLabel,
  positionsWindow,
  positionsPreset,
  regionFilter,
  tableViews,
  onTableViewsChange,
  improvingSeed,
  volumesPending,
  volumesAnalyzing = false,
  locationFilter,
  notices,
  trackNow,
  statusFilter,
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
}: {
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
  /** Each volume as an estimate, keyed like volumeByPromptId (PROMPT-013). */
  estimateByPromptId: Map<string, VolumeEstimate>;
  visibility: Record<string, PromptVisibilitySummary>;
  /** The Positions column per prompt id. */
  positions: Record<string, PromptPositionCell>;
  /** Selected window, so the column tooltips describe the data on screen. */
  rangeLabel: string;
  /** Bounds the table's columns were computed over, for the Positions panel. */
  positionsWindow: { from: string; to?: string };
  positionsPreset: PromptRangePreset;
  /** Selected location; empty means every location. */
  regionFilter: string;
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
   * A volume analysis is running (Analyze, or a new brand's first check):
   * the cells it is filling in say their figures are on their way.
   */
  volumesAnalyzing?: boolean;
  /** The page's Location filter, in the filter row; null when there is one location. */
  locationFilter?: React.ReactNode;
  /**
   * Quiet notes under the filter row, at the right of the count: the prompt
   * locations near the plan's limit, and the prompts not analyzed yet.
   */
  notices?: React.ReactNode;
  /**
   * Track now in the bulk bar, for the selected prompts with no answers yet;
   * undefined for those who can't track.
   */
  trackNow?: {
    /** The active prompts with no answers yet. */
    noAnswers: ReadonlySet<string>;
    /** A run is starting: the button waits for it. */
    busy: boolean;
    onTrack: (prompts: Prompt[]) => void;
  };
  /** Which rows show, set by the usage cards above (PROMPT-012) or the Status filter. */
  statusFilter: PromptStatusFilter;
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
}) {
  const tCommon = useTranslations('common');
  const tManagers = useTranslations('managersOnly');
  const failureToast = useFailureToast();
  const tPrompts = useTranslations('prompts');
  const tVolumes = useTranslations('prompts.volumeInsights');
  // The active prompts a running analysis is filling in: their Volume and
  // Competition cells say the figures are on their way, not a dash.
  const volumeOnItsWay = (p: Prompt) =>
    volumesAnalyzing && p.isActive && !volumeByPromptId.has(p.id);
  // One tooltip for every prompt and topic the table cuts short.
  const fullText = useMemo(() => createClampedTextHandle(), []);
  const volumeNote = useMemo(() => createEstimateNoteHandle(), []);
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
  const tActions = useTranslations('readOnly.actions');
  const { canManage } = useUserRole();
  const brandName = useBrandStore(
    (st) => st.brands.find((b) => b.id === activeBrandId)?.name ?? '',
  );
  // The columns shown and their order (PROMPT-015a): the person's view, else
  // the brand's shared one, else today's. Read with the rows, so the table
  // opens on them.
  const columns = visibleColumns(effectiveView(tableViews.mine, tableViews.brand));
  // The Improve link sits in the Work cell; with Work hidden (the default),
  // under the prompt's position, whose panel it opens.
  const workShown = columns.includes('work');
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
  const trackedLocations = useMemo(() => matrixLocations(allRows), [allRows]);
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
        toast.error(tDelete('notDeleted', { kept, total: ids.length }));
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
        toast.success(
          prompt.isActive
            ? tPrompts('rowMenu.paused')
            : prompt.waitingSince
              ? tWaiting('tracked')
              : tPrompts('rowMenu.resumed'),
          { description: prompt.text },
        );
        onChanged();
      } catch (err) {
        toast.error(serverError(err, tErrors('updateFailed')));
      }
    },
    [onChanged, onSwap, tWaiting, tErrors, serverError, tPrompts],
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
          toast.success(tPrompts('table.bulkDone', { action: verb, count: result.updated }));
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
    [onChanged, tErrors, serverError, tPrompts],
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
  const [workFilter, setWorkFilter] = useState<'all' | 'none' | PromptWorkStatus>('all');
  // Where the brand stands in each prompt's answers: Best, Good, Late, Missing.
  const [performanceFilter, setPerformanceFilter] = useState<PerformanceFilter>('all');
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
  const [bulkTags, setBulkTags] = useState<{
    open: boolean;
    preset: BulkTagsPreset | null;
  }>({ open: false, preset: null });
  // Add or remove platforms on the selected prompts (00564), where the plan
  // has tracking slots.
  const [bulkPlatforms, setBulkPlatforms] = useState<{
    open: boolean;
    preset: BulkPlatformsPreset | null;
  }>({ open: false, preset: null });
  const { visibleScrapers: platformChoices } = useAllowedEngines(false);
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
  const activeSort: AllPromptsSortKey = isAllPromptsSortKey(rawSort) ? rawSort : 'visibility';
  const dir: SortDir = searchParams.get('dir') === 'asc' ? 'asc' : 'desc';
  // With Late or Missing picked and no column, the furthest behind come first
  // (see compareLateness).
  const latenessOrder = isBehind(performanceFilter) && !isAllPromptsSortKey(rawSort);

  // Click a header to sort: a new column starts at desc ("show me the extremes");
  // re-clicking the active column toggles desc⇄asc. Persisted to the URL so the
  // sort survives reloads and is shareable (matches the existing `tab` sync).
  // Shallow history update — same reasoning as the tab sync: pure client
  // state must not trigger an RSC round-trip that can block the action queue.
  const handleSort = useCallback(
    (key: AllPromptsSortKey) => {
      const params = new URLSearchParams(Array.from(searchParams.entries()));
      // Position is best when lowest, so it starts at asc (#1 first). Under the
      // furthest-behind order no column is active, so any header starts afresh.
      const nextDir: SortDir =
        activeSort === key && !latenessOrder
          ? dir === 'desc'
            ? 'asc'
            : 'desc'
          : key === 'position'
            ? 'asc'
            : 'desc';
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
  const searched = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = [...prompts];
    if (q) {
      list = list.filter(
        (p) => p.text.toLowerCase().includes(q) || (p.category ?? '').toLowerCase().includes(q),
      );
    }
    list = list.filter((p) => matchesStatusFilter(p, statusFilter, now));
    if (workFilter !== 'all' && !board) {
      list = list.filter((p) =>
        workFilter === 'none' ? statusOf(p) === null : statusOf(p) === workFilter,
      );
    }
    if (tagFilter.length > 0) {
      list = list.filter((p) =>
        tagMatch === 'all'
          ? tagFilter.every((tag) => (p.tags ?? []).includes(tag))
          : tagFilter.some((tag) => (p.tags ?? []).includes(tag)),
      );
    }
    return list;
  }, [prompts, search, statusFilter, workFilter, board, tagFilter, tagMatch, statusOf, now]);
  const tagOptions = useMemo(
    () => [...new Set(prompts.flatMap((p) => p.tags ?? []))].sort(),
    [prompts],
  );
  // A bulk removal can take the last prompt carrying a filtered tag, and the
  // popover lists only live options, so the filter would stick on a tag that
  // can't be cleared — with no tags left it would vanish while the table
  // stays empty. Prune the filter to the live options; on a brand switch,
  // start over. Adjust-state-during-render, like the positions panel above.
  if (tagFilterBrand !== activeBrandId) {
    setTagFilterBrand(activeBrandId);
    if (tagFilter.length > 0) setTagFilter([]);
  } else if (tagFilter.length > 0) {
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
    () =>
      stageFilter === 'all'
        ? searched
        : searched.filter((p) => matchesStage(stageOf(p), stageFilter)),
    [searched, stageFilter, stageOf],
  );
  const stageSummary = useMemo(
    () =>
      stageSummaries(
        performanceFilter === 'all'
          ? searched
          : searched.filter((p) => positions[p.id]?.performance === performanceFilter),
        stageOf,
        // A prompt with no answers in the range shows a dash, so it isn't averaged in.
        (p) => (visibility[p.id] ? (visibility[p.id].score ?? 0) : null),
      ),
    [searched, performanceFilter, positions, stageOf, visibility],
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

  const performanceCounts = useMemo(() => {
    const counts: Record<PerformanceFilter, number> = {
      all: staged.length,
      best: 0,
      good: 0,
      late: 0,
      missing: 0,
    };
    for (const p of staged) {
      const performance = positions[p.id]?.performance;
      if (performance) counts[performance] += 1;
    }
    return counts;
  }, [staged, positions]);
  // The menu's options, each with its count, as the old "Late or missing · N" read.
  const performanceItems = PERFORMANCE_FILTERS.map((value) => ({
    value,
    label:
      value === 'all'
        ? tPerformance('all')
        : tPerformance('option', {
            label: tPerformance(value),
            count: format.number(performanceCounts[value]),
          }),
  }));

  const filtered = useMemo(() => {
    const list =
      performanceFilter === 'all'
        ? [...staged]
        : staged.filter((p) => positions[p.id]?.performance === performanceFilter);
    if (latenessOrder) {
      // Equally far behind: the more visible prompt first, as the table opens.
      const score = (p: Prompt) => visibility[p.id]?.score ?? 0;
      return list.sort(
        (a, b) =>
          compareLateness(positions[a.id], positions[b.id]) ||
          compareNullsLast(score(a), score(b), 'desc'),
      );
    }

    const rowOf = (p: Prompt) => {
      const volume = volumeByPromptId.get(p.id);
      return {
        createdAt: p.createdAt,
        visibility: visibility[p.id],
        position: positions[p.id],
        volume: volume && {
          estAiVolume: volume.estAiVolume,
          confidence: estimateByPromptId.get(p.id)?.confidence,
        },
      };
    };

    const sorted = list.sort((a, b) => comparePromptSortRows(activeSort, rowOf(a), rowOf(b), dir));
    // Until a column is picked, prompts added within the last day lead: Track
    // on Insights opens this table to show them.
    return isAllPromptsSortKey(rawSort) ? sorted : newFirst(sorted, now);
  }, [
    staged,
    performanceFilter,
    latenessOrder,
    rawSort,
    activeSort,
    dir,
    visibility,
    positions,
    volumeByPromptId,
    estimateByPromptId,
    now,
  ]);

  // Pagination for the main prompt list.  resetKey encodes every variable that
  // changes the visible row set (search text, sort column, sort direction, work
  // status filter) so usePagination jumps back to page 0 automatically when
  // any filter or sort changes — satisfying the issue's acceptance criteria.
  const promptsResetKey = `${search}::${statusFilter}::${workFilter}::${performanceFilter}::${stageFilter}::${activeSort}::${dir}`;
  // From every row, pending deletes included, so the title agrees with the
  // usage cards until a delete actually lands after its Undo window.
  const statusCounts = useMemo(() => countByStatus(allRows, now), [allRows, now]);
  const promptsPager = usePagination(filtered.length, promptsResetKey);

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
        rows: viewRows(filtered.slice(promptsPager.start, promptsPager.end), (p) => ({
          ref: p.id,
          label: p.text,
        })),
        total: filtered.length,
      } satisfies ChatPageView);
  useEffect(() => {
    onChatView?.(chatView ? (JSON.parse(chatView) as ChatPageView) : null);
  }, [onChatView, chatView]);
  useEffect(() => () => onChatView?.(null), [onChatView]);

  // Rows ticked for the bulk action bar. Only rows on screen can be ticked,
  // so the selection starts over whenever the rows on screen change.
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const selectionKey = [
    activeBrandId,
    promptsResetKey,
    promptsPager.page,
    regionFilter,
    positionsWindow.from,
    positionsWindow.to ?? '',
  ].join('::');
  const [prevSelectionKey, setPrevSelectionKey] = useState(selectionKey);
  if (prevSelectionKey !== selectionKey) {
    setPrevSelectionKey(selectionKey);
    setSelectedIds(new Set());
  }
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
    !loading && layout === 'table' && columns.includes('work')
      ? filtered.slice(promptsPager.start, promptsPager.end).map((p) => p.id)
      : [],
    positionsId !== null,
    improvingSeed,
  );

  // Sorted by volume, the rows wait for the volumes rather than move when they come.
  const state = promptsTableState({
    loading: loading || (volumesPending && activeSort === 'volume' && !latenessOrder),
    failed,
    rows: prompts.length,
  });
  if (state === 'loading') {
    return (
      <div className="flex items-center justify-center py-10">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (state === 'failed') {
    return (
      <Card>
        <CardContent className="py-14 text-center text-sm">
          <AlertCircle className="mx-auto h-9 w-9 text-destructive/60" />
          <p className="mt-2 font-medium">{tPrompts('loadError')}</p>
          <Button className="mt-4 gap-2" size="sm" variant="outline" onClick={onRetry}>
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

  const pageRows = filtered.slice(promptsPager.start, promptsPager.end);
  const pageIds = pageRows.map((p) => p.id);
  const selectedPrompts = pageRows.filter((p) => selectedIds.has(p.id));
  const bulkResumeQuota = resumeQuota(selectedPrompts, locationQuota);
  // The selected prompts Track now can start: active, with no answers yet.
  const trackable = trackNow ? selectedPrompts.filter((p) => trackNow.noAnswers.has(p.id)) : [];
  // A delete that fits in one call is over before the bar could say so.
  const showDeleteProgress = deleteProgress !== null && deleteProgress.total > PROMPT_DELETE_BATCH;

  // The columns, by id, in today's order; the view picks and orders them (PROMPT-015a).
  const headCells: Record<PromptColumnId, React.ReactNode> = {
    topic: (
      <ColHead key="topic" tooltip={tTips('topic')}>
        {tColumns('labels.topic')}
      </ColHead>
    ),
    stage: (
      <ColHead key="stage" className="text-center" tooltip={tTips('stage')}>
        {tColumns('labels.stage')}
      </ColHead>
    ),
    status: (
      <ColHead key="status" className="text-center" tooltip={tTips('status')}>
        {tColumns('labels.status')}
      </ColHead>
    ),
    platforms: (
      <ColHead key="platforms" tooltip={tTips('platforms')}>
        {tColumns('labels.platforms')}
      </ColHead>
    ),
    work: (
      <ColHead key="work" className="text-center" tooltip={tTips('work')}>
        {tColumns('labels.work')}
      </ColHead>
    ),
    visibility: (
      <SortableHead
        key="visibility"
        className="text-end"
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
        className="text-end"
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
        className="text-end"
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
    volume: (
      <SortableHead
        key="volume"
        className="text-end"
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
      <ColHead key="competition" className="text-center" tooltip={tTips('competition')}>
        {tColumns('labels.competition')}
      </ColHead>
    ),
    runs: (
      <SortableHead
        key="runs"
        className="text-end"
        tooltip={tTips('runs', { range: rangeLabel })}
        sortKey="runs"
        activeSort={latenessOrder ? null : activeSort}
        dir={dir}
        onSort={handleSort}
      >
        {tColumns('labels.runs')}
      </SortableHead>
    ),
    added: (
      <SortableHead
        key="added"
        className="text-end"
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
        className="text-end"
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

  return (
    <Card data-tour="positions">
      {/* The filters first, then what they show: the count, the status
          filter's note and, at the right, the prompts missing volume and
          competition. The line sits apart from the filters, with the table. */}
      <CardHeader className="gap-2 pb-2">
        {/* 6px apart, so the filters, Columns and Prompt öner fit one line at
            1440px with the menu open (owner, 12 Dec 2026). */}
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2" data-filter-row>
          <div
            role="group"
            aria-label={tLocations('view')}
            className="inline-flex gap-0.5 rounded-full p-0.5 bg-transparent dark:bg-muted/40"
          >
            {PROMPT_LAYOUTS.map((l) => (
              <button
                key={l}
                type="button"
                aria-pressed={layout === l}
                onClick={() => changeLayout(l)}
                // Read ahead, so the Locations view opens on its data.
                onPointerEnter={l === 'locations' ? prefetchLocations : undefined}
                onFocus={l === 'locations' ? prefetchLocations : undefined}
                className={cn(
                  'h-7 rounded-full px-3 text-xs transition-colors',
                  layout === l ? SEGMENT_ON + ' font-medium' : SEGMENT_OFF,
                )}
              >
                {l === 'board' ? tBoard('layout') : tLocations(l)}
              </button>
            ))}
          </div>
          <Select
            value={statusFilter}
            onValueChange={(v) => onStatusFilterChange((v as PromptStatusFilter | null) ?? 'all')}
            items={STATUS_FILTERS.map((value) => ({ value, label: statusLabel(value) }))}
          >
            {/* Each filter is as wide as its choice (owner, 12 Dec 2026), so
                Columns and Prompt öner fit on the filters' row. */}
            <SelectTrigger className="h-8 text-xs" aria-label={tStatus('label')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUS_FILTERS.map((value) => (
                <SelectItem key={value} value={value}>
                  {statusLabel(value)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {/* The Board has no Work filter: its columns are the work statuses. */}
          {!board && (
            <Select
              value={workFilter}
              onValueChange={(v) => setWorkFilter((v as typeof workFilter) ?? 'all')}
            >
              <SelectTrigger className="h-8 text-xs">
                <SelectValue placeholder={tPrompts('workFilter.all')}>
                  {(value) =>
                    tPrompts(WORK_FILTER_LABELS[(value as string) ?? 'all'] ?? 'workFilter.all')
                  }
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
          )}
          {locationFilter}
          <TagFilter
            tagOptions={tagOptions}
            tagFilter={tagFilter}
            tagMatch={tagMatch}
            onFilterChange={setTagFilter}
            onMatchChange={setTagMatch}
          />
          <Select
            value={performanceFilter}
            onValueChange={(v) => changePerformance((v as PerformanceFilter | null) ?? 'all')}
            items={performanceItems}
          >
            <SelectTrigger
              className="h-8 text-xs"
              aria-label={tPerformance('label')}
              title={tPerformance('title')}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {performanceItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={stageFilter}
            onValueChange={(v) => setStageFilter((v as StageFilter | null) ?? 'all')}
            items={stageItems}
          >
            <SelectTrigger
              className="h-8 text-xs"
              aria-label={tFunnel('filter')}
              title={tStage('title')}
            >
              <SelectValue />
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
          {layout === 'table' && (
            <ColumnsPanel
              brandId={activeBrandId}
              brandName={brandName}
              canManage={canManage}
              views={tableViews}
              onViewsChange={onTableViewsChange}
              locations={trackedLocations}
            />
          )}
          {onSuggestPrompts && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-action="prompts.suggestPrompts"
              title={tPrompts('suggestButton.title')}
              onClick={onSuggestPrompts}
              className="h-8 gap-1.5 border-gold text-xs shadow-[0_0_0_1px_var(--gold)] hover:bg-[color-mix(in_oklab,var(--gold)_10%,var(--card))]"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {tPrompts('suggestButton.label')}
              {suggestionCount ? (
                <span className="rounded-full bg-[color-mix(in_oklab,var(--gold)_22%,var(--card))] px-1.5 py-px text-[11px] font-semibold tabular-nums">
                  {tPrompts('suggestButton.ready', { count: suggestionCount })}
                </span>
              ) : null}
            </Button>
          )}
          {/* Search last, at the right and wider (owner, 12 Dec 2026): too wide
              for what's left of the filters' line, it goes under them, and
              shares that line with Prompt öner when the window is narrower. */}
          <div data-search className="relative ms-auto w-full sm:w-80">
            <Search className="absolute start-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder={tCommon('searchPrompts')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="ps-8 h-8 text-xs"
            />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <CardTitle className="text-sm font-medium">
              {statusFilter === 'waiting'
                ? tWaiting('table', { count: format.number(statusCounts.waiting) })
                : tUsage(`table.${statusFilter}`, {
                    count: format.number(statusCounts[statusFilter]),
                  })}
            </CardTitle>
            {statusFilter !== 'all' && (
              <span className="text-xs text-muted-foreground">
                {tUsage('table.filtered')} ·{' '}
                <button
                  type="button"
                  onClick={() => onStatusFilterChange('all')}
                  className="underline underline-offset-2 hover:text-foreground"
                >
                  {tUsage('table.showAll', { count: format.number(statusCounts.all) })}
                </button>
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1" data-notices>
            {notices}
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
            onAddLocations={guard(() => setAddLocations({ open: true, preset: { mode: 'add' } }), {
              action: tActions('changeLocations'),
            })}
            onRemoveLocations={guard(
              () => setAddLocations({ open: true, preset: { mode: 'remove' } }),
              { action: tActions('removeLocations') },
            )}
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
            onClear={() => setSelectedIds(new Set())}
          />
        )}
        {layout === 'locations' ? (
          <LocationMatrix
            brandId={activeBrandId}
            rows={filtered}
            pageRows={pageRows}
            window={positionsWindow}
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
          <Table stickyHeader stickyFirstColumn scrollHint>
            {latenessOrder && (
              <TableCaption className="sr-only">{tPerformance('order')}</TableCaption>
            )}
            <TableHeader>
              <TableRow>
                <TableHead className="ps-6">
                  {onEditPrompt ? (
                    <div className="flex items-center gap-3">
                      <Checkbox
                        checked={allSelected(pageIds, selectedIds)}
                        onCheckedChange={() => setSelectedIds(toggleAll(pageIds, selectedIds))}
                        aria-label={tPrompts('table.selectPage')}
                      />
                      <span className="inline-flex items-center gap-1">
                        {tCommon('prompt')}
                        <InfoTip content={tTips('prompt')} />
                      </span>
                    </div>
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      {tCommon('prompt')}
                      <InfoTip content={tTips('prompt')} />
                    </span>
                  )}
                </TableHead>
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
                {onEditPrompt && (
                  <TableHead className="text-end pe-6 w-[60px]">
                    <span className="sr-only">{tPrompts('table.actions')}</span>
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {pageRows.map((p) => {
                const vol = volumeByPromptId.get(p.id);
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
                      <PlatformMarks platforms={p.platforms} />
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
                    <TableCell key="visibility" className="text-end">
                      {vis ? (
                        <div
                          className="inline-flex items-center gap-2 justify-end min-w-[110px]"
                          title={tPrompts(
                            vis.positionFactor !== null
                              ? 'table.visibilityTitleFactor'
                              : 'table.visibilityTitle',
                            {
                              mentioned: vis.mentionAnswers,
                              runs: vis.runs,
                              range: rangeLabel,
                              cited: vis.citationAnswers,
                              factor: vis.positionFactor?.toFixed(2) ?? '',
                              rate: vis.visibilityRate,
                              visible: vis.visibleRuns,
                            },
                          )}
                        >
                          <span
                            className={cn(
                              'text-sm font-semibold tabular-nums',
                              visibilityColorClass(vis.score ?? 0),
                            )}
                          >
                            {vis.score ?? 0}
                          </span>
                          <div className="h-1.5 w-16 rounded-full bg-muted overflow-hidden">
                            <div
                              className={cn(
                                'h-full rounded-full',
                                visibilityBarClass(vis.score ?? 0),
                              )}
                              style={{
                                width: `${Math.min(100, Math.max(0, vis.score ?? 0))}%`,
                              }}
                            />
                          </div>
                        </div>
                      ) : (
                        noAnswers('visibility')
                      )}
                    </TableCell>
                  ),
                  mentions: (
                    <TableCell key="mentions" className="text-end tabular-nums text-sm">
                      {vis ? formatNumber(vis.totalMentions) : noAnswers('mentions')}
                    </TableCell>
                  ),
                  citations: (
                    <TableCell key="citations" className="text-end tabular-nums text-sm">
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
                            <PositionValue cell={positions[p.id]} vis={vis} />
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
                        <div className="w-6">
                          {/* Whenever it has answers: a prompt never named is the one to open. */}
                          {opensPositionsPanel(vis) && (
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="outline"
                              aria-label={tPrompts('table.viewPositions', { prompt: p.text })}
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
                    <TableCell key="volume" className="text-end">
                      {volumesPending ? (
                        <Skeleton data-volume-pending className="ms-auto h-4 w-16" />
                      ) : vol ? (
                        <EstimateRange
                          estimate={estimateByPromptId.get(p.id)!}
                          handle={volumeNote}
                          className="text-sm font-semibold"
                        />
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
                        <span className="text-xs text-muted-foreground">—</span>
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
                      className="text-end tabular-nums text-sm"
                      title={
                        vis
                          ? runsCellTitle(
                              vis.runs,
                              p.platforms.length,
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
                      className="text-end text-xs whitespace-nowrap text-muted-foreground"
                      title={new Date(p.createdAt).toLocaleString(locale, {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    >
                      {formatDate(p.createdAt)}
                    </TableCell>
                  ),
                  lastRun: (
                    <TableCell key="lastRun" className="text-end text-xs text-muted-foreground">
                      {pendingAt === 'lastRun'
                        ? noAnswers('lastRun')
                        : formatRelative(vis?.lastRunAt, tCommon)}
                    </TableCell>
                  ),
                };
                return (
                  <TableRow
                    key={p.id}
                    className={cn(
                      'hover:bg-muted/50',
                      opensPositionsPanel(vis) && 'cursor-pointer',
                    )}
                    data-state={selectedIds.has(p.id) ? 'selected' : undefined}
                    // A click on the row's free space opens See positions, as the
                    // chart button does (which stays, for the keyboard).
                    onClick={(event) => {
                      if (opensPositionsPanel(vis) && isRowOwnClick(event, window.getSelection()))
                        openPositionsPanel(p.id);
                    }}
                  >
                    {/* Pinned on the left with the checkbox (stickyFirstColumn), on the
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
                      </div>
                      {(p.tags ?? []).length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {(p.tags ?? []).map((tag) => (
                            <Badge key={tag} variant="secondary" className="text-[10px]">
                              {tag}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </TableCell>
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
                              className="font-normal"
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
              })}
            </TableBody>
          </Table>
        )}
        <ClampedTextTooltip handle={fullText} />
        <EstimateNoteTooltip handle={volumeNote} />
        {!board && (
          <TablePager
            page={promptsPager.page}
            totalPages={promptsPager.totalPages}
            total={filtered.length}
            start={promptsPager.start}
            end={promptsPager.end}
            onPage={promptsPager.setPage}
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
              {tPerformance('none', { label: tPerformance(performanceFilter) })}{' '}
              <button
                type="button"
                onClick={() => changePerformance('all')}
                className="underline underline-offset-2 hover:text-foreground"
              >
                {tPerformance('showAll')}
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
      {onEditPrompt && (
        <>
          <AddLocationsDialog
            open={addLocations.open}
            onOpenChange={(open) => setAddLocations((prev) => ({ ...prev, open }))}
            brandId={activeBrandId}
            prompts={filtered}
            selectedIds={selectedIds}
            preset={addLocations.preset}
            onDone={() => {
              // The prompts' locations changed: read the matrix again.
              clearLocationMatrixCache();
              onChanged();
            }}
          />
          <BulkTagsDialog
            open={bulkTags.open}
            onOpenChange={(open) => setBulkTags((prev) => ({ ...prev, open }))}
            prompts={filtered}
            selectedIds={selectedIds}
            preset={bulkTags.preset}
            onDone={onChanged}
          />
          {slots && (
            <BulkPlatformsDialog
              open={bulkPlatforms.open}
              onOpenChange={(open) => setBulkPlatforms((prev) => ({ ...prev, open }))}
              prompts={filtered}
              selectedIds={selectedIds}
              preset={bulkPlatforms.preset}
              platforms={platformChoices}
              slots={slots}
              onDone={onChanged}
            />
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

/**
 * Aggregates related keyword clusters across all prompts. Keywords can appear
 * in multiple prompts (e.g. "most reliable luxury cars"), so we sum their
 * volumes and keep a unique row per normalised keyword to avoid duplicate
 * React keys and double-counted totals.
 */
function SimilarTopicsList({ volumes }: { volumes: PromptVolume[] }) {
  const t = useTranslations('prompts.similarTopics');
  const sorted = aggregatePromptVolumeClusters(volumes).slice(0, 8);

  const maxVol = sorted[0]?.volume || 1;

  return (
    <div className="w-full space-y-2">
      {sorted.map((item) => {
        const key = item.keyword.trim().toLowerCase();
        return (
          <div key={key} className="flex items-center gap-2 text-xs">
            <span
              className="w-32 shrink-0 text-muted-foreground truncate"
              title={
                item.occurrences > 1
                  ? t('keywordIn', { keyword: item.keyword, count: item.occurrences })
                  : item.keyword
              }
            >
              {item.keyword}
            </span>
            <div className="flex-1 h-1.5 rounded-full bg-muted overflow-hidden">
              <div
                className="h-full rounded-full bg-foreground/60 transition-all"
                style={{ width: `${(item.volume / maxVol) * 100}%` }}
              />
            </div>
            <span className="w-12 text-end font-medium tabular-nums text-foreground">
              {formatCompactNumber(item.volume)}
            </span>
          </div>
        );
      })}
      {sorted.length === 0 && (
        <p className="text-xs text-muted-foreground text-center py-4">{t('noKeywords')}</p>
      )}
    </div>
  );
}
