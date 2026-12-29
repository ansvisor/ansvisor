'use client';

import { Fragment, useEffect, useState, useCallback, useMemo, useTransition, useRef } from 'react';
import { peekRead, readKey, rememberRead } from '@/lib/read-cache';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useServerErrorText } from '@/hooks/use-server-error';
import { Link } from '@/i18n/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Sparkles,
  ListPlus,
  X,
  RefreshCw,
  Loader2,
  AlertTriangle,
  SearchCheck,
  Trash2,
  BarChart3,
  Clock,
  ShoppingBag,
  Building2,
  MessageCircleQuestion,
  Tags,
  ChevronDown,
  Check,
  Layers,
  FileUp,
  ScanSearch,
  type LucideIcon,
  Target,
} from 'lucide-react';
import { Filter, Languages } from 'lucide-react';
import { CollapsedSearch } from '@/components/ui/collapsed-search';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { InfoTip } from '@/components/settings/info-tip';
import { CatalogFocus } from './_catalog-focus';
import { FUNNEL_STAGES, type FunnelStage, type SuggestionStage } from '@/lib/funnel-stages';
import {
  readLastSuggestionStage,
  writeLastSuggestionStage,
} from '@/lib/prompts/last-suggestion-stage';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import { track } from '@/lib/analytics';
import { cn } from '@/lib/utils';
import { LABEL_ICON, LABEL_TONE } from '@/lib/label-tones';
import { readUrlChoice, readUrlParam } from '@/lib/url-state';
import {
  readAllPromptSuggestions,
  refreshPromptSuggestions,
  topUpPromptSuggestions,
  acceptSuggestion,
  dismissSuggestion,
  dismissSuggestions,
  trackAllSuggestions,
  type BusinessHubTopicsResult,
  type PromptSuggestion,
} from '@/lib/actions/prompt-suggestions';
import { getPromptSuggestions, getSuggestionSourceCounts } from '@/lib/prompt-tab-reads';
import { languageOptions } from '@/lib/market-options';
import { SearchSelect } from '@/components/dashboard/search-select';
import { useBrandStore } from '@/stores/use-brand-store';
import {
  fromBusinessHub,
  fromChatGptFanouts,
  fromChatGptFollowUps,
  fromGap,
  fromDataSet,
  fromCatalog,
  fromKeywordImport,
} from '@/lib/prompt-suggestion-source';
import type { SuggestionSourceStates } from '@/lib/actions/integrations';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useUserRole } from '@/hooks/use-user-role';
import { readWithOneRetry, type ReadFailure } from '@/lib/api-failure';
import { NO_TOPICS, isNoTopics } from '@/lib/topics-required';
import {
  SUGGESTION_COUNTS,
  suggestionCountMax,
  suggestionListMax,
  type SuggestionCount,
} from '@/lib/prompts/suggestion-counts';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import {
  DATA_SOURCES,
  NO_CATALOG,
  NO_SOURCE_DATA,
  dataSourceCount,
  suggestionFrom,
  dataSetIndustry,
  type DataSource,
  type DataSourceCounts,
  type SuggestionFrom,
  type SuggestionPicks,
  type SuggestionSource,
} from '@/lib/prompts/suggestion-source';
import { SuggestionPicksDialog, type PickTab } from './_suggestion-picks';
import { usePlanContext } from '@/components/providers/plan-provider';
import {
  LIST_FULL,
  MAX_WAITING_SUGGESTIONS,
  suggestionBatches,
} from '@/lib/prompts/suggestion-batches';
import { useFailureToast } from '@/hooks/use-failure-toast';
import type { PromptAddFailureCode } from '@/lib/actions/prompt';
import { useTopicFirstDialog } from '@/components/prompts/topic-first';
import { SuggestionsLoadError } from './_suggestions-load-error';
import {
  SUGGESTION_EXPORT_HEADERS,
  SUGGESTION_SOURCE_FILTERS,
  matchesSuggestionFilters,
  suggestionExportRows,
  type SuggestionSourceFilter,
} from '@/lib/prompts/suggestion-export';
import type { ExportTable } from '@/components/google-sheets-export';
import { BusinessHubTopicsDialog } from './_business-hub-topics-dialog';
import { GenerateByTopic } from './_topic-prompts';
import { WritingLimitLine, WritingLimitProvider, useWritingLimitState } from './_writing-limit';
import { DataSetsSource } from './_data-sets-source';
import { FindCount } from './_find-count';
import { PromptRulesDialog, PromptRulesLine } from './_prompt-rules';
import { FindStage } from './_find-stage';
import { FindStart } from './_find-start';
import { FirstListWelcome, FirstListWriting } from './_first-list';
import { FirstPromptsBar, OwnListStrip } from './_first-prompts';
import { KeywordImportCard, KeywordImportDialog } from './_keyword-import';
import { KeywordImportReview } from './_keyword-import-review';
import { TablePager, usePageSize, usePagination } from '@/components/table-pager';
import { SuggestionRow } from './_suggestion-row';
import { LockedSuggestions } from './_locked-preview';
import type { LockedPreview } from '@/lib/prompts/locked-preview';
import { useAllowedEngines } from './_prompt-defaults';
import { AddChoice } from '@/components/prompts/add-choice';
import { PlatformChips } from '@/components/prompts/platform-chips';
import { usePlatformConfirm, type PickedEngines } from '@/components/prompts/platform-confirm';
import { isWritingRefusal } from '@/lib/prompts/writing-limits';
import { TrialPlansDialog } from '@/components/billing/trial-plans-dialog';
import { firstPromptsGoal, isNewBrand, pickTheRest } from '@/lib/onboarding/first-prompts';
import { ALL_MODELS, PROMPT_SCRAPERS } from '@/config/prompt-options';
import {
  trackSavedWaiting,
  useWaitingForSpotToast,
  waitingTitle,
} from '@/components/prompts/waiting-for-spot';
import { PromptRoomLine, usePromptRoom } from '@/components/prompts/prompt-room';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

type Translate = (key: string, values?: Record<string, string | number>) => string;

/** Each data source's icon in Find New Prompts' source menu, in its label's colour. */
const DATA_SOURCE_ICONS: Record<DataSource, LucideIcon> = {
  gap: Target,
  gsc: SearchCheck,
  ga: BarChart3,
  fanout: ScanSearch,
  follow_up: MessageCircleQuestion,
};
const DATA_SOURCE_ICON_TONE: Record<DataSource, string> = {
  gap: LABEL_ICON.gap,
  gsc: LABEL_ICON.searchConsole,
  ga: LABEL_ICON.analytics,
  fanout: LABEL_ICON.chatGptFollowUp,
  follow_up: LABEL_ICON.chatGptFollowUp,
};

type SourceFilter = SuggestionSourceFilter;
const SOURCE_FILTERS = SUGGESTION_SOURCE_FILTERS;

// Each filter's label, under prompts.suggestions; Shopping's and Business
// Hub's and ChatGPT follow-ups' have their own (catalog.filter,
// businessHub.filter, chatGptFollowUp.filter).
const SOURCE_FILTER_LABELS: Record<
  Exclude<
    SourceFilter,
    'gap' | 'data_set' | 'shopping' | 'business_hub' | 'fanout' | 'chatgpt' | 'keyword_import'
  >,
  string
> = {
  all: 'filters.all',
  // Either Google source: Getting started's high-value prompts step links here
  // with ?source=data.
  data: 'filters.data',
  gsc: 'filters.gsc',
  ga: 'filters.ga',
  agents: 'filters.agents',
};

function isMeasuredSuggestion(s: PromptSuggestion): boolean {
  return s.source === 'gsc' || s.source === 'ga';
}

/** The card's two views: prompts for the topics tracked, and topics not tracked yet. */
export type SuggestionsView = 'prompts' | 'topics';

interface Props {
  brandId: string;
  /** What feeds the suggestions, at the title's right. */
  sources?: React.ReactNode;
  /** The second view, New topics; left out for someone the ideas are not for. */
  newTopics?: {
    view: SuggestionsView;
    onChange: (view: SuggestionsView) => void;
    /** null until the ideas are read. */
    count: number | null;
    content: React.ReactNode;
  };
  onAccepted?: () => void;
  /** The brand's tracked prompts, once counted: a new brand's first ones are counted up to 25. */
  tracked?: number;
  /** "Add a topic" on a brand without one: the page's Topics tab, with Add Topic open. */
  onAddTopic?: () => void;
  /** Opens Add Prompt on Bulk import, for someone with a list of their own. */
  onAddList?: () => void;
  /** Connected sources and whether their data has landed; null when unknown. */
  sourceStates: SuggestionSourceStates | null;
  /** Where to go for more prompts (upgrade or contact us), shown in the prompt limit note. */
  limitActions?: React.ReactNode;
  /**
   * The locked preview's one Upgrade (#3810), given the label to show; null
   * where there is nowhere to go (self-hosted).
   */
  upgradeAction?: (label: string) => React.ReactNode;
  /** Called once the list's read is over, failed or not. */
  onLoaded?: () => void;
  /** The open suggestions, counted once read and after each change: the count beside the page's Suggestions tab. */
  onCountChange?: (count: number) => void;
  /** Set to read the list's export (Export CSV), with its filters, while the list is open. */
  exportRef?: React.RefObject<SuggestionsExporter | null>;
}

/** Suggestions' Export CSV: every open suggestion the list's filters keep. */
export type SuggestionsExporter = () => Promise<ExportTable>;

