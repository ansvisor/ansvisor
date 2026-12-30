'use client';

import { useState, useEffect, useCallback, useMemo, useRef, type ReactNode } from 'react';
import { HeaderIconAction } from '@/components/layout/header-icon-action';
import { useLocale, useTranslations } from 'next-intl';
import { useFailureToast } from '@/hooks/use-failure-toast';
import { useCaughtErrorText, useServerErrorText } from '@/hooks/use-server-error';
import {
  ClampedText,
  ClampedTextPreview,
  ClampedTextTooltip,
  createClampedTextHandle,
  useTextCut,
  type ClampedTextHandle,
} from '@/components/prompts/clamped-text';
import { CardImage, CardImageScope } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DotBadge } from '@/components/ui/dot-badge';
import { IMPACT_DOT, STATUS_DOT } from '@/components/content/opportunity-badges';
import { DisabledReason } from '@/components/ui/disabled-reason';
import { Input } from '@/components/ui/input';
import { DatePicker } from '@/components/ui/date-picker';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Combobox,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
  ComboboxValue,
} from '@/components/ui/combobox';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Lightbulb,
  Send,
  PlugZap,
  Check,
  Search,
  X,
  Settings2,
  Trash2,
  Download,
  Plus,
  ChevronDown,
} from 'lucide-react';
import { PanelSizeButtons, useSheetSize } from '@/components/ui/panel-size';
import { noteExport } from '@/lib/activity-log/note-transfer';
import { cn } from '@/lib/utils';
import { useAiText } from '@/hooks/use-ai-text';
import { useBrandStore } from '@/stores/use-brand-store';
import { useChatPageContext } from '@/components/chat/panel/chat-panel-context';
import type { ChatPageFilter } from '@/lib/chat/page-context';
import { viewRows } from '@/lib/chat/page-view';
import { useAssetTypeLabel } from '@/hooks/use-asset-type-label';
import {
  generateOpportunitiesOnDemand,
  getGenerationJobStatus,
  type OpportunityPrompt,
  type OpportunityTopic,
  updateOpportunityStatus,
  sendToWebhook,
  bulkSendToWebhook,
  bulkUpdateStatus,
  bulkDeleteOpportunities,
} from '@/lib/actions/content';
import type { ContentOpportunity, ContentOpportunityStatus } from '@/types';
import { toast } from 'sonner';
import { useRouter } from '@/i18n/navigation';
import { NewContentDialog, type DialogPreset } from '@/components/content/new-content-dialog';
import { setPlanRowPriority } from '@/lib/actions/content-plan';
// The page's reads go side by side through a route (see content-reads.ts).
import {
  getContentUsage,
  getOpportunities,
  getOpportunityAvailability,
  getOpportunityDrafts,
  getOpportunityPrompts,
  getOpportunityTopics,
  getPlanPriorities,
} from '@/lib/content-reads';
import { OpportunityRowMenu } from '@/components/content/opportunity-row-menu';
import { WriteThisDialog } from '@/components/content/write-this-dialog';
import { useUserRole } from '@/hooks/use-user-role';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { bulkSendNotes } from '@/lib/content/bulk-send';
import { newResultMessage } from '@/lib/content/new-result';
import { contentEditorPath } from '@/lib/content/drafts';
import { canWriteOpportunity, opportunityStart } from '@/lib/content/opportunity-start';
import { siteTypeOf } from '@/lib/content/page-types';
import { WebhookSettingsDialog } from './_webhook-settings';
import {
  WorkflowSendDialog,
  useWorkflowDestination,
  workflowHost as hostOf,
  workflowMissing as missingIn,
} from '@/components/content/workflow-send';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { OpportunityDetail } from '@/components/content/opportunity-detail';
import { ContentUsageCard } from '@/components/content/content-usage-card';
import { OpportunityFlowTip } from '@/components/content/opportunity-flow-tip';
import { InfoTip } from '@/components/settings/info-tip';
import { opportunityFlowState } from '@/lib/opportunity-flow';
import { hasContentQuota, onDemandMax, type ContentUsage } from '@/lib/content-usage';
import { isNoPlan } from '@/lib/billing/no-plan';
import { suggestedBounds, suggestedDate, type SuggestedRange } from '@/lib/suggested-date';
import {
  DEFAULT_OPPORTUNITY_SORT,
  OPPORTUNITY_SORTS,
  opportunityScope,
  type OpportunitySort,
} from '@/lib/content/opportunity-list';
import {
  NewOpportunitiesDialog,
  type NewOpportunitiesInput,
} from '@/components/content/new-opportunities-dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { LoadingDots } from '@/components/ui/loading-dots';
import { PAGE_SIZE, TablePager, usePagination } from '@/components/table-pager';
import { GoogleSheetsExport } from '@/components/google-sheets-export';
import { BoardViewToggle } from '@/components/board/view-toggle';
import { OpportunityBoard } from '@/components/content/opportunity-board';
import { OPPORTUNITY_VIEWS, type OpportunityView } from '@/lib/content/opportunity-board';
import { toCsv } from '@/lib/csv';
import { readUrlChoice, writeUrlParams } from '@/lib/url-state';
import { exportFileName } from '@/lib/white-label/export-name';
import { actionCode } from '@/lib/action-center/action-ref';
import { ContentHeader } from '@/components/content/content-header';
import { FirstRunEmptyState } from '@/components/first-run/first-run-empty-state';
import { MaturityNotice, PreviewBadge } from '@/components/content/maturity-notice';
import {
  OpportunityStageBadge,
  OpportunityStageRow,
} from '@/components/content/opportunity-stages';
import { SteadinessLine, UnsteadyFilterChip } from '@/components/content/opportunity-unsteady';
import {
  OPPORTUNITY_STAGES,
  opportunityStage,
  type OpportunityStage,
  type OpportunityStageCounts,
} from '@/lib/content/opportunity-stage';
import type { OpportunityMaturity } from '@/lib/content/maturity';
import { useFirstRun } from '@/hooks/use-first-run';

const GENERATION_STORAGE_KEY = 'aeo:content-generation';

// Filters and sort kept in the URL (#897); defaults are left out of it.
const STATUS_VALUES = [
  'all',
  'new',
  'reviewed',
  'sent',
  'in_progress',
  'done',
  'dismissed',
  'archived',
] as const;
const IMPACT_VALUES = ['all', 'high', 'medium', 'low'] as const;
const TYPE_VALUES = ['all', 'owned', 'earned'] as const;
const SOURCE_VALUES = ['all', 'system', 'manual', 'prompt', 'action'] as const;
const SUGGESTED_VALUES = ['all', 'month', 'last30', 'custom'] as const;
const ON_SITE_VALUES = ['show', 'hide'] as const;
const STAGE_VALUES = ['all', ...OPPORTUNITY_STAGES] as const;
const UNSTEADY_VALUES = ['all', 'only'] as const;
const URL_DEFAULTS = {
  status: 'all',
  impact: 'all',
  type: 'all',
  source: 'all',
  stage: 'all',
  suggested: 'all',
  onSite: 'show',
  from: '',
  to: '',
  sort: DEFAULT_OPPORTUNITY_SORT,
  view: 'list',
  named: 'all',
};

/** When the list was last opened, per brand: rows suggested since get a dot. */
const LAST_VISIT_KEY = 'aeo:content-last-visit:';

/**
 * The visit before this one, read once per brand per page load and cached,
 * so running the effect twice (React's development mode does) doesn't read
 * back the visit it just recorded.
 */
const visitBefore = new Map<string, number | null>();
function previousVisit(brandId: string): number | null {
  if (!visitBefore.has(brandId)) {
    let previous: number | null = null;
    try {
      const key = LAST_VISIT_KEY + brandId;
      previous = Number(localStorage.getItem(key)) || null;
      localStorage.setItem(key, String(Date.now()));
    } catch {}
    visitBefore.set(brandId, previous);
  }
  return visitBefore.get(brandId) ?? null;
}

/** Used when the month's usage couldn't be read; the server still caps it. */
const FALLBACK_REQUEST_MAX = 3;

const OPPORTUNITY_EXPORT_HEADERS = [
  'title',
  'type',
  'impact',
  'score',
  'status',
  'related_prompt',
  'suggested_at',
];
// The export pages through the filtered list; the cap keeps a runaway brand
// from pinning the browser.
const EXPORT_PAGE_SIZE = 200;
const EXPORT_MAX_ROWS = 10_000;
const GENERATION_TIMEOUT_MS = 3 * 60 * 1000;

interface GenerationJob {
  brandId: string;
  jobId: string;
  startedAt: number;
  /** How many a "+ New" request asked for: the placeholder rows shown meanwhile. */
  count?: number;
}

function saveGenerationJob(job: GenerationJob) {
  try {
    localStorage.setItem(GENERATION_STORAGE_KEY, JSON.stringify(job));
  } catch {}
}

function loadGenerationJob(): GenerationJob | null {
  try {
    const raw = localStorage.getItem(GENERATION_STORAGE_KEY);
    if (!raw) return null;
    const job = JSON.parse(raw) as GenerationJob;
    if (Date.now() - job.startedAt > GENERATION_TIMEOUT_MS) {
      localStorage.removeItem(GENERATION_STORAGE_KEY);
      return null;
    }
    return job;
  } catch {
    return null;
  }
}

function clearGenerationJob() {
  try {
    localStorage.removeItem(GENERATION_STORAGE_KEY);
  } catch {}
}

/** When it was suggested, relative for a week, with the full date on hover. */
function SuggestedCell({
  createdAt,
  locale,
  isNew,
  newLabel,
}: {
  createdAt: string;
  locale: string;
  isNew: boolean;
  newLabel: string;
}) {
  const { label, full } = suggestedDate(createdAt, locale);
  return (
    <span className="inline-flex items-center gap-1.5" title={full}>
      {isNew && (
        <span
          className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
          role="img"
          aria-label={newLabel}
          title={newLabel}
        />
      )}
      {label}
    </span>
  );
}

/**
 * What an opportunity was built for, as a tag before its description: a
 * group of related prompts in a topic (cluster opportunities, #857), or a
 * single prompt (the older generator), both as a plain grey tag so the row's
 * badges carry its only colours.
 */