/**
 * Fewer suggestions left than this once one is added, and the API is asked
 * to fill the list up again (owner, 2026-12-14); the server's TOP_UP_BELOW
 * (lib/suggestion-top-up.js), which also keeps it to once a day.
 */
const TOP_UP_BELOW = 20;
/** The menu's counts still being made: how often they're asked for again, and how many times. */
const COUNTS_AGAIN_MS = 4000;
const COUNTS_ASKS = 12;

const SOURCE_NAMES = { gsc: 'Search Console', ga: 'Analytics' } as const;

/** `t` reads prompts.suggestions. */
function joinNames(names: string[], t: Translate): string {
  return names.length > 1
    ? t('notice.join', { first: names.slice(0, -1).join(', '), last: names.at(-1) ?? '' })
    : names[0];
}

/**
 * What to tell the reader about their own data sources, if anything:
 *  - `waiting`: a mapped source whose first sync has not landed yet, so
 *    nothing it knows can be in the list.
 *  - `ready`: the data has landed since these suggestions were generated, and
 *    none of them came from it — generating again would use it.
 * A source whose data predates the list but contributed nothing is left
 * alone: the list already had its chance at it (thin data, or all covered).
 */
function sourceNotice(
  states: SuggestionSourceStates | null,
  suggestions: PromptSuggestion[],
): { kind: 'waiting' | 'ready'; names: string[] } | null {
  if (!states) return null;
  const latestGenerated = Math.max(0, ...suggestions.map((s) => Date.parse(s.generatedAt)));
  const waiting: string[] = [];
  const ready: string[] = [];
  for (const key of ['gsc', 'ga'] as const) {
    const state = states[key];
    if (!state.configured || !state.connected || !state.mapped) continue;
    if (!state.firstDataAt) {
      waiting.push(SOURCE_NAMES[key]);
    } else if (
      suggestions.length > 0 &&
      latestGenerated < Date.parse(state.firstDataAt) &&
      !suggestions.some((s) => s.source === key)
    ) {
      ready.push(SOURCE_NAMES[key]);
    }
  }
  if (ready.length > 0) return { kind: 'ready', names: ready };
  if (waiting.length > 0) return { kind: 'waiting', names: waiting };
  return null;
}

/** The list kept between visits (lib/read-cache). */
type KeptSuggestions = {
  suggestions: PromptSuggestion[];
  everGenerated: boolean;
  businessHub: boolean;
  lockedPreview?: LockedPreview | null;
};

export function SuggestionsCard({
  brandId,
  sources,
  newTopics,
  onAccepted,
  tracked,
  onAddTopic,
  onAddList,
  sourceStates,
  limitActions,
  upgradeAction,
  onLoaded,
  onCountChange,
  exportRef,
}: Props) {
  const t = useTranslations('prompts.suggestions');
  const tMarket = useTranslations('marketPicker');
  const locale = useLocale();
  const tStage = useTranslations('prompts.suggestions.stage');
  const tFunnel = useTranslations('insights.funnel');
  const tCommon = useTranslations('common');
  const serverError = useServerErrorText();
  // A read-only workspace (plan not active): generating, adding and
  // dismissing open the upgrade dialog instead.
  const { guard, isLocked } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  // Adding a prompt is for admins and managers; dismissing a suggestion is
  // open to analysts too, as the server and the table's update rule allow.
  const { role, canManage, canAdmin } = useUserRole();
  const canDismiss = canManage || role === 'analyst';
  // Generating suggestions costs AI: admins and managers start it.
  const tManagers = useTranslations('managersOnly');
  const formatBatch = useFormatter();
  // How many Find New Prompts writes (owner, 2026-12-22): the plan's list
  // unless the person picks fewer.
  const planContext = usePlanContext();
  // The list starts on the plan's own size, a trial's on its most; 250 only when picked.
  const listMax = suggestionListMax(planContext);
  const countMax = suggestionCountMax(planContext);
  const [listCount, setListCount] = useState<SuggestionCount | null>(null);
  const count =
    listCount !== null && listCount <= countMax
      ? listCount
      : (Math.min(listMax, countMax) as SuggestionCount);
  // Where it writes from (owner, 2026-12-22, option A): every source, the
  // catalog alone, or the items picked in the dialog.
  const [listSource, setListSource] = useState<SuggestionSource>('all');
  const [picks, setPicks] = useState<SuggestionPicks>({
    categories: [],
    products: [],
    pages: [],
  });
  const [picking, setPicking] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  // Which prompts it writes: Mixed until another stage is picked in its menu.
  const [listStage, setListStage] = useState<SuggestionStage>('balanced');
  // How many candidates each data source has, read when the menu first opens
  // for the brand and again after a new list (owner, 2026-12-24).
  const [sourceCounts, setSourceCounts] = useState<DataSourceCounts | null>(null);
  const countsRead = useRef<string | null>(null);
  const countsAgain = useRef<ReturnType<typeof setTimeout> | null>(null);
  const readSourceCounts = () => {
    if (countsRead.current === brandId) return;
    countsRead.current = brandId;
    if (countsAgain.current) clearTimeout(countsAgain.current);
    // The API answers in a second or two and goes on counting the slow
    // sources, so it is asked again until none is left, or for a minute.
    const ask = (left: number) =>
      getSuggestionSourceCounts(brandId).then((counts) => {
        if (countsRead.current !== brandId) return;
        // Asked again in vain: what is shown stays, no longer as counting.
        setSourceCounts((prev) => counts ?? (prev && { ...prev, pending: [] }));
        if (!counts?.pending.length) return;
        if (left > 0) countsAgain.current = setTimeout(() => void ask(left - 1), COUNTS_AGAIN_MS);
        else setSourceCounts({ ...counts, pending: [] });
      });
    void ask(COUNTS_ASKS);
  };
  useEffect(
    () => () => {
      countsRead.current = null;
      if (countsAgain.current) clearTimeout(countsAgain.current);
    },
    [brandId],
  );
  useEffect(() => {
    countsRead.current = null;
    setSourceCounts(null);
    // A data source picked for another brand may have nothing here.
    setListSource((prev) =>
      prev === 'data_set' || DATA_SOURCES.includes(prev as DataSource) ? 'all' : prev,
    );
    setPickedIndustry(null);
  }, [brandId]);
  // The industry a data set's list is for: the brand's own until another is picked.
  const [pickedIndustry, setPickedIndustry] = useState<string | null>(null);
  const industry = dataSetIndustry(sourceCounts?.dataSets, pickedIndustry);
  const pickedCount = picks.categories.length + picks.products.length + picks.pages.length;
  // The list kept from the last visit, if any, is on screen from the first paint.
  const [keptAtOpen] = useState(() =>
    peekRead<KeptSuggestions>(readKey(brandId, 'promptSuggestions')),
  );
  const [suggestions, setSuggestions] = useState<PromptSuggestion[]>(keptAtOpen?.suggestions ?? []);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(keptAtOpen !== undefined);
  const [error, setError] = useState<ReadFailure | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // Whether the brand ever had a list; on a first visit without one the card
  // writes the first list by itself (the owner, 2026-12-01).
  const [everGenerated, setEverGenerated] = useState(keptAtOpen?.everGenerated ?? true);
  const firstListAsked = useRef(false);
  // A prompt added from the list this visit, and the top-up asked once since.
  const addedFromList = useRef(false);
  const topUpAsked = useRef(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  // The funnel stage the list is narrowed to, offered once a suggestion has one.
  const [stageFilter, setStageFilter] = useState<FunnelStage | 'all'>('all');
  // ChatGPT Business Hub's topics (BUSINESS_HUB_ENABLED, read with the list).
  const [businessHub, setBusinessHub] = useState(keptAtOpen?.businessHub ?? false);
  // At the plan's prompt limit (#3810): rows past the first few come locked
  // from the server, and this is the card over them; null otherwise.
  const [lockedPreview, setLockedPreview] = useState<LockedPreview | null>(
    keptAtOpen?.lockedPreview ?? null,
  );
  const tLocked = useTranslations('prompts.suggestions.locked');
  const [hubOpen, setHubOpen] = useState(false);
  // Generate by topic's picker (moved from the brand's Manage prompts page).
  const [byTopicOpen, setByTopicOpen] = useState(false);
  // Your own keywords (#3645): the window, on the brand's list or on an import's
  // waiting groups, and a count that has the card read the import anew.
  const [importOpen, setImportOpen] = useState(false);
  const [importId, setImportId] = useState<string | null>(null);
  const openKeywords = (id: string | null) =>
    guard(
      () => {
        setImportId(id);
        setImportOpen(true);
      },
      { action: tActions('generatePrompts') },
    )();
  const [importStarted, setImportStarted] = useState(0);
  // The import whose prompts are reviewed by group, in place of the list.
  const [reviewing, setReviewing] = useState<string | null>(null);
  // Suggestions edited before they are added, by id: + and Add All save these texts.
  const [editedTexts, setEditedTexts] = useState<Record<string, string>>({});
  const textOf = (s: PromptSuggestion) => editedTexts[s.id] ?? s.suggestedText;
  // A link can ask for its dialog (?source=business_hub&hub=1), once the list says it's on.
  const hubAsked = useRef(false);
  // The Guide's link to the person's own keywords (?keywords=1).
  const keywordsAsked = useRef(false);
  // A link can open the list on a source (?source=data).
  useEffect(() => {
    setSourceFilter(readUrlChoice<SourceFilter>('source', SOURCE_FILTERS, 'all'));
    hubAsked.current = readUrlParam('hub') === '1';
    keywordsAsked.current = readUrlParam('keywords') === '1';
  }, []);
  const [search, setSearch] = useState('');
  // The language new suggestions are written in: the brand's until the
  // person picks another for this page, such as after a setup in the wrong one.
  const brandLanguage =
    useBrandStore((s) => s.brands.find((b) => b.id === brandId)?.language) || 'en';
  const [language, setLanguage] = useState(brandLanguage);
  useEffect(() => setLanguage(brandLanguage), [brandLanguage]);
  const languagePicker = canManage && (
    <SearchSelect
      options={languageOptions(locale, language)}
      value={language}
      onChange={setLanguage}
      searchPlaceholder={tMarket('searchLanguages')}
      emptyText={tMarket('empty')}
      className="h-8 w-44 text-xs"
      aria-label={t('language.label')}
      title={t('language.title')}
      slot="suggestions-language"
      icon={<Languages className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
    />
  );
  const [clearing, setClearing] = useState(false);
  // Clear All asks first: how many it dismisses, and how many of them come
  // from Search Console or Analytics (hidden for 30 days once dismissed).
  const [confirmClear, setConfirmClear] = useState(false);
  // Add All asks first too: how many it adds, and how many of them the
  // plan's prompt locations track now or leave waiting for a spot (UX-01).
  const [confirmAdd, setConfirmAdd] = useState(false);
  // What the confirm dialog tracks: every suggestion listed (Track All) or
  // the ones ticked on a keyword import's review; and the platforms picked
  // there, all the plan's by default, as Add prompt starts (owner, 12-23:
  // never copied silently from another prompt).
  const [toTrack, setToTrack] = useState<string[]>([]);
  const { visibleScrapers, visibleModels } = useAllowedEngines(false);
  const engineChoices = useMemo(
    () => [
      ...visibleScrapers.map((e) => ({ id: e.id, label: e.label })),
      ...visibleModels.map((e) => ({ id: e.id, label: e.label })),
    ],
    [visibleScrapers, visibleModels],
  );
  const [engines, setEngines] = useState<string[]>([]);
  const askToTrack = (ids: string[]) => {
    if (ids.length === 0) return;
    setToTrack(ids);
    setEngines(engineChoices.map((e) => e.id));
    setConfirmAdd(true);
  };
  const [adding, setAdding] = useState(false);
  const { askPlatforms } = usePlatformConfirm();
  // The plan's prompt locations left, read once for the card and again after an add.
  const room = usePromptRoom(brandId);
  // A trial without a card at its limit: "+" opens the plans, for an admin.
  const [plansOpen, setPlansOpen] = useState(false);
  const plansAtLimit = planContext.noCardTrial && canAdmin;
  const trialFull = plansAtLimit && room.read && room.left === 0;
  // A new brand's first prompts (owner, 2026-12-27). `tracked` is read again
  // after each add; what was added since that read is counted here.
  const createdAt = useBrandStore((s) => s.brands.find((b) => b.id === brandId)?.createdAt);
  const [openedAt] = useState(() => Date.now());
  const [addedSince, setAddedSince] = useState({ tracked, count: 0 });
  if (addedSince.tracked !== tracked) setAddedSince({ tracked, count: 0 });
  const countAdded = (n: number) => setAddedSince((prev) => ({ ...prev, count: prev.count + n }));
  const countsFirst =
    canManage && !isLocked && room.read && tracked !== undefined && isNewBrand(createdAt, openedAt);
  const firstGoal = firstPromptsGoal(room.max);
  const firstPicked = (tracked ?? 0) + addedSince.count;
  const pickingFirst = countsFirst && firstPicked < firstGoal;
  // Asked with the first prompt, and kept for the rest of the first ones.
  const [firstEngines, setFirstEngines] = useState<PickedEngines | null>(null);
  const askFirst = async (n: number) => {
    if (pickingFirst && firstEngines) return firstEngines;
    const picked = await askPlatforms(n);
    if (picked && pickingFirst) setFirstEngines(picked);
    return picked;
  };
  // Add All saved some waiting for a spot, the plan's prompt locations full.
  const [limitNote, setLimitNote] = useState<{ added: number; waiting: number } | null>(null);
  const tWaiting = useTranslations('prompts.waiting');
  const tAdd = useTranslations('prompts.addDialog');
  const showWaiting = useWaitingForSpotToast();
  const [, startTransition] = useTransition();
  // A brand with no topic yet: generating or adding asks for one first.
  const topicFirst = useTopicFirstDialog({ onAddTopic });
  // A failed generation in plain words, with the one thing to do (or the upgrade dialog).
  const failureToast = useFailureToast();
  // The month's allowance of prompts AI writes, and the plans past it (owner, 2026-12-28).
  const { limit: writing, dialog: writingPlans } = useWritingLimitState(brandId);

  const onLoadedRef = useRef(onLoaded);
  useEffect(() => {
    onLoadedRef.current = onLoaded;
  }, [onLoaded]);

  // `quiet`: the list kept from the last visit is up; it is replaced without a
  // spinner, and a failed read leaves it up.
  const load = useCallback(
    async ({ quiet = false }: { quiet?: boolean } = {}) => {
      if (!quiet) {
        setLoading(true);
        setError(null);
      }
      // Once more by itself when the API didn't answer, as while it restarts.
      const read = await readWithOneRetry(() => getPromptSuggestions(brandId));
      if (read.ok) {
        setSuggestions(read.suggestions);
        setLockedPreview(read.lockedPreview ?? null);
        setEverGenerated(read.everGenerated !== false);
        setBusinessHub(read.businessHub === true);
        setLoaded(true);
      } else if (!quiet) {
        setError(read);
      }
      if (!quiet) setLoading(false);
      onLoadedRef.current?.();
    },
    [brandId],
  );

  // The list as it stands, kept for the next visit (read, added, dismissed…).
  // `listFor`: the brand the list on screen is for. Right after a brand
  // switch it is still the last brand's, and isn't kept under the new one.
  const listFor = useRef<string | null>(null);
  useEffect(() => {
    if (loaded && listFor.current === brandId) {
      rememberRead<KeptSuggestions>(readKey(brandId, 'promptSuggestions'), {
        suggestions,
        everGenerated,
        businessHub,
        lockedPreview,
      });
    }
  }, [brandId, loaded, suggestions, everGenerated, businessHub, lockedPreview]);

  useEffect(() => {
    // Opening the page again: the last list shows at once and is read anew.
    const kept = peekRead<KeptSuggestions>(readKey(brandId, 'promptSuggestions'));
    setLoaded(kept !== undefined);
    setSuggestions(kept?.suggestions ?? []);
    setEverGenerated(kept?.everGenerated ?? true);
    setBusinessHub(kept?.businessHub ?? false);
    setLockedPreview(kept?.lockedPreview ?? null);
    if (kept) void load({ quiet: true });
    listFor.current = brandId;
    firstListAsked.current = false;
    addedFromList.current = false;
    topUpAsked.current = false;
    setError(null);
    setLimitNote(null);
    setEditedTexts({});
  }, [brandId, load]);

  // The count beside the page's Suggestions tab follows the list: read,
  // added, dismissed, cleared or refreshed.
  const onCountRef = useRef(onCountChange);
  useEffect(() => {
    onCountRef.current = onCountChange;
  }, [onCountChange]);
  useEffect(() => {
    if (loaded) onCountRef.current?.(suggestions.length);
  }, [loaded, suggestions.length]);

  // Fetching on mount is safe here because this component only mounts when
  // the Suggestions tab is open — the tab click is the user asking for it.
  // It must not move back above a tab boundary: as an always-mounted card its
  // request became the first entry in Next's serialised server-action queue,
  // and every hiccup in it stalled the prompt table's own fetch behind it.
  useEffect(() => {
    if (!loaded && !loading) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, brandId]);

  // Admins and managers generate suggestions; the link's dialog opens for them only.
  const canUseHub = businessHub && canManage;
  useEffect(() => {
    if (!canUseHub || !hubAsked.current) return;
    hubAsked.current = false;
    setHubOpen(true);
  }, [canUseHub]);
  useEffect(() => {
    if (!canManage || !keywordsAsked.current) return;
    keywordsAsked.current = false;
    openKeywords(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManage]);

  /** By topic's unticked prompts join the list at its top (owner, 2026-12-14). */
  const handleKept = (kept: PromptSuggestion[]) => {
    const ids = new Set(kept.map((s) => s.id));
    setSuggestions((prev) => [...kept, ...prev.filter((s) => !ids.has(s.id))]);
    setLoaded(true);
    setError(null);
  };

  /** Business Hub's prompts join the list at its top, and the list shows them alone. */
  const handleHubAdded = (result: BusinessHubTopicsResult) => {
    if (result.suggestions.length === 0) return;
    const ids = new Set(result.suggestions.map((s) => s.id));
    setSuggestions((prev) => [...result.suggestions, ...prev.filter((s) => !ids.has(s.id))]);
    setLoaded(true);
    setError(null);
    setSourceFilter('business_hub');
  };

  // `first`: the list a first visit writes by itself. A brand without a
  // topic then waits quietly for one, rather than opening a dialog unasked.
  // `stage`: picked from Find New Prompts' menu, the funnel stage the list
  // is written for, or "balanced", a third of each. Every other way to a new
  // list asks for "balanced" too, so each new suggestion says its stage
  // (owner, 11 Dec 2026). A list asked for is remembered for the brand, and
  // the list filled up as it runs low follows it (owner, 2026-12-15); the
  // one a first visit writes by itself isn't.
  const runRefresh = async (first: boolean, stage?: SuggestionStage, from?: SuggestionFrom) => {
    setRefreshing(true);
    try {
      const fresh = await refreshPromptSuggestions(
        brandId,
        language === brandLanguage ? undefined : language,
        stage,
        // The first list, written by itself, is the plan's, from every source.
        first ? undefined : count,
        first ? undefined : (from ?? suggestionFrom(listSource, picks, industry)),
      );
      if (!fresh.ok) {
        if (fresh.failure === NO_TOPICS) {
          if (!first) topicFirst.show();
        } else if (fresh.failure === LIST_FULL) {
          toast.error(t('listFull', { max: MAX_WAITING_SUGGESTIONS }));
        } else if (fresh.failure === NO_CATALOG) {
          toast.error(t('from.noCatalog'));
        } else if (fresh.failure === NO_SOURCE_DATA) {
          toast.error(t('from.noSourceData'));
        } else if (isWritingRefusal(fresh.failure)) {
          writing.refused(fresh.failure);
        } else failureToast(fresh.failure);
        return;
      }
      // The new list joins the waiting one, on top (owner, 2026-12-22).
      const before = new Set(suggestions.map((s) => s.id));
      const added = fresh.suggestions.filter((s) => !before.has(s.id)).length;
      const earlier = fresh.suggestions.length - added;
      setSuggestions(fresh.suggestions);
      setLockedPreview(fresh.lockedPreview ?? null);
      // The sources' counts change with every list: read again at the next open.
      countsRead.current = null;
      if (!first) writing.refresh();
      if (!first && stage) writeLastSuggestionStage(brandId, stage);
      // A new list starts on every stage: the one narrowed to may have none now.
      setStageFilter('all');
      setEverGenerated(true);
      setLoaded(true);
      setError(null);
      const message = first
        ? t('firstListReady')
        : stage && stage !== 'balanced'
          ? t('stage.refreshed', { stage: stageName(stage) })
          : t('refreshed');
      if (added > 0 && earlier > 0 && !first) {
        toast.success(message, { description: t('addedOnTop', { added, earlier }) });
      } else toast.success(message);
    } catch {
      // The request to Next itself failed: production hides why.
      failureToast('failed');
    } finally {
      setRefreshing(false);
    }
  };
  const handleRefresh = () => runRefresh(false, 'balanced');
  // A stage's name as the toast and the stage filter say it.
  const stageName = (stage: FunnelStage) =>
    tFunnel('stageLabel', {
      name: tFunnel(`stage.${stage}.name`),
      code: tFunnel(`stage.${stage}.code`),
    });

  // A first visit with no list yet writes the first one, once, for those who
  // may generate suggestions in a workspace that isn't read-only.
  useEffect(() => {
    if (!loaded || everGenerated || firstListAsked.current) return;
    if (!canManage || isLocked || refreshing) return;
    if (suggestions.some((s) => s.source !== 'business_hub' && s.source !== 'keyword_import')) {
      return;
    }
    firstListAsked.current = true;
    void runRefresh(true, 'balanced');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, everGenerated, canManage, isLocked]);

  /**
   * The list filled up again around the ones waiting (owner, 2026-12-14),
   * for the stage of the list last asked for (owner, 2026-12-15): the person
   * asked for nothing, so nothing is said unless new ones came. One added,
   * dismissed or cleared meanwhile stays gone.
   */
  const runTopUp = async () => {
    const before = new Set(suggestions.map((s) => s.id));
    setRefreshing(true);
    try {
      const result = await topUpPromptSuggestions(
        brandId,
        language === brandLanguage ? undefined : language,
        readLastSuggestionStage(brandId) ?? undefined,
      );
      if (!result.ok || !result.refreshed) return;
      const added = result.suggestions.filter((s) => !before.has(s.id)).length;
      setLockedPreview(result.lockedPreview ?? null);
      setSuggestions((prev) => {
        const still = new Set(prev.map((s) => s.id));
        return result.suggestions.filter((s) => !before.has(s.id) || still.has(s.id));
      });
      if (added > 0) toast.success(t('toppedUp', { count: added }));
    } catch {
      // The request to Next itself failed; New prompts is still there.
    } finally {
      setRefreshing(false);
    }
  };

  // Once adding leaves the list short, it is filled up again: once a visit,
  // for those who may generate suggestions in a workspace that isn't read-only.
  useEffect(() => {
    if (!addedFromList.current || topUpAsked.current) return;
    if (!canManage || isLocked || refreshing || adding) return;
    const batch = suggestions.filter(
      (s) => s.source !== 'business_hub' && s.source !== 'keyword_import',
    );
    if (batch.length >= TOP_UP_BELOW) return;
    topUpAsked.current = true;
    void runTopUp();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestions, canManage, isLocked, refreshing, adding]);

  const visible = useMemo(
    () =>
      suggestions.filter(
        (s) =>
          !s.locked &&
          matchesSuggestionFilters(
            s,
            { source: sourceFilter, stage: stageFilter, search },
            editedTexts[s.id],
          ),
      ),
    [suggestions, sourceFilter, stageFilter, search, editedTexts],
  );
  // What "Pick the rest for me" picks from: the whole list, whatever its filters.
  const pickable = useMemo(() => suggestions.filter((s) => !s.locked), [suggestions]);
  // The rows locked at the plan's limit (#3810) that the source and stage
  // filters keep. Their text is a placeholder, so a search leaves them out.
  const lockedRows = useMemo(
    () =>
      lockedPreview && !search.trim()
        ? suggestions.filter(
            (s) =>
              s.locked &&
              matchesSuggestionFilters(s, { source: sourceFilter, stage: stageFilter, search: '' }),
          )
        : [],
    [lockedPreview, suggestions, sourceFilter, stageFilter, search],
  );
  // What a row's buttons do, the same functions from one draw to the next, so
  // a row is drawn again only when something of its own changes. They run
  // what the last draw set up (below).
  const rowActions = useRef<{
    accept: (s: PromptSuggestion) => void;
    dismiss: (s: PromptSuggestion) => void;
  }>({ accept: () => {}, dismiss: () => {} });
  const acceptRow = useCallback((s: PromptSuggestion) => rowActions.current.accept(s), []);
  const dismissRow = useCallback((s: PromptSuggestion) => rowActions.current.dismiss(s), []);
  const openPlans = useCallback(() => setPlansOpen(true), []);
  const keepText = useCallback(
    (s: PromptSuggestion, text: string) =>
      setEditedTexts((prev) => {
        const next = { ...prev };
        // Back to the suggestion's own words: nothing edited.
        if (text === s.suggestedText) delete next[s.id];
        else next[s.id] = text;
        return next;
      }),
    [],
  );
  const upgradeButton = plansAtLimit ? (
    <Button size="sm" onClick={() => setPlansOpen(true)}>
      {tLocked('upgrade')}
    </Button>
  ) : (
    (upgradeAction?.(tLocked('upgrade')) ?? null)
  );

  // Each list's first row in the shown list, once it holds more than one.
  const batchAt = useMemo(
    () => new Map(suggestionBatches(visible).map((b) => [b.start, b])),
    [visible],
  );

  // Fifty rows a page to start, as many as the person picks after (owner,
  // 2026-12-28). Track All and Clear All still take every page.
  const [pageSize, setPageSize] = usePageSize('ansvisor.suggestions.pageSize', 50);
  const pager = usePagination(
    visible.length,
    JSON.stringify([brandId, sourceFilter, stageFilter, search, pageSize]),
    pageSize,
  );
  const rowsScroll = useRef<HTMLDivElement>(null);
  const goToPage = (page: number) => {
    pager.setPage(page);
    rowsScroll.current?.scrollTo?.({ top: 0 });
  };
  // A list's heading at its first row, and again where a page opens inside it.
  const batchFor = (index: number) =>
    batchAt.get(index) ??
    (index === pager.start
      ? [...batchAt.values()].filter((b) => b.start < index).at(-1)
      : undefined);

  // Suggestions at each stage: the stage filter is offered once one has a stage.
  const stageCounts = useMemo(() => {
    const counts: Record<FunnelStage, number> = { learn: 0, compare: 0, choose: 0 };
    for (const s of suggestions) if (s.funnelStage) counts[s.funnelStage] += 1;
    return counts;
  }, [suggestions]);
  const showStageFilter =
    stageFilter !== 'all' || FUNNEL_STAGES.some((stage) => stageCounts[stage] > 0);

  // Shopping is offered once the catalog gave a suggestion (ECOM-003, P-8),
  // ChatGPT Business Hub once its topics gave one, and ChatGPT follow-ups once
  // its questions gave one (#3530), or a link asked for any of them.
  const filters = SOURCE_FILTERS.filter((key) =>
    key === 'shopping'
      ? sourceFilter === 'shopping' || suggestions.some(fromCatalog)
      : key === 'business_hub'
        ? sourceFilter === 'business_hub' || suggestions.some(fromBusinessHub)
        : key === 'fanout'
          ? sourceFilter === 'fanout' || suggestions.some(fromChatGptFanouts)
          : key === 'chatgpt'
            ? sourceFilter === 'chatgpt' || suggestions.some(fromChatGptFollowUps)
            : key === 'keyword_import'
              ? sourceFilter === 'keyword_import' || suggestions.some(fromKeywordImport)
              : key === 'gap'
                ? sourceFilter === 'gap' || suggestions.some(fromGap)
                : key === 'data_set'
                  ? sourceFilter === 'data_set' || suggestions.some(fromDataSet)
                  : true,
  );
  const filterLabel = (key: SourceFilter) =>
    key === 'shopping'
      ? t('catalog.filter')
      : key === 'business_hub'
        ? t('businessHub.filter')
        : key === 'fanout'
          ? t('chatGptFanout.filter')
          : key === 'chatgpt'
            ? t('chatGptFollowUp.filter')
            : key === 'keyword_import'
              ? t('keywordImport.filter')
              : key === 'gap'
                ? t('gap.filter')
                : key === 'data_set'
                  ? t('dataSet.filter')
                  : t(SOURCE_FILTER_LABELS[key]);

  // Export CSV in the page's header: every open suggestion of the brand, read
  // anew past the list's own read, under the filters shown now (source, stage,
  // search). Set again on each render, so it never holds an old filter.
  useEffect(() => {
    if (!exportRef) return undefined;
    exportRef.current = async () => {
      const all = await readAllPromptSuggestions(brandId);
      const rows = suggestionExportRows(
        all,
        { source: sourceFilter, stage: stageFilter, search },
        {
          sourceLabel: (kind) => (kind === 'agents' ? t('exportAgentsSource') : filterLabel(kind)),
          editedTexts,
        },
      );
      return { rows, headers: [...SUGGESTION_EXPORT_HEADERS] };
    };
    return () => {
      exportRef.current = null;
    };
  });

  const notice = useMemo(
    () => sourceNotice(sourceStates, suggestions),
    [sourceStates, suggestions],
  );
  // A store's catalog questions in this list, so a read catalog is never
  // silent (owner, 2026-12-22): how many, or that the next list brings them.
  const catalogInList = useMemo(() => suggestions.filter(fromCatalog).length, [suggestions]);
  // A store whose catalog was read can write a list from it alone.
  const catalogReady = Boolean(sourceStates?.catalog?.sellsOnline && sourceStates.catalog.synced);
  const pickTabs: PickTab[] = [
    ...(catalogReady ? (['categories', 'products'] as const) : []),
    // Every site has pages: Analytics', else its own list (owner, 2026-12-28).
    'pages',
  ];
  // Whether a data source can write a list: Search Console and Analytics need
  // connecting first; any source with nothing counted has nothing yet. Not
  // counted yet (or unreadable), it is offered and the API says.
  const dataSourceState = (source: DataSource): 'ready' | 'notConnected' | 'none' => {
    if ((source === 'gsc' || source === 'ga') && sourceStates && !sourceStates[source].mapped) {
      return 'notConnected';
    }
    return dataSourceCount(sourceCounts, source) === 0 ? 'none' : 'ready';
  };
  // The (i) beside Source: what each choice writes from.
  const sourceAbout = [
    `${t('from.all')}: ${t('from.allHint')}.`,
    ...(catalogReady ? [`${t('from.catalog')}: ${t('from.catalogHint')}.`] : []),
    `${t('from.gap')}: ${t('from.gapAbout')}`,
    `${t('from.dataSets')}: ${t('from.dataSetsAbout')}`,
    t('from.dataHint'),
    t('from.gscAbout'),
  ];
  const catalogLine =
    sourceStates?.catalog?.sellsOnline && sourceStates.catalog.synced && suggestions.length > 0
      ? catalogInList > 0
        ? ('some' as const)
        : ('next' as const)
      : null;

  /**
   * Dismiss every suggestion listed, after the confirmation: each one as
   * one by one would, so Search Console and Analytics ones stay hidden for
   * 30 days. They leave the list at once; the ones that couldn't be
   * dismissed come back.
   */
  const handleClearAll = async () => {
    setConfirmClear(false);
    const doomed = visible;
    if (doomed.length === 0) return;
    setClearing(true);
    const ids = new Set(doomed.map((d) => d.id));
    setSuggestions((prev) => prev.filter((x) => !ids.has(x.id)));
    try {
      const result = await dismissSuggestions([...ids]);
      if (!result.ok) {
        setSuggestions((prev) => [...prev, ...doomed]);
        toast.error(t('clearAllFailed'));
      } else if (result.failed.length > 0) {
        const failed = new Set(result.failed);
        setSuggestions((prev) => [...prev, ...doomed.filter((d) => failed.has(d.id))]);
        toast.error(t('clearAllPartial', { count: failed.size }));
      }
    } finally {
      setClearing(false);
    }
  };
  const measuredToClear = visible.filter(isMeasuredSuggestion).length;

  /**
   * Track every suggestion on screen, in batches trackSuggestions takes. Each
   * prompt passes the same plan check as a single add, so a run stops where
   * the plan's prompt limit is reached: what was added leaves the list, the
   * rest stay and the note says how to make room for them.
   */
  const handleAddAll = async ({ start }: { start: boolean }) => {
    setConfirmAdd(false);
    const picked = new Set(engines);
    await trackIds(
      toTrack,
      {
        platforms: PROMPT_SCRAPERS.filter((e) => picked.has(e.id)).map((e) => e.id),
        models: ALL_MODELS.filter((e) => picked.has(e.id)).map((e) => e.id),
      },
      start,
    );
  };

  /**
   * Tracks the suggestions given, as Add All does: a keyword import's review
   * (#3645) tracks the ones ticked the same way. One call for the whole list
   * (trackAllSuggestions), so it finishes on the server if the person
   * leaves; a toast says it is running, then how it went.
   */
  const trackIds = async (
    ids: string[],
    picked: { platforms: string[]; models: string[] },
    start = false,
    // Toward a new brand's first 25: the API asks them within a minute.
    untilGoal = false,
  ) => {
    if (ids.length === 0) return;
    // The texts edited before adding; the rest keep the suggestion's own.
    const edited = new Map(
      ids.filter((id) => editedTexts[id] !== undefined).map((id) => [id, editedTexts[id]]),
    );
    setAdding(true);
    setLimitNote(null);
    const progress = toast.loading(t('addAllProgress', { count: ids.length }), {
      description: t('addAllProgressHint'),
    });
    const added: string[] = [];
    const gone: string[] = [];
    let waiting = 0;
    let duplicates = 0;
    let started = false;
    let failure: { error: string; code?: PromptAddFailureCode } | null = null;
    try {
      const result = await trackAllSuggestions(ids, {
        ...picked,
        ...(edited.size > 0 && { texts: Object.fromEntries(edited) }),
        ...(start && { start }),
        ...(untilGoal && { untilGoal }),
      });
      started = result.analysisStarted === true;
      added.push(...result.trackedIds);
      waiting = result.waitingIds?.length ?? 0;
      duplicates = result.duplicateIds?.length ?? 0;
      // Accepted or dismissed elsewhere: they leave the list too.
      gone.push(...result.skippedIds);
      if (result.error) failure = { error: result.error, code: result.code };
    } catch (err) {
      failure = { error: err instanceof Error ? err.message : t('addAllFailed') };
    }
    toast.dismiss(progress);

    const leaving = new Set([...added, ...gone]);
    if (leaving.size > 0) setSuggestions((prev) => prev.filter((x) => !leaving.has(x.id)));
    if (added.length > 0) {
      addedFromList.current = true;
      onAccepted?.();
      room.reload();
    }
    countAdded(added.length - waiting - duplicates);
    if (waiting > 0) {
      // "N added, M waiting for a spot" in the note, in place of the success toast.
      trackSavedWaiting('add_all', waiting);
      setLimitNote({ added: added.length - waiting, waiting });
    } else if (added.length > 0) {
      toast.success(t('addAllDone', { count: added.length }), {
        description: [
          tAdd(started || untilGoal ? 'analyzingNow' : 'nextRun'),
          ...(duplicates > 0 ? [t('addAllDuplicates', { count: duplicates })] : []),
        ].join(' '),
      });
    }
    if (isNoTopics(failure)) {
      topicFirst.show();
    } else if (failure) {
      toast.error(serverError(failure, failure.error));
    } else if (added.length === 0) {
      toast.info(t('addAllHandled'));
    }
    setAdding(false);
  };

  /** "Pick the rest for me": the best mix of the list, up to the first 25. */
  const handlePickRest = async () => {
    const missing = Math.min(firstGoal - firstPicked, room.left ?? Infinity);
    const rest = pickTheRest(pickable, missing);
    if (rest.length === 0) return;
    const engines = await askFirst(rest.length);
    if (!engines) return;
    track('first_prompts_picked_for_me', { count: rest.length });
    await trackIds(
      rest.map((s) => s.id),
      engines,
      false,
      true,
    );
  };

  const handleAccept = async (s: PromptSuggestion) => {
    // The platforms first (owner, 2026-12-23): nothing starts until picked.
    if (trialFull) {
      setPlansOpen(true);
      return;
    }
    const engines = await askFirst(1);
    if (!engines) return;
    setPendingId(s.id);
    startTransition(async () => {
      try {
        const edited = editedTexts[s.id];
        const result =
          edited === undefined
            ? await acceptSuggestion(s.id, engines)
            : await acceptSuggestion(s.id, { ...engines, text: edited });
        if ('error' in result) {
          if (isNoTopics(result)) topicFirst.show();
          else toast.error(serverError(result, result.error));
          return;
        }
        addedFromList.current = true;
        setSuggestions((prev) => prev.filter((x) => x.id !== s.id));
        onAccepted?.();
        room.reload();
        if (!result.waiting) countAdded(1);
        if (!showWaiting('suggestion', 0, result.waiting ? 1 : 0)) {
          toast.success(
            t('addOneDone'),
            pickingFirst ? { description: t('firstPrompts.asking') } : undefined,
          );
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t('addOneFailed'));
      } finally {
        setPendingId(null);
      }
    });
  };

  const handleDismiss = (s: PromptSuggestion) => {
    setPendingId(s.id);
    setSuggestions((prev) => prev.filter((x) => x.id !== s.id));
    dismissSuggestion(s.id)
      .catch(() => {
        // Roll back on failure
        setSuggestions((prev) => [...prev, s]);
        toast.error(t('dismissFailed'));
      })
      .finally(() => setPendingId(null));
  };
  useEffect(() => {
    rowActions.current = {
      accept: (s) => guard(() => handleAccept(s), { action: tActions('addPrompts') })(),
      dismiss: (s) => guard(() => handleDismiss(s), { action: tActions('dismissSuggestions') })(),
    };
  });

  const onTopics = newTopics?.view === 'topics';

  // Find New Prompts' last choices, above its button. The rules' window
  // closes the menu, which comes back after it.
  const findCount = (
    <>
      <FindCount
        counts={SUGGESTION_COUNTS}
        count={count}
        max={countMax}
        onCount={(n) => setListCount(n as SuggestionCount)}
      />
      <WritingLimitLine asked={count} className="mx-1.5 mb-2" />
      <PromptRulesLine
        brandId={brandId}
        className="mx-1.5 mb-2"
        onEdit={() => {
          setFindOpen(false);
          setRulesOpen(true);
        }}
      />
    </>
  );

  return (
    <WritingLimitProvider value={writing}>
      {/* overflow-visible: the first prompts' bar sticks to the page's foot. */}
      <Card id="prompt-opportunities" className="overflow-visible">
        <CardHeader className="pb-3">
          {/* Title and the switch, what feeds them at the right; under them one
            line on what the view is for, and the search (owner, 27 Dec 2026). */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <CardTitle className="text-base font-semibold">{t('title')}</CardTitle>
            {newTopics ? (
              <div
                role="group"
                aria-label={t('views.label')}
                data-slot="suggestions-views"
                className="inline-flex h-8 rounded-lg border bg-transparent p-0.5 dark:bg-muted/40"
              >
                {(
                  [
                    ['prompts', loaded ? suggestions.length : null],
                    ['topics', newTopics.count],
                  ] as const
                ).map(([id, n]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={newTopics.view === id}
                    data-view={id}
                    onClick={() => newTopics.onChange(id)}
                    className={cn(
                      'flex items-center gap-1.5 rounded-md px-3 text-xs whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                      newTopics.view === id ? `${SEGMENT_ON} font-medium` : SEGMENT_OFF,
                    )}
                  >
                    {t(`views.${id}`)}
                    {id === 'prompts' && loading ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      n !== null && n > 0 && <span className="tabular-nums opacity-70">{n}</span>
                    )}
                  </button>
                ))}
              </div>
            ) : loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
            ) : (
              loaded &&
              suggestions.length > 0 && (
                <Badge variant="secondary" className="text-xs tabular-nums">
                  {suggestions.length}
                </Badge>
              )
            )}
            {sources && <div className="ms-auto">{sources}</div>}
          </div>
          <div className="mt-1 flex min-h-8 flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-xs text-muted-foreground" data-slot="suggestions-purpose">
                {onTopics
                  ? t('views.topicsHint')
                  : canManage && !lockedPreview
                    ? `${t('views.promptsHint')} ${t('views.promptsAdd')}`
                    : t('views.promptsHint')}
              </p>
              {lockedPreview && !onTopics && (
                // The limit said before anything is clicked (#3810).
                <p className="text-xs" data-slot="suggestions-plan-full">
                  <span className="text-muted-foreground">
                    {tLocked('tracked', { max: lockedPreview.maxPrompts })}
                  </span>
                  {' · '}
                  <span className="font-medium text-amber-700 dark:text-amber-300">
                    {tLocked('noneLeft')}
                  </span>
                </p>
              )}
            </div>
            {!onTopics && loaded && suggestions.length > 0 && (
              // A small search button that opens the field (owner, 22 Dec 2026).
              <div data-slot="suggestions-search">
                <CollapsedSearch
                  label={tCommon('searchPromptsLabel')}
                  closeLabel={tCommon('closeSearch')}
                  placeholder={tCommon('searchPrompts')}
                  value={search}
                  onChange={setSearch}
                />
              </div>
            )}
          </div>
          {!onTopics && loaded && suggestions.length > 0 && (
            // What narrows the list on the left, the language beside the
            // sources; what writes or acts on it at the right.
            <div data-slot="suggestions-toolbar" className="mt-3 flex flex-wrap items-center gap-2">
              <Select
                value={sourceFilter}
                onValueChange={(v) => setSourceFilter((v as SourceFilter) ?? 'all')}
              >
                <SelectTrigger className="h-8 w-44 text-xs" aria-label={t('source')}>
                  <Filter className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                  <SelectValue placeholder={t('filters.all')}>
                    {(value) => filterLabel((value as SourceFilter) ?? 'all')}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {filters.map((key) => (
                    <SelectItem key={key} value={key}>
                      {filterLabel(key)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {languagePicker}

              {showStageFilter && (
                <Select
                  value={stageFilter}
                  onValueChange={(v) => setStageFilter((v as FunnelStage | 'all') ?? 'all')}
                >
                  <SelectTrigger
                    className="h-8 w-44 text-xs"
                    aria-label={tFunnel('filter')}
                    data-slot="suggestion-stage-filter"
                  >
                    <SelectValue placeholder={tStage('filterAll')}>
                      {(value) =>
                        !value || value === 'all'
                          ? tStage('filterAll')
                          : stageName(value as FunnelStage)
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">
                      {tStage('filterAll')}
                      <span className="ms-auto ps-3 text-muted-foreground tabular-nums">
                        {suggestions.length}
                      </span>
                    </SelectItem>
                    {FUNNEL_STAGES.map((stage) => (
                      <SelectItem key={stage} value={stage}>
                        {stageName(stage)}
                        <span className="ms-auto ps-3 text-muted-foreground tabular-nums">
                          {stageCounts[stage]}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              {/* Two groups that wrap as wholes, so a narrow card shows the
                finders on one line and Track All / Clear All on the next,
                never one button alone (owner, 24 Dec 2026). */}
              <div className="ms-auto flex flex-wrap items-center gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {canUseHub && (
                    <Button
                      onClick={guard(() => setHubOpen(true), {
                        action: tActions('suggestPrompts'),
                      })}
                      size="sm"
                      variant="outline"
                      className="gap-2"
                    >
                      <Building2 className="h-3.5 w-3.5" />
                      {t('businessHub.button')}
                    </Button>
                  )}

                  {canManage && isLocked && (
                    // A read-only workspace gets the upgrade dialog, not the menu.
                    <Button
                      onClick={guard(handleRefresh, { action: tActions('suggestPrompts') })}
                      size="sm"
                      className="gap-2"
                      title={t('newSuggestionsTitle')}
                      data-action="suggestions.findPrompts"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      {t('newSuggestions')}
                      <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                    </Button>
                  )}
                  {canManage && !isLocked && (
                    // Find New Prompts (owner, 11 Dec 2026): a click asks how many
                    // prompts, where from and which ones, Mixed first (a third of
                    // each stage, each suggestion tagged with its stage). Topics,
                    // pages or products and the person's own keywords open their
                    // windows from its top (owner, 2026-12-27).
                    <DropdownMenu
                      open={findOpen}
                      onOpenChange={(open) => {
                        setFindOpen(open);
                        if (open) {
                          readSourceCounts();
                          writing.refresh();
                        }
                      }}
                    >
                      <DropdownMenuTrigger
                        disabled={refreshing}
                        render={
                          <Button
                            size="sm"
                            className="gap-2"
                            title={t('newSuggestionsTitle')}
                            data-action="suggestions.findPrompts"
                          />
                        }
                      >
                        {refreshing ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        {refreshing ? t('generatingSuggestions') : t('newSuggestions')}
                        <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        align="end"
                        className="w-96"
                        data-slot="find-prompts-menu"
                      >
                        <FindStart
                          picks={catalogReady ? 'products' : 'pages'}
                          picked={listSource === 'picked'}
                          pickedCount={pickedCount}
                          onData={() => setListSource((prev) => (prev === 'picked' ? 'all' : prev))}
                          onTopics={guard(() => setByTopicOpen(true), {
                            action: tActions('generatePrompts'),
                          })}
                          onPicks={guard(() => setPicking(true), {
                            action: tActions('suggestPrompts'),
                          })}
                          onKeywords={() => openKeywords(null)}
                        />
                        <DropdownMenuSeparator />
                        <DropdownMenuGroup data-slot="find-prompts-source">
                          <DropdownMenuLabel className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            {t('from.label')}
                            <InfoTip label={t('from.aboutLabel')} text={sourceAbout} />
                          </DropdownMenuLabel>
                          {(catalogReady ? (['all', 'catalog'] as const) : (['all'] as const)).map(
                            (value) => (
                              <DropdownMenuItem
                                key={value}
                                data-source={value}
                                className="py-1.5"
                                // Picking where from leaves the menu open, for the stage.
                                closeOnClick={false}
                                onClick={() => setListSource(value)}
                              >
                                {value === 'all' ? (
                                  <Layers className="h-3.5 w-3.5" />
                                ) : (
                                  <ShoppingBag className="h-3.5 w-3.5" />
                                )}
                                <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
                                  {t(`from.${value}`)}
                                </span>
                                {listSource === value && <Check className="h-3.5 w-3.5" />}
                              </DropdownMenuItem>
                            ),
                          )}
                          {DATA_SOURCES.map((source) => {
                            const state = dataSourceState(source);
                            const Icon = DATA_SOURCE_ICONS[source];
                            const name = (
                              <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] font-medium">
                                <span className="truncate">{t(`from.${source}`)}</span>
                                {/* Gaps are the new source (owner, 2026-12-27). */}
                                {source === 'gap' && (
                                  <Badge
                                    variant="outline"
                                    className={cn('h-4 px-1 text-[10.5px]', LABEL_TONE.gap)}
                                  >
                                    {t('from.new')}
                                  </Badge>
                                )}
                              </span>
                            );
                            if (state !== 'ready') {
                              // Not offered, with why behind the (i): a menu item
                              // that can't be picked can't show its tip either.
                              return (
                                <div
                                  key={source}
                                  data-source={source}
                                  aria-disabled="true"
                                  className="flex items-center gap-1.5 rounded-md px-1.5 py-1.5 text-sm"
                                >
                                  <span className="flex min-w-0 flex-1 items-center gap-1.5 opacity-50">
                                    <Icon
                                      className={cn('h-3.5 w-3.5', DATA_SOURCE_ICON_TONE[source])}
                                    />
                                    {name}
                                  </span>
                                  <span className="text-xs text-muted-foreground">
                                    {t(
                                      state === 'notConnected'
                                        ? 'from.notConnected'
                                        : 'from.noneYet',
                                    )}
                                  </span>
                                  <InfoTip
                                    label={t(`from.${source}`)}
                                    text={
                                      state === 'notConnected'
                                        ? t(`from.whyNotConnected.${source as 'gsc' | 'ga'}`)
                                        : t(`from.whyNone.${source}`)
                                    }
                                  />
                                </div>
                              );
                            }
                            const n = dataSourceCount(sourceCounts, source);
                            return (
                              <DropdownMenuItem
                                key={source}
                                data-source={source}
                                className="py-1.5"
                                closeOnClick={false}
                                onClick={() => setListSource(source)}
                              >
                                <Icon
                                  className={cn('h-3.5 w-3.5', DATA_SOURCE_ICON_TONE[source])}
                                />
                                {name}
                                {n === null && sourceCounts?.pending.includes(source) && (
                                  <span
                                    aria-hidden
                                    data-slot="source-counting"
                                    className="ms-auto h-3 w-16 animate-pulse rounded bg-muted motion-reduce:animate-none"
                                  />
                                )}
                                {n !== null && (
                                  <span className="ms-auto whitespace-nowrap ps-2 text-xs tabular-nums text-muted-foreground">
                                    {t(`from.counts.${source}`, { count: n })}
                                  </span>
                                )}
                                {listSource === source && <Check className="h-3.5 w-3.5" />}
                              </DropdownMenuItem>
                            );
                          })}
                          <DataSetsSource
                            dataSets={sourceCounts?.dataSets ?? null}
                            industry={industry}
                            picked={listSource === 'data_set'}
                            onPick={() => setListSource('data_set')}
                            onIndustry={setPickedIndustry}
                          />
                        </DropdownMenuGroup>
                        {listSource === 'fanout' ? (
                          // ChatGPT's searches come in as it ran them: no AI, so
                          // no stage to write them for (owner, 2026-12-24).
                          <DropdownMenuGroup data-slot="find-prompts-fanout">
                            <DropdownMenuSeparator />
                            {findCount}
                            <DropdownMenuLabel className="flex items-center justify-between gap-2">
                              {t('from.fanoutTitle')}
                              <InfoTip
                                label={t('from.fanoutAboutLabel')}
                                text={t('from.fanoutAbout')}
                              />
                            </DropdownMenuLabel>
                            <DropdownMenuItem
                              data-action="suggestions.fanoutAsSearched"
                              className="items-start py-1.5"
                              onClick={guard(() => void runRefresh(false), {
                                action: tActions('suggestPrompts'),
                              })}
                            >
                              <span className="grid min-w-0 gap-0.5">
                                <span className="flex items-center gap-2 text-[13px] font-medium">
                                  {t('from.asSearched')}
                                  <Badge variant="secondary" className="text-[11px] font-medium">
                                    {tStage('recommended')}
                                  </Badge>
                                </span>
                                <span className="text-xs text-muted-foreground">
                                  {t('from.asSearchedHint')}
                                </span>
                              </span>
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <p className="px-2 py-1.5 text-xs text-muted-foreground">
                              {t('from.fanoutSkips')}
                            </p>
                          </DropdownMenuGroup>
                        ) : (
                          <FindStage
                            stage={listStage}
                            onStage={setListStage}
                            count={findCount}
                            onFind={guard(
                              () => {
                                // A brand whose industry has no set picks one first.
                                if (listSource === 'data_set' && !industry) {
                                  toast.error(t('from.pickIndustry'));
                                } else void runRefresh(false, listStage);
                              },
                              { action: tActions('suggestPrompts') },
                            )}
                          />
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {canManage && !lockedPreview && (
                    <Button
                      onClick={guard(() => askToTrack(visible.map((s) => s.id)), {
                        action: tActions('addPrompts'),
                      })}
                      disabled={adding || clearing || visible.length === 0}
                      size="sm"
                      variant="outline"
                      className="gap-2"
                      title={t('addAllTitle')}
                    >
                      {adding ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ListPlus className="h-3.5 w-3.5" />
                      )}
                      {adding ? t('addingAll') : t('addAll')}
                    </Button>
                  )}

                  {canDismiss && (
                    <Button
                      onClick={guard(() => setConfirmClear(true), {
                        action: tActions('dismissSuggestions'),
                      })}
                      disabled={clearing || adding || visible.length === 0}
                      size="sm"
                      variant="outline"
                      className="gap-2 text-muted-foreground"
                      title={t('clearAllTitle')}
                    >
                      {clearing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                      {t('clearAll')}
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}
        </CardHeader>
        <Dialog open={confirmAdd} onOpenChange={setConfirmAdd}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('addAllConfirm.title', { count: toTrack.length })}</DialogTitle>
              <DialogDescription>{t('addAllConfirm.body')}</DialogDescription>
            </DialogHeader>
            <PlatformChips
              label={t('addAllConfirm.platforms')}
              choices={engineChoices}
              picked={engines}
              onChange={setEngines}
            />
            <PromptRoomLine count={toTrack.length} left={room.left} className="text-sm" />
            <DialogFooter>
              <Button variant="outline" onClick={() => setConfirmAdd(false)}>
                {t('addAllConfirm.cancel')}
              </Button>
              <AddChoice
                onAdd={(choice) => void handleAddAll(choice)}
                disabled={engines.length === 0}
              />
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <Dialog open={confirmClear} onOpenChange={setConfirmClear}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('clearAllConfirm.title')}</DialogTitle>
              <DialogDescription>
                {t('clearAllConfirm.body', { count: visible.length })}
              </DialogDescription>
            </DialogHeader>
            {measuredToClear > 0 && (
              <p className="text-sm text-muted-foreground">
                {t('clearAllConfirm.measured', { count: measuredToClear })}
              </p>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setConfirmClear(false)}>
                {t('clearAllConfirm.cancel')}
              </Button>
              <Button onClick={() => void handleClearAll()}>{t('clearAllConfirm.confirm')}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        {onTopics && <CardContent>{newTopics.content}</CardContent>}
        {/* Kept in place under New topics, so its filters, ticks and open
          windows are there on the way back. */}
        <CardContent className={cn(onTopics && 'hidden')}>
          <GenerateByTopic
            brandId={brandId}
            open={byTopicOpen}
            onOpenChange={setByTopicOpen}
            roomLeft={room.left}
            onAdded={() => {
              onAccepted?.();
              room.reload();
            }}
            onKept={handleKept}
            onAddTopic={onAddTopic}
            onNoTopics={topicFirst.show}
          />
          <KeywordImportDialog
            brandId={brandId}
            language={language === brandLanguage ? undefined : language}
            importId={importId}
            open={importOpen}
            onOpenChange={setImportOpen}
            onStarted={() => setImportStarted((n) => n + 1)}
          />
          <KeywordImportCard
            brandId={brandId}
            reloadKey={importStarted}
            canManage={canManage}
            onWritten={() => void load({ quiet: true })}
            onReview={setReviewing}
            onGroups={(id) => openKeywords(id)}
            onList={() => openKeywords(null)}
          />
          {/* A store's focus categories and the next in turn (scale PR 24). */}
          <CatalogFocus brandId={brandId} canManage={canManage} />
          {limitNote && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-900/50 dark:bg-amber-950/30"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-500" />
              <div className="min-w-0 flex-1 space-y-2.5 text-sm">
                <div>
                  <p className="font-medium text-amber-900 dark:text-amber-200">
                    {waitingTitle(tWaiting, limitNote.added, limitNote.waiting)}
                  </p>
                  <p className="text-amber-800/80 dark:text-amber-300/80">
                    {tWaiting('body', { count: limitNote.waiting })}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href="/dashboard/prompts/tracked"
                    className={buttonVariants({ variant: 'outline', size: 'sm' })}
                  >
                    {t('openTracked')}
                  </Link>
                  {limitActions}
                </div>
              </div>
              <Button
                size="icon"
                variant="ghost"
                className="-my-1 h-7 w-7 shrink-0 text-amber-800/80 dark:text-amber-300/80"
                onClick={() => setLimitNote(null)}
                aria-label={t('closeLimitNote')}
                title={t('closeLimitNote')}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}
          {loaded && !loading && !error && notice && (
            <div
              className={cn(
                'mb-4 flex flex-col gap-3 rounded-lg border px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between',
                notice.kind === 'ready' ? 'border-primary/30 bg-primary/5' : 'bg-muted/30',
              )}
            >
              <div className="flex items-start gap-2.5">
                {notice.kind === 'ready' ? (
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                ) : (
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                )}
                <p className={notice.kind === 'ready' ? '' : 'text-muted-foreground'}>
                  {notice.kind === 'ready'
                    ? t('notice.ready', { names: joinNames(notice.names, t) })
                    : t('notice.waiting', { names: joinNames(notice.names, t) })}
                </p>
              </div>
              {notice.kind === 'ready' && canManage && (
                <Button
                  onClick={guard(handleRefresh, { action: tActions('suggestPrompts') })}
                  disabled={refreshing}
                  size="sm"
                  className="shrink-0 gap-2"
                >
                  {refreshing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  {refreshing ? t('generatingSuggestions') : t('generateNew')}
                </Button>
              )}
            </div>
          )}
          {loaded && !loading && !error && catalogLine && (
            <div
              data-slot="catalog-line"
              className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground"
            >
              <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 flex-1">
                {catalogLine === 'some'
                  ? t('catalogLine.some', { count: catalogInList })
                  : t('catalogLine.next')}
              </span>
              {catalogLine === 'some' && sourceFilter !== 'shopping' && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => setSourceFilter('shopping')}
                >
                  {t('catalogLine.show')}
                </Button>
              )}
              {catalogLine === 'next' && canManage && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={refreshing}
                  onClick={guard(handleRefresh, { action: tActions('suggestPrompts') })}
                >
                  {t('catalogLine.find')}
                </Button>
              )}
            </div>
          )}
          {!onTopics && !reviewing && loaded && pickingFirst && onAddList && (
            <OwnListStrip goal={firstGoal} onAdd={onAddList} />
          )}
          {reviewing ? (
            <KeywordImportReview
              importId={reviewing}
              suggestions={suggestions}
              roomLeft={room.left}
              tracking={adding}
              canManage={canManage}
              onTrack={askToTrack}
              onClose={() => setReviewing(null)}
            />
          ) : loading ? (
            <div className="flex items-center justify-center py-10">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : error ? (
            <SuggestionsLoadError failure={error} onRetry={load} />
          ) : suggestions.length === 0 && refreshing && !everGenerated ? (
            <FirstListWriting />
          ) : suggestions.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <Sparkles className="h-8 w-8 text-muted-foreground/40 mb-2" />
              <p className="text-sm font-medium mb-1">{t('emptyTitle')}</p>
              {canManage ? (
                <>
                  <p className="text-xs text-muted-foreground mb-3 max-w-sm text-balance">
                    {t('emptyBody')}
                  </p>
                  {languagePicker && <div className="mb-3">{languagePicker}</div>}
                  <Button
                    onClick={guard(handleRefresh, { action: tActions('suggestPrompts') })}
                    disabled={refreshing}
                    size="sm"
                    className="gap-2"
                  >
                    {refreshing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    {t('generate')}
                  </Button>
                  <Button
                    onClick={guard(() => setByTopicOpen(true), {
                      action: tActions('generatePrompts'),
                    })}
                    size="sm"
                    variant="outline"
                    className="mt-2 gap-2"
                    title={t('byTopic.buttonTitle')}
                  >
                    <Tags className="h-3.5 w-3.5" />
                    {t('byTopic.emptyButton')}
                  </Button>
                  <Button
                    onClick={() => openKeywords(null)}
                    size="sm"
                    variant="outline"
                    className="mt-2 gap-2"
                    data-action="suggestions.openKeywords"
                  >
                    <FileUp className="h-3.5 w-3.5" />
                    {t('keywordImport.emptyButton')}
                  </Button>
                  {canUseHub && (
                    <Button
                      onClick={guard(() => setHubOpen(true), {
                        action: tActions('suggestPrompts'),
                      })}
                      size="sm"
                      variant="outline"
                      className="mt-2 gap-2"
                    >
                      <Building2 className="h-3.5 w-3.5" />
                      {t('businessHub.button')}
                    </Button>
                  )}
                </>
              ) : (
                <p className="text-xs text-muted-foreground max-w-sm">
                  {tManagers('suggestPrompts')}
                </p>
              )}
            </div>
          ) : (
            // The rows scroll inside the card, under their headings, so the
            // title, search and toolbar above stay in view down a long list, as
            // Tracked Prompts' do (owner, 11 Dec 2026).
            <>
              <div
                ref={rowsScroll}
                data-slot="suggestions-scroll"
                className="@container max-h-[calc(100dvh-12rem)] space-y-2 overflow-auto"
              >
                {/* Column headings, so the source column reads as a column rather
                than as loose badges beside the text. They follow the card's
                own width, not the window's: with the sidebar and Chat open the
                card is narrow and the row stacks instead (owner, 24 Dec 2026). */}
                <div className="sticky top-0 z-10 hidden gap-3 bg-card px-3 py-1 text-xs text-muted-foreground @3xl:grid @3xl:grid-cols-[2.25rem_minmax(0,1fr)_18rem_5rem]">
                  <span />
                  <span>{tCommon('prompt')}</span>
                  <span>{t('source')}</span>
                  <span />
                </div>

                {visible.length === 0 && lockedRows.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">{t('noMatch')}</p>
                ) : (
                  <ul className="space-y-2">
                    {visible.slice(pager.start, pager.end).map((s, i) => {
                      const index = pager.start + i;
                      const batch = batchFor(index);
                      return (
                        <Fragment key={s.id}>
                          {batch && (
                            // A heading for each list once the tab holds more than
                            // one: the newest on top (owner, 2026-12-22).
                            <li
                              data-slot="suggestion-batch"
                              className="flex items-center gap-2 pt-2 text-xs text-muted-foreground first:pt-0"
                            >
                              <span className="font-medium text-foreground">
                                {t(batch.newest ? 'batch.newest' : 'batch.earlier', {
                                  when: formatBatch.dateTime(new Date(batch.at), {
                                    dateStyle: 'medium',
                                    timeStyle: 'short',
                                  }),
                                })}
                              </span>
                              <Badge variant="secondary" className="tabular-nums">
                                {batch.count}
                              </Badge>
                              <span aria-hidden className="h-px flex-1 bg-border" />
                            </li>
                          )}
                          <SuggestionRow
                            suggestion={s}
                            number={index + 1}
                            text={textOf(s)}
                            edited={editedTexts[s.id] !== undefined}
                            busy={pendingId === s.id}
                            canManage={canManage}
                            canDismiss={canDismiss}
                            lockedAt={lockedPreview ? lockedPreview.maxPrompts : null}
                            planFull={room.left === 0 && !trialFull}
                            onPlans={plansAtLimit ? openPlans : undefined}
                            onText={keepText}
                            onAccept={acceptRow}
                            onDismiss={dismissRow}
                          />
                        </Fragment>
                      );
                    })}
                  </ul>
                )}
                {lockedPreview && lockedRows.length > 0 && pager.page === pager.totalPages - 1 && (
                  <LockedSuggestions
                    brandId={brandId}
                    rows={lockedRows}
                    from={visible.length + 1}
                    preview={lockedPreview}
                    upgrade={upgradeButton}
                  />
                )}
              </div>
              <TablePager
                page={pager.page}
                totalPages={pager.totalPages}
                total={visible.length}
                start={pager.start}
                end={pager.end}
                onPage={goToPage}
                pageSize={pageSize}
                onPageSize={setPageSize}
              />
            </>
          )}
          {!onTopics && loaded && countsFirst && (
            <FirstPromptsBar
              key={brandId}
              brandId={brandId}
              picked={firstPicked}
              goal={firstGoal}
              platforms={
                firstEngines
                  ? [...PROMPT_SCRAPERS, ...ALL_MODELS]
                      .filter((e) =>
                        [...firstEngines.platforms, ...firstEngines.models].includes(e.id),
                      )
                      .map((e) => e.label)
                  : []
              }
              busy={adding}
              onPlatforms={async () => {
                const next = await askPlatforms(1, { keep: true });
                if (next) setFirstEngines(next);
              }}
              onPickRest={
                pickable.length > 0
                  ? guard(() => void handlePickRest(), { action: tActions('addPrompts') })
                  : null
              }
            />
          )}
          {plansAtLimit && (
            <TrialPlansDialog
              open={plansOpen}
              onOpenChange={setPlansOpen}
              max={room.max ?? lockedPreview?.maxPrompts ?? firstGoal}
            />
          )}
          {topicFirst.dialog}
          {!onTopics && loaded && suggestions.length > 0 && room.read && (
            <FirstListWelcome
              brandId={brandId}
              count={suggestions.length}
              room={room.left}
              platforms={visibleScrapers.map((e) => e.label)}
            />
          )}
          {rulesOpen && (
            <PromptRulesDialog
              brandId={brandId}
              onClose={() => {
                setRulesOpen(false);
                setFindOpen(true);
              }}
            />
          )}
          {picking && (
            <SuggestionPicksDialog
              brandId={brandId}
              tabs={pickTabs}
              initial={picks}
              onCancel={() => setPicking(false)}
              onFind={(picked) => {
                setPicking(false);
                setPicks(picked);
                setListSource('picked');
                void runRefresh(false, 'balanced', suggestionFrom('picked', picked));
              }}
            />
          )}
          {canUseHub && (
            <BusinessHubTopicsDialog
              brandId={brandId}
              open={hubOpen}
              onOpenChange={setHubOpen}
              onAdded={handleHubAdded}
              onNoTopics={topicFirst.show}
            />
          )}
        </CardContent>
      </Card>
      {writingPlans}
    </WritingLimitProvider>
  );
}