function OpportunityScope({ opp }: { opp: ContentOpportunity }) {
  const t = useTranslations('content.scope');
  const scope = opportunityScope(opp);
  const group = scope.kind === 'group';
  const label =
    scope.kind === 'group'
      ? scope.topic
        ? t('group', { topic: scope.topic, count: scope.count })
        : t('groupNoTopic', { count: scope.count })
      : scope.kind === 'action'
        ? scope.actionNo !== null
          ? t('action', { ref: actionCode({ ...scope, actionNo: scope.actionNo }) })
          : t('actionNoRef')
        : t('single');
  return (
    <span
      className={cn(
        'me-1.5 inline-flex items-center rounded px-1.5 py-px align-middle text-[11px] font-medium leading-4 ring-1 ring-inset',
        // A plain tag in both cases: the row's colour is its badges' dots.
        'bg-muted text-foreground/80 ring-border',
      )}
      title={group ? t('groupHint') : scope.kind === 'action' ? t('actionHint') : t('singleHint')}
    >
      {label}
    </span>
  );
}

/**
 * The Action cell: title and description clamp to one line each. Hover or
 * keyboard focus shows the cut text in the shared tooltip; when either line
 * is cut, the row also gets a preview button that opens both in full without
 * opening the opportunity itself.
 */
function OpportunityTextCell({
  opp,
  handle,
  onOpen,
}: {
  opp: ContentOpportunity;
  handle: ClampedTextHandle;
  onOpen: () => void;
}) {
  const t = useTranslations('content');
  const [titleRef, titleCut] = useTextCut<HTMLParagraphElement>();
  const [descriptionRef, descriptionCut] = useTextCut<HTMLParagraphElement>();
  // Its funnel stage leads the line under the title (owner, 12 Dec 2026): a
  // column of its own would leave the title too little room at 1024px.
  const stageBadge = (
    <OpportunityStageBadge
      opportunity={opp}
      className="me-1.5 h-4 px-1.5 align-middle text-[11px]"
    />
  );
  return (
    <div className="flex items-start gap-1">
      <button
        type="button"
        onClick={onOpen}
        data-guide="opportunity"
        className="block min-w-0 flex-1 text-start hover:underline"
      >
        <ClampedText
          handle={handle}
          text={opp.title}
          render={
            <p
              ref={titleRef}
              className="text-sm font-medium line-clamp-1 wrap-break-word whitespace-normal"
            />
          }
        >
          {/* Written from demand in the brand's first week (maturity.ts). */}
          {opp.sourceData?.preview && <PreviewBadge className="me-1.5" />}
          {opp.sourceData?.reopened && opp.status === 'new' && (
            <Badge
              variant="outline"
              className="me-1.5 border-amber-500/30 bg-amber-500/10 text-[10px] text-amber-700 dark:text-amber-400"
            >
              {t('newSignal')}
            </Badge>
          )}
          {/* Before the title, which is clamped to one line. */}
          {opp.sourceData?.alternativeOf && (
            <Badge
              variant="outline"
              className="me-1.5 align-middle text-[10px] font-normal text-muted-foreground"
              title={t('alternative.of') + ' ' + opp.sourceData.alternativeOf.title}
            >
              {t('alternative.badge')}
            </Badge>
          )}
          {opp.source && opp.source !== 'system' && (
            <Badge
              variant="outline"
              className="me-1.5 align-middle text-[10px] font-normal text-muted-foreground"
              title={t(`sourceHint.${opp.source}`)}
            >
              {t(`source.${opp.source}`)}
            </Badge>
          )}
          {opp.title}
        </ClampedText>
        {/* Some opportunities carry no description; then there is nothing to clamp. */}
        {opp.description ? (
          <ClampedText
            handle={handle}
            text={opp.description}
            render={
              <p
                ref={descriptionRef}
                className="text-xs text-muted-foreground line-clamp-1 wrap-break-word whitespace-normal mt-0.5"
              />
            }
          >
            {stageBadge}
            <OpportunityScope opp={opp} />
            {opp.description}
          </ClampedText>
        ) : opportunityStage(opp) ? (
          <p className="mt-0.5 leading-4">{stageBadge}</p>
        ) : null}
        <SteadinessLine opportunity={opp} />
      </button>
      {titleCut || descriptionCut ? (
        <ClampedTextPreview label={t('showFullText')} heading={opp.title} body={opp.description} />
      ) : null}
    </div>
  );
}

const ALL_PROMPTS = '__all__';

interface PromptFilterItem {
  value: string;
  label: string;
  /** Opportunities for this prompt; null on the "All prompts" row. */
  count: number | null;
}

export default function ContentPage() {
  const t = useTranslations('content');
  const sheetSize = useSheetSize('opportunity');
  const failureToast = useFailureToast();
  const fullText = useMemo(() => createClampedTextHandle(), []);
  const assetTypeLabel = useAssetTypeLabel();
  const tCommon = useTranslations('common');
  const tNav = useTranslations('nav');
  const locale = useLocale();
  const activeBrandId = useBrandStore((s) => s.activeBrandId);
  const activeBrandSlug = useBrandStore((s) => s.getActiveBrand()?.slug);
  // A read-only workspace (plan not active): New, the bulk bar and the rows'
  // actions open the upgrade dialog instead; filters and Export stay open.
  const { guard, isLocked, openUpgrade } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const tManagers = useTranslations('managersOnly');
  const tChat = useTranslations('chatPanel.suggest');
  const tFunnel = useTranslations('insights.funnel');
  const tPerformance = useTranslations('prompts.performance');
  const serverError = useServerErrorText();
  const caughtError = useCaughtErrorText();
  /** A webhook send's refusal in the person's language (LOC-008). */
  const sendError = (result: { error: string; code?: string; status?: number }) =>
    result.code === 'no_webhook'
      ? t('noWorkflowConnected')
      : serverError(result, result.error, result.status);
  // The bulk bar's Dismiss and Delete ask first: the upgrade dialog instead.
  const confirmUnlessLocked =
    (action: string) => (open: boolean, details: { cancel: () => void }) => {
      if (!open || !isLocked) return;
      details.cancel();
      openUpgrade(action);
    };

  const [opportunities, setOpportunities] = useState<ContentOpportunity[]>([]);
  const [total, setTotal] = useState(0);
  // How many each stage holds under the other filters, read with the list
  // for the stage row; null hides it.
  const [stageCounts, setStageCounts] = useState<OpportunityStageCounts | null>(null);
  // The open ones among them: "Available" (Content test 2026-11-19, item 10).
  const [openCount, setOpenCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  // The list, or the Board (?view=board): one column per status, so the
  // status filter steps aside there and the list is read without it.
  const [view, setView] = useState<OpportunityView>('list');
  const board = view === 'board';
  const listStatus = board ? 'all' : statusFilter;
  const [impactFilter, setImpactFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  // The funnel stage of its question (opportunity-stage.ts), or none.
  const [stageFilter, setStageFilter] = useState<OpportunityStage | 'all'>('all');
  // "Hide topics my site has" (item 10): new pages the site has pages like.
  const [hideOnSite, setHideOnSite] = useState(false);
  // Only the ones AI names the brand for sometimes (opportunity-unsteady.tsx).
  const [unsteadyOnly, setUnsteadyOnly] = useState(false);
  const [unsteadyCount, setUnsteadyCount] = useState<number | null>(null);
  // When it was suggested (CONTENT-002); custom takes YYYY-MM-DD bounds.
  const [suggestedRange, setSuggestedRange] = useState<SuggestedRange>('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  // The previous visit, read once per brand before this one is recorded.
  const [lastVisit, setLastVisit] = useState<number | null>(null);
  const [sortOrder, setSortOrder] = useState<string>(DEFAULT_OPPORTUNITY_SORT);
  // The prompt filter (#836) lives in the URL as ?prompt=<id> so a filtered
  // view can be linked to. It is read after mount — useSearchParams would need
  // a Suspense boundary around the page — and loading waits for it, so a
  // linked view never flashes the unfiltered list first.
  const [promptFilter, setPromptFilter] = useState('');
  const [urlRead, setUrlRead] = useState(false);
  // null until loaded for the current brand.
  const [promptOptions, setPromptOptions] = useState<OpportunityPrompt[] | null>(null);
  // Topic filter (#857): matches opportunities through their clusters.
  const [topicFilter, setTopicFilter] = useState('');
  const [topicOptions, setTopicOptions] = useState<OpportunityTopic[]>([]);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkSending, setBulkSending] = useState(false);

  const [webhookOpen, setWebhookOpen] = useState(false);
  // Where Send to workflow posts, for admins and managers (UX-02): read for
  // the brand, and again when the webhook settings close. Unread (null)
  // hides the action; a failed read still sends, after the same question.
  const [workflowReads, setWorkflowReads] = useState(0);
  // Send to workflow asks first, naming the webhook's host and the count:
  // a row, the bulk bar, or the drawer's panel (its own send).
  const [sendConfirm, setSendConfirm] = useState<
    { id: string } | { bulk: true } | { send: () => void } | null
  >(null);
  // This billing period's content usage (CONTENT-001); null hides the card.
  const [contentUsage, setContentUsage] = useState<ContentUsage | null>(null);
  // Bumped after a "+ New" run, which may use quota without changing the total.
  const [usageVersion, setUsageVersion] = useState(0);
  // Needs with and without an opportunity, for the note on why none arrive
  // overnight; null hides it.
  const [needs, setNeeds] = useState<{ needs: number; open: number } | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  // Placeholder rows while a "+ New" request runs (CONTENT-003).
  const [pendingCount, setPendingCount] = useState(0);
  const lastRequestRef = useRef<NewOpportunitiesInput | null>(null);
  const retryRef = useRef<(() => void) | null>(null);
  const pollRef = useRef(false);
  const [debouncedSearch, setDebouncedSearch] = useState(search);

  // Server-side paging (#610) — the list can hold far more than one page's
  // worth of opportunities, so `total` (the exact server count) drives the
  // pager instead of the length of whatever page happens to be loaded.
  const pager = usePagination(
    total,
    `${listStatus}|${impactFilter}|${typeFilter}|${sourceFilter}|${stageFilter}|${hideOnSite}|${unsteadyOnly}|${suggestedRange}|${customFrom}|${customTo}|${promptFilter}|${topicFilter}|${debouncedSearch}|${sortOrder}`,
  );

  // The list's filters and search, shared by the page load and the CSV export.
  const listFilters = useMemo(() => {
    const filters: Record<string, string> = {};
    if (listStatus !== 'all') filters.status = listStatus;
    if (impactFilter !== 'all') filters.impact = impactFilter;
    if (typeFilter !== 'all') filters.type = typeFilter;
    if (sourceFilter !== 'all') filters.source = sourceFilter;
    if (stageFilter !== 'all') filters.stage = stageFilter;
    if (hideOnSite) filters.hideOnSite = '1';
    if (unsteadyOnly) filters.unsteady = '1';
    const bounds = suggestedBounds(suggestedRange, { from: customFrom, to: customTo });
    if (bounds.from) filters.createdFrom = bounds.from;
    if (bounds.to) filters.createdTo = bounds.to;
    if (promptFilter) filters.promptId = promptFilter;
    if (topicFilter) filters.topicId = topicFilter;
    if (debouncedSearch.trim()) filters.q = debouncedSearch.trim();
    filters.sort = sortOrder;
    return filters;
  }, [
    listStatus,
    impactFilter,
    typeFilter,
    sourceFilter,
    stageFilter,
    hideOnSite,
    unsteadyOnly,
    suggestedRange,
    customFrom,
    customTo,
    promptFilter,
    topicFilter,
    debouncedSearch,
    sortOrder,
  ]);

  // The brand whose list has been read once. The usage card and what is left
  // to suggest wait for it, as each is read again when the list's size
  // changes; the filters' options don't. The reads run side by side
  // (content-reads.ts), where server actions ran one at a time (owner,
  // 10 Dec 2026).
  const [listReadFor, setListReadFor] = useState<string | null>(null);
  const listReady = !!activeBrandId && listReadFor === activeBrandId;
  // Each read of the list and its filters: the Board reads its columns again then.
  const [listRead, setListRead] = useState<{ filters: Record<string, string>; version: number }>({
    filters: {},
    version: 0,
  });
  // Preview → Firm (maturity.ts), read with the list so its notice comes in with the rows.
  const [maturity, setMaturity] = useState<OpportunityMaturity | null>(null);

  const loadData = useCallback(
    async (silent = false, isCancelled?: () => boolean) => {
      if (!urlRead) return;
      if (!activeBrandId) {
        setOpportunities([]);
        setTotal(0);
        setOpenCount(0);
        setMaturity(null);
        setStageCounts(null);
        setLoading(false);
        return;
      }

      if (!silent) setLoading(true);
      setSelectedIds(new Set());
      try {
        const data = await getOpportunities(activeBrandId, {
          ...listFilters,
          // The stage row's counts, with this read only: not the Board's or the export's.
          withStages: '1',
          withUnsteady: '1',
          limit: PAGE_SIZE,
          offset: pager.start,
        });
        if (isCancelled?.()) return;
        setOpportunities(data.opportunities);
        setTotal(data.total);
        setOpenCount(data.open ?? data.total);
        setMaturity(data.maturity ?? null);
        setStageCounts(data.stages ?? null);
        setUnsteadyCount(data.unsteadyCount ?? null);
        setListRead((read) => ({ filters: listFilters, version: read.version + 1 }));
        return data.total;
      } catch (err) {
        console.error('Failed to load opportunities:', err);
        toast.error(serverError(err, t('loadError')));
        return 0;
      } finally {
        if (!isCancelled?.()) {
          setLoading(false);
          setListReadFor(activeBrandId);
        }
      }
    },
    [urlRead, activeBrandId, listFilters, pager.start, t, serverError],
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 300);

    return () => clearTimeout(timer);
  }, [search]);

  // The open opportunity lives in the URL (?opportunity=<id>), like the
  // Action Center's drawers: a refresh or a shared link reopens it, and
  // opening one never navigates away from the filtered list.
  const [openOpportunityId, setOpenOpportunityId] = useState<string | null>(null);
  // Send to Editor from a row: Start for its opportunity.
  const router = useRouter();
  const activeBrand = useBrandStore((s) => s.brands.find((b) => b.id === s.activeBrandId));
  const [contentPreset, setContentPreset] = useState<DialogPreset | null>(null);
  // Write this from a row: the brief and the page in one go.
  const [writeThis, setWriteThis] = useState<ContentOpportunity | null>(null);
  // The drafts being written for the rows on screen, which open instead. A
  // failed read is not "no draft": the rows offer to check again, so Start
  // never writes a second draft for the same opportunity.
  const shownIds = opportunities.map((o) => o.id).join(',');
  const [drafts, setDrafts] = useState<{
    key: string;
    byOpportunity: Record<string, string>;
    failed: boolean;
  }>({ key: '', byOpportunity: {}, failed: false });
  const [draftsAttempt, setDraftsAttempt] = useState(0);
  useEffect(() => {
    if (!activeBrandId || !shownIds) return;
    let cancelled = false;
    getOpportunityDrafts(activeBrandId, shownIds.split(',')).then(
      (byOpportunity) => !cancelled && setDrafts({ key: shownIds, byOpportunity, failed: false }),
      () => !cancelled && setDrafts({ key: shownIds, byOpportunity: {}, failed: true }),
    );
    return () => {
      cancelled = true;
    };
  }, [activeBrandId, shownIds, draftsAttempt]);
  // Null until the rows' drafts are known: their button waits.
  const draftsShown = drafts.key === shownIds ? drafts : null;
  const retryDrafts = () => {
    setDrafts((d) => ({ ...d, key: '' }));
    setDraftsAttempt((n) => n + 1);
  };
  // Send to Plan: which rows are a priority in the Content plan already.
  const { canManage } = useUserRole();
  const [priorities, setPriorities] = useState<{ key: string; ids: string[] }>({
    key: '',
    ids: [],
  });
  useEffect(() => {
    if (!activeBrandId || !shownIds || !canManage) return;
    let cancelled = false;
    getPlanPriorities(activeBrandId, shownIds.split(',')).then(
      (ids) => !cancelled && setPriorities({ key: shownIds, ids }),
      () => !cancelled && setPriorities({ key: shownIds, ids: [] }),
    );
    return () => {
      cancelled = true;
    };
  }, [activeBrandId, shownIds, canManage]);
  const prioritiesShown = priorities.key === shownIds ? priorities.ids : null;
  // A row marked here or from the panel: its menu says Open in Plan then.
  const markPrioritized = (id: string) =>
    setPriorities((p) => (p.ids.includes(id) ? p : { ...p, ids: [...p.ids, id] }));
  const handleSendToPlan = async (id: string) => {
    if (!activeBrandId) return;
    try {
      await setPlanRowPriority(activeBrandId, `opportunity:${id}`, true);
      markPrioritized(id);
      toast.success(t('sentToPlan'), {
        action: { label: t('openPlan'), onClick: () => router.push('/dashboard/content/plan') },
      });
    } catch (err) {
      toast.error(serverError(err, t('sendToPlanError')));
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setPromptFilter(params.get('prompt') ?? '');
    setOpenOpportunityId(params.get('opportunity'));
    setStatusFilter(readUrlChoice('status', STATUS_VALUES, 'all'));
    setView(readUrlChoice('view', OPPORTUNITY_VIEWS, 'list'));
    setImpactFilter(readUrlChoice('impact', IMPACT_VALUES, 'all'));
    setTypeFilter(readUrlChoice('type', TYPE_VALUES, 'all'));
    setSourceFilter(readUrlChoice('source', SOURCE_VALUES, 'all'));
    setStageFilter(readUrlChoice('stage', STAGE_VALUES, 'all'));
    setHideOnSite(readUrlChoice('onSite', ON_SITE_VALUES, 'show') === 'hide');
    setUnsteadyOnly(readUrlChoice('named', UNSTEADY_VALUES, 'all') === 'only');
    setSuggestedRange(readUrlChoice('suggested', SUGGESTED_VALUES, 'all'));
    setCustomFrom(params.get('from') ?? '');
    setCustomTo(params.get('to') ?? '');
    setSortOrder(readUrlChoice('sort', OPPORTUNITY_SORTS, DEFAULT_OPPORTUNITY_SORT));
    setUrlRead(true);
  }, []);

  // Keep the filters and sort in the URL once it has been read, so a refresh
  // or a shared link restores the same view.
  useEffect(() => {
    if (!urlRead) return;
    writeUrlParams(
      {
        status: statusFilter,
        impact: impactFilter,
        type: typeFilter,
        source: sourceFilter,
        stage: stageFilter,
        onSite: hideOnSite ? 'hide' : 'show',
        named: unsteadyOnly ? 'only' : 'all',
        suggested: suggestedRange,
        from: suggestedRange === 'custom' ? customFrom : '',
        to: suggestedRange === 'custom' ? customTo : '',
        sort: sortOrder,
        view,
      },
      URL_DEFAULTS,
    );
  }, [
    urlRead,
    view,
    statusFilter,
    impactFilter,
    typeFilter,
    sourceFilter,
    stageFilter,
    hideOnSite,
    unsteadyOnly,
    suggestedRange,
    customFrom,
    customTo,
    sortOrder,
  ]);

  // Rows suggested since the previous visit get a dot; this visit is
  // recorded for the next one. Storage failures only lose the dots.
  useEffect(() => {
    if (!activeBrandId) return;
    setLastVisit(previousVisit(activeBrandId));
  }, [activeBrandId]);

  const selectOpportunity = useCallback((opportunityId: string | null) => {
    setOpenOpportunityId(opportunityId);
    const url = new URL(window.location.href);
    if (opportunityId) url.searchParams.set('opportunity', opportunityId);
    else url.searchParams.delete('opportunity');
    window.history.replaceState(window.history.state, '', url);
  }, []);

  const selectPrompt = useCallback((promptId: string) => {
    setPromptFilter(promptId);
    const url = new URL(window.location.href);
    if (promptId) url.searchParams.set('prompt', promptId);
    else url.searchParams.delete('prompt');
    window.history.replaceState(window.history.state, '', url);
  }, []);

  const loadPromptOptions = useCallback(
    async (isCancelled?: () => boolean) => {
      if (!activeBrandId) return;
      try {
        const options = await getOpportunityPrompts(activeBrandId);
        if (!isCancelled?.()) setPromptOptions(options);
      } catch {
        // The filter is a convenience; without its options it just stays hidden.
        if (!isCancelled?.()) setPromptOptions([]);
      }
    },
    [activeBrandId],
  );

  useEffect(() => {
    let cancelled = false;
    setPromptOptions(null);
    // Beside the list, not after it: see listReadFor.
    loadPromptOptions(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [loadPromptOptions]);

  useEffect(() => {
    setTopicFilter('');
    setTopicOptions([]);
  }, [activeBrandId]);

  useEffect(() => {
    let cancelled = false;
    if (!activeBrandId) return;
    getOpportunityTopics(activeBrandId)
      .then((options) => !cancelled && setTopicOptions(options))
      // Like the prompt filter, it just stays hidden without its options.
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeBrandId]);

  // A prompt id from another brand, or one whose prompt was deleted, would
  // filter to nothing while the picker shows "All prompts". Drop it.
  useEffect(() => {
    if (!promptFilter || promptOptions === null) return;
    if (!promptOptions.some((o) => o.promptId === promptFilter)) selectPrompt('');
  }, [promptFilter, promptOptions, selectPrompt]);

  useEffect(() => {
    let cancelled = false;

    loadData(false, () => cancelled);

    return () => {
      cancelled = true;
    };
  }, [loadData]);

  // Reloaded when the list's size changes, since that is when something may
  // have used the quota. A failure only hides the card.
  useEffect(() => {
    let cancelled = false;
    // After the list: see listReadFor.
    if (!activeBrandId || !listReady) return;
    getContentUsage(activeBrandId).then(
      (usage) => !cancelled && setContentUsage(usage),
      () => !cancelled && setContentUsage(null),
    );
    return () => {
      cancelled = true;
    };
  }, [activeBrandId, total, usageVersion, listReady]);

  // Read with the usage, when the list's size may have moved. A failure only
  // hides the note.
  useEffect(() => {
    let cancelled = false;
    if (!activeBrandId || !listReady) return;
    getOpportunityAvailability(activeBrandId).then(
      (result) => !cancelled && setNeeds(result),
      () => !cancelled && setNeeds(null),
    );
    return () => {
      cancelled = true;
    };
  }, [activeBrandId, total, usageVersion, listReady]);

  const pollJob = useCallback(
    (jobId: string, startedAt: number) => {
      pollRef.current = true;
      setGenerating(true);

      const poll = async () => {
        while (pollRef.current) {
          await new Promise((r) => setTimeout(r, 3000));
          if (!pollRef.current) break;
          try {
            const status = await getGenerationJobStatus(jobId);

            if (status.status === 'completed') {
              pollRef.current = false;
              clearGenerationJob();
              setGenerating(false);
              setPendingCount(0);
              // How many were created and, when fewer than asked for, why.
              const message = newResultMessage(status.result ?? { generated: 0 });
              const existingId = message.existingId;
              const title = t(message.title.key, message.title.values);
              const description = message.reasons.map((r) => t(r.key, r.values)).join(' ');
              if (message.tone === 'error') toast.error(title);
              // A request for one prompt that an open opportunity answers.
              else if (existingId)
                toast(title, {
                  action: {
                    label: t('openExisting'),
                    onClick: () => selectOpportunity(existingId),
                  },
                });
              else
                (message.tone === 'success' ? toast.success : toast)(
                  title,
                  description ? { description } : undefined,
                );
              loadData();
              loadPromptOptions();
              setUsageVersion((v) => v + 1);
              break;
            }

            if (status.status === 'failed' || Date.now() - startedAt > GENERATION_TIMEOUT_MS) {
              pollRef.current = false;
              clearGenerationJob();
              setGenerating(false);
              setPendingCount(0);
              // Slots it didn't use are handed back on the server; say so.
              toast.error(
                status.status === 'failed'
                  ? status.failedReason || t('generationFailed')
                  : t('generationTimedOut'),
                {
                  description: t('newRefunded'),
                  action: lastRequestRef.current
                    ? { label: t('retry'), onClick: () => retryRef.current?.() }
                    : undefined,
                },
              );
              setUsageVersion((v) => v + 1);
              break;
            }
          } catch {
            // keep polling
          }
        }
      };

      poll();
    },
    [loadData, loadPromptOptions, selectOpportunity, t],
  );
  // Restore generation state from localStorage on mount
  useEffect(() => {
    if (!activeBrandId) return;
    const saved = loadGenerationJob();
    if (!saved || saved.brandId !== activeBrandId) return;

    setPendingCount(saved.count ?? 0);
    pollJob(saved.jobId, saved.startedAt);
    return () => {
      pollRef.current = false;
    };
  }, [activeBrandId, pollJob]);

  // Every opportunity matching the filters and search, not just this page (#915).
  const exportTable = async () => {
    if (!activeBrandId) throw new Error();
    const rows: ContentOpportunity[] = [];
    for (let offset = 0; offset < EXPORT_MAX_ROWS; offset += EXPORT_PAGE_SIZE) {
      const page = await getOpportunities(activeBrandId, {
        ...listFilters,
        limit: EXPORT_PAGE_SIZE,
        offset,
      });
      rows.push(...page.opportunities);
      if (page.opportunities.length < EXPORT_PAGE_SIZE) break;
    }

    return {
      headers: OPPORTUNITY_EXPORT_HEADERS,
      rows: rows.map((o) => ({
        title: o.title,
        type: o.type,
        impact: o.impact,
        score: Math.round(o.opportunityScore),
        status: o.status,
        related_prompt: o.sourceData.promptText ?? (o.sourceData.prompts ?? []).join(' | '),
        // ISO 8601, whatever the UI language (CONTENT-002).
        suggested_at: new Date(o.createdAt).toISOString(),
      })),
    };
  };
  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const { rows, headers } = await exportTable();
      const csv = toCsv(rows, headers);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const date = new Date().toISOString().slice(0, 10);
      link.href = url;
      link.download = await exportFileName(
        `${activeBrandSlug ?? 'brand'}_content-opportunities_${date}.csv`,
      );
      link.click();
      URL.revokeObjectURL(url);
      noteExport(activeBrandId, 'opportunities', 'csv', rows.length);
    } catch (err) {
      console.error('Failed to export opportunities:', err);
      toast.error(serverError(err, t('exportError')));
    } finally {
      setExporting(false);
    }
  };

  // "+ New" (CONTENT-003). One idempotency key per submit, so a double click
  // or a retried request starts one job; returns whether it started.
  const handleNew = async (input: NewOpportunitiesInput): Promise<boolean> => {
    if (!activeBrandId) return false;
    lastRequestRef.current = input;
    const result = await generateOpportunitiesOnDemand({
      brandId: activeBrandId,
      ...input,
      idempotencyKey: crypto.randomUUID(),
    }).catch((err: unknown) => ({
      ok: false as const,
      error: caughtError(err, t('generateError')),
      failure: 'failed' as const,
      quotaExhausted: false,
      periodEnd: null,
    }));
    if (!result.ok) {
      // The reason in plain words, never the server's bare string (BUG-001).
      if (result.quotaExhausted) toast.error(t('newLimitReached'));
      else failureToast(result.failure);
      setUsageVersion((v) => v + 1);
      return false;
    }
    const startedAt = Date.now();
    saveGenerationJob({
      brandId: activeBrandId,
      jobId: result.jobId,
      startedAt,
      count: result.count,
    });
    setPendingCount(result.count);
    pollJob(result.jobId, startedAt);
    return true;
  };
  // The failure toast's Retry sends the last request again, with a new key.
  useEffect(() => {
    retryRef.current = () => {
      if (lastRequestRef.current) void handleNew(lastRequestRef.current);
    };
  });

  const requestMax = contentUsage ? onDemandMax(contentUsage) : FALLBACK_REQUEST_MAX;
  // Without an active plan the quota reads 0 of 0: New stays clickable, and
  // opens the plan dialog.
  const limitReached =
    hasContentQuota(contentUsage) && !isNoPlan(contentUsage, isLocked) && requestMax === 0;
  const resetsOn = contentUsage?.periodEnd
    ? new Date(contentUsage.periodEnd).toLocaleDateString(locale, {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      })
    : '';
  const flowState = opportunityFlowState({ limitReached, needs });
  // Generating opportunities costs AI: admins and managers start it, and
  // anyone else reads who can.
  const newButton = canManage ? (
    <DisabledReason reason={limitReached ? t('newLimitTooltip', { date: resetsOn }) : null}>
      <Button
        onClick={guard(() => setNewOpen(true), { action: tActions('generateOpportunities') })}
        disabled={generating || loading || limitReached}
        data-guide="new-opportunities"
        className="gap-2"
      >
        {generating ? <LoadingDots /> : <Plus className="h-4 w-4" />}
        {generating ? t('generating') : t('new')}
      </Button>
    </DisabledReason>
  ) : (
    <span className="text-xs text-muted-foreground">{tManagers('generateOpportunities')}</span>
  );

  const destination = useWorkflowDestination(activeBrandId, canManage, workflowReads);
  // No webhook takes opportunities: Connect a workflow opens its settings.
  const workflowMissing = missingIn(destination);
  const workflowHost = hostOf(destination);
  const sendCount = sendConfirm ? ('bulk' in sendConfirm ? selectedIds.size : 1) : null;

  const confirmSend = () => {
    const asked = sendConfirm;
    setSendConfirm(null);
    if (!asked) return;
    if ('bulk' in asked) void handleBulkSend();
    else if ('send' in asked) asked.send();
    else void handleSendWebhook(asked.id);
  };

  const handleSendWebhook = async (id: string) => {
    setSendingId(id);
    try {
      const result = await sendToWebhook(id);
      if (result.success === false) {
        toast.error(sendError(result));
      } else {
        toast.success(t('sentToWorkflow'));
        await loadData(true);
      }
    } catch (err) {
      console.error('Webhook send failed:', err);
      toast.error(serverError(err, t('sendError')));
    } finally {
      setSendingId(null);
    }
  };

  const handleDismiss = async (id: string) => {
    try {
      await updateOpportunityStatus(id, 'dismissed');
      await loadData(true);
      toast.success(t('dismissedToast'), {
        action: {
          label: t('undo'),
          onClick: async () => {
            try {
              await updateOpportunityStatus(id, 'new');
              await loadData(true);
            } catch (err) {
              toast.error(serverError(err, t('undoFailed')));
            }
          },
        },
      });
    } catch (err) {
      console.error('Dismiss failed:', err);
      toast.error(serverError(err, t('dismissError')));
    }
  };

  const handleBulkSend = async () => {
    setBulkSending(true);
    try {
      const result = await bulkSendToWebhook(Array.from(selectedIds));
      if (!result.success) {
        toast.error(sendError(result));
        return;
      }
      const notes = bulkSendNotes(result);
      if (notes.sent !== null) toast.success(t('bulkSentToast', { sent: notes.sent }));
      if (notes.failure === 'redirect') toast.error(t('bulkSendRedirect'));
      else if (notes.failure) toast.error(t('bulkSendPartialError', { failed: result.failed }));
      setSelectedIds(new Set());
      await loadData(true);
    } catch (err) {
      console.error('Bulk webhook send failed:', err);
      toast.error(serverError(err, t('bulkSendError')));
    } finally {
      setBulkSending(false);
    }
  };

  const handleBulkDone = async () => {
    setBulkSending(true);

    try {
      const ids = Array.from(selectedIds);
      const result = await bulkUpdateStatus(ids, 'done');
      toast.success(t('bulkDoneToast', { updated: result.updated }));
      setSelectedIds(new Set());
      await loadData(true);
    } catch (err) {
      toast.error(caughtError(err, t('bulkUpdateError')));
    } finally {
      setBulkSending(false);
    }
  };

  const handleBulkDismiss = async () => {
    setBulkSending(true);
    try {
      const ids = Array.from(selectedIds);
      const result = await bulkUpdateStatus(ids, 'dismissed');
      toast.success(t('bulkDismissToast', { updated: result.updated }));
      setSelectedIds(new Set());
      await loadData(true);
    } catch (err) {
      toast.error(caughtError(err, t('bulkDismissError')));
    } finally {
      setBulkSending(false);
    }
  };

  const handleBulkDelete = async () => {
    setBulkSending(true);
    try {
      const ids = Array.from(selectedIds);
      const result = await bulkDeleteOpportunities(ids);
      toast.success(t('bulk.deletedToast', { count: result.deleted }));
      setSelectedIds(new Set());
      // No page reset needed: `usePagination` clamps to the last page that
      // still exists, and the narrowed `start` refetches on its own. Resetting
      // here as well would fire a second, competing load.
      await loadData(true);
    } catch (err) {
      toast.error(caughtError(err, t('bulkDeleteError')));
    } finally {
      setBulkSending(false);
    }
  };

  // The Board's Mark as reviewed, as the panel's: for anyone, on a plan. The
  // card has moved already; whether it was saved is returned for the Board,
  // and the counts and cards are read again without holding it up.
  const handleBoardReviewed = guard(
    async (id: string): Promise<boolean> => {
      try {
        await updateOpportunityStatus(id, 'reviewed');
      } catch (err) {
        toast.error(serverError(err, t('reviewedError')));
        return false;
      }
      void loadData(true);
      return true;
    },
    { action: tActions('markOpportunityReviewed') },
  );

  // The rows' titles and reasons in the person's interface language (LOC-010).
  const aiText = useAiText(
    'opportunity',
    opportunities.map((o) => o.id),
  );
  const shownText = (opp: ContentOpportunity): ContentOpportunity => ({
    ...opp,
    title: aiText(opp.id, 'title', opp.title),
    description: opp.description ? aiText(opp.id, 'description', opp.description) : opp.description,
  });

  const filtered = opportunities.filter(
    (o) =>
      o.title.toLowerCase().includes(search.toLowerCase()) ||
      (o.description || '').toLowerCase().includes(search.toLowerCase()),
  );

  // `{ value, label }` items let the Combobox filter and display on its own.
  // One prompt has nothing to narrow, so the picker only appears for two or
  // more — or while a filter is set, so it can still be cleared.
  const promptItems = useMemo<PromptFilterItem[]>(
    () => [
      { value: ALL_PROMPTS, label: tCommon('allPrompts'), count: null },
      ...(promptOptions ?? []).map((o) => ({ value: o.promptId, label: o.text, count: o.count })),
    ],
    [promptOptions, tCommon],
  );
  const showPromptFilter = (promptOptions?.length ?? 0) >= 2 || promptFilter !== '';
  const promptFilterTitle = promptItems.find((item) => item.value === promptFilter)?.label;

  /** How many of the selected rows would lose a generated brief (#731). */
  const selectedWithBrief = opportunities.filter(
    (o) => selectedIds.has(o.id) && Boolean(o.brief),
  ).length;

  // "The brand has nothing" and "this filter matched nothing" are different
  // states with different remedies, and the page used to answer both with the
  // Generate card — which hid the very controls needed to undo the filter
  // (#660). The unfiltered view is the only one whose emptiness means the
  // brand truly has no opportunities.
  const hasActiveFilters =
    listStatus !== 'all' ||
    impactFilter !== 'all' ||
    typeFilter !== 'all' ||
    sourceFilter !== 'all' ||
    stageFilter !== 'all' ||
    hideOnSite ||
    unsteadyOnly ||
    suggestedRange !== 'all' ||
    promptFilter !== '' ||
    topicFilter !== '' ||
    search.trim() !== '';

  const clearFilters = () => {
    setStatusFilter('all');
    setImpactFilter('all');
    setTypeFilter('all');
    setSourceFilter('all');
    setStageFilter('all');
    setHideOnSite(false);
    setUnsteadyOnly(false);
    setSuggestedRange('all');
    setCustomFrom('');
    setCustomTo('');
    selectPrompt('');
    setTopicFilter('');
    setSearch('');
  };

  /** A stage filter's name: All stages, a stage, or No stage. */
  const stageName = (value: OpportunityStage | 'all') =>
    value === 'all'
      ? t('stage.all')
      : value === 'none'
        ? t('stage.none')
        : tFunnel(`stage.${value}.name`);

  // Chat's side panel sees the page (W1-08): its filters, and the
  // high-impact opportunity on top of the list.
  const pageFilters: ChatPageFilter[] = [];
  if (typeFilter !== 'all') {
    pageFilters.push({ key: 'type', label: t(`type.${typeFilter}`), value: typeFilter });
  }
  if (impactFilter !== 'all') {
    pageFilters.push({ key: 'impact', label: t(`impact.${impactFilter}`), value: impactFilter });
  }
  if (listStatus !== 'all') {
    pageFilters.push({ key: 'status', label: t(`status.${listStatus}`), value: listStatus });
  }
  if (unsteadyOnly) {
    pageFilters.push({ key: 'named', label: tPerformance('unsteady'), value: 'only' });
  }
  if (stageFilter !== 'all') {
    pageFilters.push({ key: 'stage', label: stageName(stageFilter), value: stageFilter });
  }
  const topOpportunity = opportunities.find((o) => o.impact === 'high');
  useChatPageContext(
    activeBrandId
      ? {
          filters: pageFilters,
          suggestions: [
            ...(topOpportunity ? [tChat('opportunityStart', { title: topOpportunity.title })] : []),
            tChat('opportunitiesFirst'),
            tChat('actions'),
          ],
          // And what else it shows (the owner's plan, item 8): the sort, the search, and once
          // read, the page of opportunities on screen with how many match.
          view: {
            sort: { key: sortOrder, dir: sortOrder === 'oldest' ? 'asc' : 'desc' },
            ...(search.trim() ? { search: search.trim() } : {}),
            ...(loading
              ? {}
              : {
                  rows: viewRows(opportunities, (o) => ({ ref: o.id, label: o.title })),
                  total,
                }),
          },
        }
      : null,
  );

  // The brand's first tracking run while it goes on, read only for the empty
  // list: opportunities come from tracking data, so it says they are on their way.
  const firstRun = useFirstRun({
    enabled: !loading && opportunities.length === 0 && !hasActiveFilters,
  });

  // Content's header: its title, this page's line, and the tabs row.
  const header = (actions?: ReactNode) => (
    <ContentHeader
      page={tNav('contentOpportunities')}
      subtitle={t('description')}
      actions={actions}
    />
  );

  if (!activeBrandId) {
    return (
      <div className="space-y-6">
        {header()}
        <div className="flex items-center justify-center min-h-[400px]">
          <p className="text-muted-foreground">{t('selectBrand')}</p>
        </div>
      </div>
    );
  }

  // On the card's picture: when they were suggested, and what the list is narrowed to.
  const imageRange = [
    suggestedRange === 'custom'
      ? [customFrom, customTo].filter(Boolean).join(' – ')
      : suggestedRange !== 'all' && t(`suggestedRange.${suggestedRange}`),
    topicOptions.find((o) => o.topicId === topicFilter)?.name,
    typeFilter !== 'all' && t(`type.${typeFilter as 'owned' | 'earned'}`),
    impactFilter !== 'all' && t(`impact.${impactFilter as 'high' | 'medium' | 'low'}`),
    statusFilter !== 'all' && t(`status.${statusFilter as ContentOpportunityStatus}`),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <CardImageScope range="">
      <div className="space-y-6">
        {header(
          <>
            {/* Icons only, named on hover and to screen readers; New, the one word button, last. */}
            {activeBrandId && (
              <GoogleSheetsExport
                key={activeBrandId}
                brandId={activeBrandId}
                view="opportunities"
                table={exportTable}
                disabled={exporting || loading || total === 0}
              />
            )}
            <HeaderIconAction label={tCommon('exportCsv')}>
              <Button
                onClick={handleExportCsv}
                disabled={exporting || loading || total === 0}
                variant="ghost"
                size="icon"
                aria-label={tCommon('exportCsv')}
                className="text-muted-foreground"
              >
                {exporting ? <LoadingDots /> : <Download className="h-4 w-4" />}
              </Button>
            </HeaderIconAction>
            <HeaderIconAction label={t('webhook.title')}>
              <Button
                onClick={() => setWebhookOpen(true)}
                variant="ghost"
                size="icon"
                aria-label={t('webhook.title')}
                className="text-muted-foreground"
              >
                <Settings2 className="h-4 w-4" />
              </Button>
            </HeaderIconAction>
            <span className="ms-1 inline-flex">{newButton}</span>
          </>,
        )}

        {loading && opportunities.length === 0 ? (
          <div className="flex items-center justify-center min-h-[300px]">
            <LoadingDots
              size="md"
              label={t('loadingOpportunities')}
              className="text-muted-foreground"
            />
          </div>
        ) : opportunities.length === 0 && !hasActiveFilters ? (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-16 gap-4">
              <Lightbulb className="h-12 w-12 text-muted-foreground/40" />
              {firstRun ? (
                <FirstRunEmptyState run={firstRun} className="max-w-xl" />
              ) : (
                <div className="text-center space-y-1">
                  <p className="text-sm font-medium">{t('noOpportunities')}</p>
                  <p className="text-xs text-muted-foreground">{t('noOpportunitiesHint')}</p>
                </div>
              )}
              {newButton}
              <p className="text-xs text-muted-foreground">{t('autoGeneratedHint')}</p>
            </CardContent>
          </Card>
        ) : (
          <>
            {/* No number cards: the page opens on the opportunities (owner,
              9 Dec 2026). The plan's monthly allowance stays, where it has one. */}
            <ContentUsageCard usage={contentUsage} onBought={() => setUsageVersion((v) => v + 1)} />
            {/* The brand's first week: a preview ranked on demand, then what firming up moved. */}
            <MaturityNotice maturity={maturity} siteType={activeBrand?.siteType} />

            <Card data-tour="content">
              <CardHeader className="pb-3">
                {/* The search sits on the title's line, right-aligned and larger,
                  so the filters below keep a line of their own. */}
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex shrink-0 items-center gap-2">
                      <CardTitle className="text-sm font-medium">{t('opportunities')}</CardTitle>
                      <Badge
                        variant="outline"
                        className="text-xs border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                      >
                        {t('available', { count: openCount })}
                      </Badge>
                      {/* Why no new ones arrive, behind an (i) that is always there:
                        its reads come in after the list's, and move nothing. */}
                      <OpportunityFlowTip
                        state={flowState}
                        resetsOn={resetsOn}
                        canManage={canManage}
                      />
                      <BoardViewToggle
                        view={view}
                        onChange={setView}
                        label={t('board.viewLabel')}
                        labels={{ list: t('board.view.list'), board: t('board.view.board') }}
                        actionPrefix="content.view"
                      />
                      {/* How the Board's cards move, behind an (i) on the Board
                        only: over the columns it took a line (owner, 10 Dec 2026). */}
                      {board && <InfoTip label={t('board.noteLabel')} text={t('board.note')} />}
                    </div>
                    <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
                      <div className="relative w-full max-w-80">
                        <Search className="absolute start-3 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input
                          type="search"
                          placeholder={t('filters.search')}
                          value={search}
                          onChange={(e) => setSearch(e.target.value)}
                          aria-label={t('filters.search')}
                          className="h-9 ps-9 text-sm"
                        />
                      </div>
                      {!board && filtered.length > 0 && (
                        <CardImage card="content-opportunities" range={imageRange} />
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap" data-guide="idea-filters">
                    {(topicOptions.length >= 2 || topicFilter !== '') && (
                      <Select
                        items={[
                          { value: 'all', label: t('filters.allTopics') },
                          ...topicOptions.map((o) => ({ value: o.topicId, label: o.name })),
                        ]}
                        value={topicFilter || 'all'}
                        onValueChange={(v) => setTopicFilter(!v || v === 'all' ? '' : v)}
                      >
                        <SelectTrigger className="h-8 w-44 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        {/* Wider than the trigger, so topic names fit; the item
                          text may shrink so a longer name truncates instead of
                          running past the edge, and the count stays aligned. */}
                        <SelectContent
                          align="start"
                          alignItemWithTrigger={false}
                          className="w-auto min-w-(--anchor-width) max-w-80"
                        >
                          <SelectItem value="all">{t('filters.allTopics')}</SelectItem>
                          {topicOptions.map((o) => (
                            <SelectItem
                              key={o.topicId}
                              value={o.topicId}
                              className="[&>div]:min-w-0 [&>div]:shrink"
                            >
                              <span className="min-w-0 flex-1 truncate" title={o.name}>
                                {o.name}
                              </span>
                              <span className="ms-2 shrink-0 tabular-nums text-muted-foreground">
                                {o.count}
                              </span>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                    {showPromptFilter && (
                      <Combobox
                        items={promptItems}
                        value={
                          promptItems.find(
                            (item) => item.value === (promptFilter || ALL_PROMPTS),
                          ) ?? null
                        }
                        onValueChange={(item: PromptFilterItem | null) =>
                          selectPrompt(!item || item.value === ALL_PROMPTS ? '' : item.value)
                        }
                      >
                        <ComboboxTrigger className="h-8 w-56 text-xs" title={promptFilterTitle}>
                          <ComboboxValue placeholder={tCommon('allPrompts')} />
                        </ComboboxTrigger>
                        <ComboboxContent>
                          <ComboboxInput placeholder={tCommon('searchPrompts')} />
                          <ComboboxList>
                            <ComboboxEmpty>{tCommon('noPromptsMatch')}</ComboboxEmpty>
                            <ComboboxCollection>
                              {(item: PromptFilterItem) => (
                                <ComboboxItem key={item.value} value={item} title={item.label}>
                                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                                  {item.count !== null && (
                                    <span className="ms-2 shrink-0 tabular-nums text-muted-foreground">
                                      {item.count}
                                    </span>
                                  )}
                                </ComboboxItem>
                              )}
                            </ComboboxCollection>
                          </ComboboxList>
                        </ComboboxContent>
                      </Combobox>
                    )}
                    <Select value={typeFilter} onValueChange={(v) => v && setTypeFilter(v)}>
                      <SelectTrigger className="h-8 w-[110px] text-xs">
                        <SelectValue>
                          {(value) =>
                            value === 'all' ? t('filters.allTypes') : t(`type.${value}`)
                          }
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent
                        align="start"
                        alignItemWithTrigger={false}
                        className="w-auto min-w-(--anchor-width)"
                      >
                        <SelectItem value="all">{t('filters.allTypes')}</SelectItem>
                        {(['owned', 'earned'] as const).map((type) => (
                          <SelectItem key={type} value={type}>
                            <span className="flex flex-col">
                              <span>{t(`type.${type}`)}</span>
                              <span className="text-[11px] text-muted-foreground">
                                {t(`typeHint.${type}`)}
                              </span>
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select value={impactFilter} onValueChange={(v) => v && setImpactFilter(v)}>
                      <SelectTrigger className="h-8 w-[120px] text-xs">
                        <SelectValue>
                          {(value) =>
                            value === 'all' ? t('filters.allImpacts') : t(`impact.${value}`)
                          }
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">{t('filters.allImpacts')}</SelectItem>
                        <SelectItem value="high">{t('impact.high')}</SelectItem>
                        <SelectItem value="medium">{t('impact.medium')}</SelectItem>
                        <SelectItem value="low">{t('impact.low')}</SelectItem>
                      </SelectContent>
                    </Select>
                    <Select value={sourceFilter} onValueChange={(v) => v && setSourceFilter(v)}>
                      <SelectTrigger
                        className="h-8 w-[130px] text-xs"
                        aria-label={t('source.label')}
                      >
                        <SelectValue>
                          {(value) =>
                            value === 'all'
                              ? t('filters.allSources')
                              : t(`source.${value as 'system' | 'manual' | 'prompt' | 'action'}`)
                          }
                        </SelectValue>
                      </SelectTrigger>
                      {/* Wider than the 130px trigger so the hints fit; if one is
                        still too long it wraps instead of being cut off. */}
                      <SelectContent
                        align="start"
                        alignItemWithTrigger={false}
                        className="w-auto min-w-(--anchor-width) max-w-72"
                      >
                        <SelectItem value="all">{t('filters.allSources')}</SelectItem>
                        {(['system', 'manual', 'prompt', 'action'] as const).map((value) => (
                          <SelectItem
                            key={value}
                            value={value}
                            className="[&>div]:min-w-0 [&>div]:shrink"
                          >
                            <span className="flex flex-col">
                              <span>{t(`source.${value}`)}</span>
                              <span className="whitespace-normal text-[11px] text-muted-foreground">
                                {t(`sourceHint.${value}`)}
                              </span>
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {/* The funnel stage of each one's question (owner, 12 Dec 2026). */}
                    <Select
                      value={stageFilter}
                      onValueChange={(v) => v && setStageFilter(v as OpportunityStage | 'all')}
                    >
                      <SelectTrigger
                        className="h-8 w-[130px] text-xs"
                        aria-label={t('stage.label')}
                      >
                        <SelectValue>
                          {(value) => stageName(value as OpportunityStage | 'all')}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent
                        align="start"
                        alignItemWithTrigger={false}
                        className="w-auto min-w-(--anchor-width) max-w-72"
                      >
                        <SelectItem value="all">{t('stage.all')}</SelectItem>
                        {OPPORTUNITY_STAGES.map((stage) => (
                          <SelectItem
                            key={stage}
                            value={stage}
                            className="[&>div]:min-w-0 [&>div]:shrink"
                          >
                            <span className="flex flex-col">
                              <span>{stageName(stage)}</span>
                              <span className="whitespace-normal text-[11px] text-muted-foreground">
                                {stage === 'none'
                                  ? t('stage.noneHint')
                                  : tFunnel(`stage.${stage}.hint`)}
                              </span>
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {/* When it was suggested and the order, in one box: the order
                      reads by the Suggested dates, newest first unless picked. */}
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        data-action="content.suggestedDates"
                        aria-label={`${t('suggestedRange.label')}: ${t(`suggestedRange.${suggestedRange}`)}, ${t('sort.label')}: ${t(`sort.${sortOrder as OpportunitySort}`)}`}
                        className="flex h-8 w-fit items-center justify-between gap-1.5 rounded-lg border border-input bg-transparent py-2 pe-2 ps-2.5 text-xs whitespace-nowrap transition-colors outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 dark:hover:bg-input/50"
                      >
                        {t(`suggestedRange.${suggestedRange}`)} ·{' '}
                        {t(`sort.${sortOrder as OpportunitySort}`)}
                        <ChevronDown className="pointer-events-none size-4 text-muted-foreground" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent className="w-44">
                        <DropdownMenuGroup>
                          <DropdownMenuLabel>{t('suggestedRange.label')}</DropdownMenuLabel>
                          <DropdownMenuRadioGroup
                            value={suggestedRange}
                            onValueChange={(v) => setSuggestedRange(v as SuggestedRange)}
                          >
                            {SUGGESTED_VALUES.map((value) => (
                              <DropdownMenuRadioItem
                                key={value}
                                value={value}
                                closeOnClick
                                className="text-xs"
                              >
                                {t(`suggestedRange.${value}`)}
                              </DropdownMenuRadioItem>
                            ))}
                          </DropdownMenuRadioGroup>
                        </DropdownMenuGroup>
                        <DropdownMenuSeparator />
                        <DropdownMenuGroup>
                          <DropdownMenuLabel>{t('sort.label')}</DropdownMenuLabel>
                          <DropdownMenuRadioGroup
                            value={sortOrder}
                            onValueChange={(v) => setSortOrder(v as string)}
                          >
                            {OPPORTUNITY_SORTS.map((value) => (
                              <DropdownMenuRadioItem
                                key={value}
                                value={value}
                                closeOnClick
                                className="text-xs"
                              >
                                {t(`sort.${value}`)}
                              </DropdownMenuRadioItem>
                            ))}
                          </DropdownMenuRadioGroup>
                        </DropdownMenuGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    {suggestedRange === 'custom' && (
                      <span
                        data-card-image="skip"
                        className="flex items-center gap-1.5 text-xs text-muted-foreground"
                      >
                        <DatePicker
                          aria-label={t('suggestedRange.from')}
                          value={customFrom || null}
                          max={customTo || undefined}
                          onChange={(day) => setCustomFrom(day ?? '')}
                          className="w-[140px]"
                        />
                        –
                        <DatePicker
                          aria-label={t('suggestedRange.to')}
                          value={customTo || null}
                          min={customFrom || undefined}
                          onChange={(day) => setCustomTo(day ?? '')}
                          className="w-[140px]"
                        />
                      </span>
                    )}
                    {!board && (
                      <Select value={statusFilter} onValueChange={(v) => v && setStatusFilter(v)}>
                        <SelectTrigger className="h-8 w-[130px] text-xs">
                          <SelectValue>
                            {(value) =>
                              value === 'all' ? t('filters.allStatuses') : t(`status.${value}`)
                            }
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">{t('filters.allStatuses')}</SelectItem>
                          <SelectItem value="new">{t('status.new')}</SelectItem>
                          <SelectItem value="reviewed">{t('status.reviewed')}</SelectItem>
                          <SelectItem value="sent">{t('status.sent')}</SelectItem>
                          <SelectItem value="in_progress">{t('status.in_progress')}</SelectItem>
                          <SelectItem value="done">{t('status.done')}</SelectItem>
                          <SelectItem value="dismissed">{t('status.dismissed')}</SelectItem>
                          <SelectItem value="archived">{t('status.archived')}</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                    <label
                      data-card-image="skip"
                      className="flex h-8 items-center gap-1.5 text-xs text-muted-foreground"
                      title={t('filters.hideOnSiteHint')}
                    >
                      <Checkbox
                        checked={hideOnSite}
                        onCheckedChange={(checked) => setHideOnSite(checked === true)}
                      />
                      {t('filters.hideOnSite')}
                    </label>
                  </div>
                  {/* Each stage's count under the other filters, on the list and the Board. */}
                  {(stageCounts || !!unsteadyCount || unsteadyOnly) && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      {stageCounts && (
                        <OpportunityStageRow
                          counts={stageCounts}
                          picked={stageFilter}
                          onPick={setStageFilter}
                        />
                      )}
                      <UnsteadyFilterChip
                        count={unsteadyCount ?? 0}
                        picked={unsteadyOnly}
                        onPick={setUnsteadyOnly}
                      />
                    </div>
                  )}
                </div>
              </CardHeader>
              {selectedIds.size > 0 && !board && (
                <div
                  data-card-image="skip"
                  className="flex items-center gap-2 border-b bg-muted/50 px-4 py-2"
                >
                  <span className="text-xs text-muted-foreground">
                    {t('bulk.selected', { count: selectedIds.size })}
                  </span>
                  <div className="flex items-center gap-1 ms-auto">
                    {/* Sending to the webhook, bulk changes, dismissing and deleting are
                      for admins and managers, as the server and the database allow them. */}
                    {canManage && (
                      <>
                        {workflowMissing ? (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs gap-1.5"
                            onClick={() => setWebhookOpen(true)}
                          >
                            <PlugZap className="h-3 w-3" />
                            {t('connectWorkflow')}
                          </Button>
                        ) : (
                          destination !== null && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 text-xs gap-1.5"
                              onClick={guard(() => setSendConfirm({ bulk: true }), {
                                action: tActions('sendToWorkflow'),
                              })}
                              disabled={bulkSending}
                            >
                              {bulkSending ? <LoadingDots /> : <Send className="h-3 w-3" />}
                              {t('bulk.sendToWorkflow', { count: selectedIds.size })}
                            </Button>
                          )
                        )}

                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs gap-1.5"
                          onClick={guard(handleBulkDone, {
                            action: tActions('markOpportunitiesDone'),
                          })}
                          disabled={bulkSending}
                        >
                          <Check className="h-3 w-3" />
                          {t('status.done')}
                        </Button>

                        <Dialog
                          onOpenChange={confirmUnlessLocked(tActions('dismissOpportunities'))}
                        >
                          <DialogTrigger
                            render={
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-7 text-xs gap-1.5 text-muted-foreground"
                                disabled={bulkSending}
                              />
                            }
                          >
                            <X className="h-3 w-3" />
                            {t('bulk.dismissSelected', { count: selectedIds.size })}
                          </DialogTrigger>
                          <DialogContent className="sm:max-w-sm">
                            <DialogHeader>
                              <DialogTitle>{t('bulk.dismissAllTitle')}</DialogTitle>
                              <DialogDescription>
                                {t('bulk.dismissAllConfirm', { count: selectedIds.size })}
                              </DialogDescription>
                            </DialogHeader>
                            <DialogFooter>
                              <DialogClose render={<Button variant="outline" />}>
                                {t('cancel')}
                              </DialogClose>
                              <DialogClose
                                render={
                                  <Button variant="destructive" onClick={handleBulkDismiss} />
                                }
                              >
                                {t('bulk.dismissSelected', { count: selectedIds.size })}
                              </DialogClose>
                            </DialogFooter>
                          </DialogContent>
                        </Dialog>

                        {/* Last in the row, and the only destructive-styled trigger:
                          this one does not move a row, it removes it. */}
                        <Dialog onOpenChange={confirmUnlessLocked(tActions('deleteOpportunities'))}>
                          <DialogTrigger
                            render={
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-7 text-xs gap-1.5 text-destructive hover:text-destructive"
                                disabled={bulkSending}
                              />
                            }
                          >
                            <Trash2 className="h-3 w-3" />
                            {t('bulk.deleteAll')}
                          </DialogTrigger>
                          <DialogContent className="sm:max-w-sm">
                            <DialogHeader>
                              <DialogTitle>{t('bulk.deleteAllTitle')}</DialogTitle>
                              <DialogDescription>
                                {t('bulk.deleteAllConfirm', { count: selectedIds.size })}
                                {selectedWithBrief > 0 && (
                                  <span className="mt-2 block font-medium text-foreground">
                                    {t('bulk.deleteAllBriefWarning', { count: selectedWithBrief })}
                                  </span>
                                )}
                              </DialogDescription>
                            </DialogHeader>
                            <DialogFooter>
                              <DialogClose render={<Button variant="outline" />}>
                                {t('cancel')}
                              </DialogClose>
                              <DialogClose
                                render={<Button variant="destructive" onClick={handleBulkDelete} />}
                              >
                                {t('bulk.deleteAll')}
                              </DialogClose>
                            </DialogFooter>
                          </DialogContent>
                        </Dialog>
                      </>
                    )}
                  </div>
                </div>
              )}
              <CardContent className="p-0">
                {board ? (
                  opportunities.length > 0 &&
                  activeBrandId && (
                    <div className="px-4 pb-4 pt-1 sm:px-6">
                      <OpportunityBoard
                        key={activeBrandId}
                        brandId={activeBrandId}
                        filters={listRead.filters}
                        version={listRead.version}
                        onOpen={selectOpportunity}
                        onReviewed={handleBoardReviewed}
                      />
                    </div>
                  )
                ) : (
                  <>
                    {/* Below this width the table scrolls sideways rather than
                      squeezing the action titles out of sight; 1024px still fits
                      it with the sidebar open. The rows scroll inside the card
                      under a header that stays, so the search and filters above
                      stay in view down the list, as on Content Plan (owner,
                      12 Dec 2026). */}
                    <Table stickyHeader scrollHint className="min-w-[720px] table-fixed">
                      <TableHeader>
                        <TableRow>
                          {/* Every bulk action is for admins and managers, so the others
                            get no boxes to tick; the column stays for the layout. */}
                          <TableHead className="w-10 ps-4">
                            {canManage && (
                              <Checkbox
                                checked={
                                  filtered.length > 0 && selectedIds.size === filtered.length
                                }
                                onCheckedChange={(checked) => {
                                  if (checked) {
                                    setSelectedIds(new Set(filtered.map((o) => o.id)));
                                  } else {
                                    setSelectedIds(new Set());
                                  }
                                }}
                              />
                            )}
                          </TableHead>
                          {/* The other columns are sized to fit their badges and buttons;
                            the action takes what is left, so nothing spills into its
                            neighbour on narrower screens. */}
                          <TableHead className="ps-6">{t('table.action')}</TableHead>
                          {/* Hidden on narrower screens, where the action column needs the room. */}
                          <TableHead className="hidden w-[112px] whitespace-nowrap xl:table-cell">
                            {t('table.suggested')}
                          </TableHead>
                          <TableHead className="w-[96px] text-center">{t('table.type')}</TableHead>
                          <TableHead className="w-[88px] text-center">
                            {/* Read from the score (00605): the (i) says how. */}
                            <span className="inline-flex items-center gap-1">
                              {t('table.impact')}
                              <InfoTip label={t('table.impactWhy')} text={t('table.impactInfo')} />
                            </span>
                          </TableHead>
                          <TableHead className="w-[72px] text-center">{t('table.score')}</TableHead>
                          <TableHead className="w-[136px] text-center">
                            {t('table.status')}
                          </TableHead>
                          <TableHead className="w-[96px] text-end pe-6">
                            {t('table.actions')}
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {Array.from({ length: pendingCount }, (_, i) => (
                          <TableRow key={`pending-${i}`} aria-busy="true">
                            <TableCell className="w-10 ps-4" />
                            <TableCell className="ps-6">
                              <Skeleton className="h-4 w-4/5" />
                              <Skeleton className="mt-1.5 h-3 w-3/5" />
                            </TableCell>
                            <TableCell className="hidden xl:table-cell">
                              <Skeleton className="h-3 w-12" />
                            </TableCell>
                            <TableCell className="text-center">
                              <Skeleton className="mx-auto h-5 w-14" />
                            </TableCell>
                            <TableCell className="text-center">
                              <Skeleton className="mx-auto h-5 w-14" />
                            </TableCell>
                            <TableCell className="text-center">
                              <Skeleton className="mx-auto h-4 w-6" />
                            </TableCell>
                            <TableCell className="text-center">
                              <Badge variant="outline" className="text-xs text-muted-foreground">
                                {t('generatingRow')}
                              </Badge>
                            </TableCell>
                            <TableCell />
                          </TableRow>
                        ))}
                        {filtered.map((opp) => (
                          <TableRow key={opp.id} className="hover:bg-muted/50">
                            <TableCell className="w-10 ps-4">
                              {canManage && (
                                <Checkbox
                                  checked={selectedIds.has(opp.id)}
                                  onCheckedChange={(checked) => {
                                    const next = new Set(selectedIds);
                                    if (checked) next.add(opp.id);
                                    else next.delete(opp.id);
                                    setSelectedIds(next);
                                  }}
                                />
                              )}
                            </TableCell>
                            <TableCell className="ps-6 max-w-0">
                              <OpportunityTextCell
                                opp={shownText(opp)}
                                handle={fullText}
                                onOpen={() => selectOpportunity(opp.id)}
                              />
                            </TableCell>
                            <TableCell className="hidden whitespace-nowrap text-xs text-muted-foreground xl:table-cell">
                              <SuggestedCell
                                createdAt={opp.createdAt}
                                locale={locale}
                                isNew={lastVisit !== null && Date.parse(opp.createdAt) > lastVisit}
                                newLabel={t('newSinceVisit')}
                              />
                            </TableCell>
                            <TableCell className="text-center">
                              <div className="flex flex-col items-center gap-1">
                                <Badge
                                  variant="outline"
                                  className="text-xs"
                                  title={t(
                                    `typeHint.${opp.type}` as 'typeHint.owned' | 'typeHint.earned',
                                  )}
                                >
                                  {t(`type.${opp.type}` as 'type.owned' | 'type.earned')}
                                </Badge>
                                {opp.decision && (
                                  <Badge variant="secondary" className="text-[10px]">
                                    {t(`decision.${opp.decision}`)}
                                  </Badge>
                                )}
                                {assetTypeLabel(opp.sourceData?.assets?.[0]?.type) && (
                                  <span className="text-[11px] leading-tight text-muted-foreground">
                                    {assetTypeLabel(opp.sourceData?.assets?.[0]?.type)}
                                  </span>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="text-center">
                              <DotBadge tone={IMPACT_DOT[opp.impact] ?? 'muted'}>
                                {t(
                                  `impact.${opp.impact}` as
                                    | 'impact.high'
                                    | 'impact.medium'
                                    | 'impact.low',
                                )}
                              </DotBadge>
                            </TableCell>
                            <TableCell className="text-center">
                              <span className="tabular-nums font-semibold text-sm">
                                {Math.round(opp.opportunityScore)}
                              </span>
                            </TableCell>
                            <TableCell className="text-center">
                              <DotBadge tone={STATUS_DOT[opp.status] ?? 'muted'}>
                                {t(`status.${opp.status}` as `status.${ContentOpportunityStatus}`)}
                              </DotBadge>
                            </TableCell>
                            <TableCell className="text-end pe-6">
                              <OpportunityRowMenu
                                title={opp.title}
                                extension={{
                                  brandId: opp.brandId,
                                  opportunityId: opp.id,
                                  title: opp.title,
                                  type: opp.type,
                                  status: opp.status,
                                  promptId: opp.promptId ?? null,
                                  topicName: opp.sourceData?.topicName ?? null,
                                }}
                                editor={{
                                  draftId:
                                    draftsShown && !draftsShown.failed
                                      ? (draftsShown.byOpportunity[opp.id] ?? null)
                                      : undefined,
                                  lookupFailed: draftsShown?.failed ?? false,
                                  onRetry: retryDrafts,
                                  canStart: canWriteOpportunity(opp),
                                  onStart: guard(() => setContentPreset(opportunityStart(opp)), {
                                    action: tActions('createContent'),
                                  }),
                                  onWriteThis: guard(() => setWriteThis(opp), {
                                    action: tActions('createContent'),
                                  }),
                                  onOpenDraft: (draftId) => router.push(contentEditorPath(draftId)),
                                }}
                                // The Plan lists owned work still open; its marks are
                                // for admins and managers.
                                plan={
                                  canManage && canWriteOpportunity(opp)
                                    ? {
                                        prioritized: prioritiesShown
                                          ? prioritiesShown.includes(opp.id)
                                          : undefined,
                                        onSend: guard(() => void handleSendToPlan(opp.id), {
                                          action: tActions('prioritizeContent'),
                                        }),
                                        onOpen: () => router.push('/dashboard/content/plan'),
                                      }
                                    : null
                                }
                                workflow={
                                  canManage && opp.status === 'new' && destination !== null
                                    ? workflowMissing
                                      ? { onConnect: () => setWebhookOpen(true) }
                                      : {
                                          sending: sendingId === opp.id,
                                          onSend: guard(() => setSendConfirm({ id: opp.id }), {
                                            action: tActions('sendToWorkflow'),
                                          }),
                                        }
                                    : null
                                }
                                pageHref={`/dashboard/content/${opp.id}`}
                                onDismiss={
                                  canManage && opp.status === 'new'
                                    ? guard(() => void handleDismiss(opp.id), {
                                        action: tActions('dismissOpportunities'),
                                      })
                                    : undefined
                                }
                              />
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                    <ClampedTextTooltip handle={fullText} />
                  </>
                )}
                {(board ? opportunities.length === 0 : filtered.length === 0) && (
                  <div className="flex flex-col items-center gap-3 py-10 text-center">
                    <p className="text-sm text-muted-foreground">{t('noResults')}</p>
                    {hasActiveFilters && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="gap-1.5"
                        onClick={clearFilters}
                      >
                        <X className="h-3.5 w-3.5" />
                        {t('clearFilters')}
                      </Button>
                    )}
                  </div>
                )}
                {!board && (
                  <TablePager
                    page={pager.page}
                    totalPages={pager.totalPages}
                    total={total}
                    start={pager.start}
                    end={pager.end}
                    onPage={pager.setPage}
                  />
                )}
              </CardContent>
            </Card>
          </>
        )}

        {activeBrandId && (
          <NewContentDialog
            open={contentPreset !== null}
            onOpenChange={(open) => !open && setContentPreset(null)}
            brandId={activeBrandId}
            siteType={siteTypeOf(activeBrand ?? {})}
            preset={contentPreset}
          />
        )}
        <WriteThisDialog
          opportunity={writeThis}
          onOpenChange={(open) => !open && setWriteThis(null)}
          siteType={siteTypeOf(activeBrand ?? {})}
        />
        <Sheet
          open={openOpportunityId !== null}
          onOpenChange={(open) => {
            if (!open) selectOpportunity(null);
          }}
        >
          <SheetContent
            style={sheetSize.style}
            className={cn(
              'flex flex-col gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-4xl',
              sheetSize.className,
            )}
          >
            <PanelSizeButtons size={sheetSize.size} onResize={sheetSize.resize} />
            <SheetTitle className="sr-only">{t('viewDetails')}</SheetTitle>
            <div className="flex-1 overflow-y-auto p-6 min-[760px]:pt-12">
              {openOpportunityId && (
                <OpportunityDetail
                  key={openOpportunityId}
                  id={openOpportunityId}
                  inDrawer
                  onChanged={() => loadData(true)}
                  onPrioritized={markPrioritized}
                  // The list's question and Connect a workflow, for the panel's Send too.
                  workflowSend={
                    destination === null
                      ? null
                      : {
                          missing: workflowMissing,
                          ask: (send) => setSendConfirm({ send }),
                          connect: () => setWebhookOpen(true),
                        }
                  }
                />
              )}
            </div>
          </SheetContent>
        </Sheet>

        <WebhookSettingsDialog
          open={webhookOpen}
          onOpenChange={(open) => {
            setWebhookOpen(open);
            // A webhook saved or turned off there changes what Send to workflow does.
            if (!open) setWorkflowReads((n) => n + 1);
          }}
          brandId={activeBrandId}
        />
        <WorkflowSendDialog
          count={sendCount}
          host={workflowHost}
          onConfirm={confirmSend}
          onCancel={() => setSendConfirm(null)}
        />
        <NewOpportunitiesDialog
          open={newOpen}
          onOpenChange={setNewOpen}
          brandId={activeBrandId}
          max={requestMax}
          remaining={contentUsage?.opportunities.remaining ?? -1}
          onSubmit={handleNew}
          onOpenExisting={selectOpportunity}
        />
      </div>
    </CardImageScope>
  );
}
