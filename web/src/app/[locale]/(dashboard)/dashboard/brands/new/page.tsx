'use client';

import { useState, useEffect, useRef } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useRouter } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';
import { createBrand, markBrandAsEcommerce, updateBrand } from '@/lib/actions/brand';
import { getPitchRoom, type PitchRoom } from '@/lib/actions/pitch-projects';
import { PITCH_DAYS, PITCH_GRACE_DAYS, PITCH_PROMPT_CAP } from '@/lib/pitch-projects';
import { viewerTimeZone } from '@/lib/time-zone';
import { TopicAccordion } from '@/components/onboarding/topic-accordion';
import {
  CopiedFrom,
  CopiedMarkets,
  hasPart,
  SetupCopyBox,
  SetupCopySummary,
} from '@/components/onboarding/setup-copy';
import { InfoTip } from '@/components/settings/info-tip';
import { EcommerceNote } from '@/components/onboarding/ecommerce-note';
import { PromptStagesLine } from '@/components/onboarding/prompt-stages-line';
import { syncDomains } from '@/lib/actions/brand-domain';
import { createTopics } from '@/lib/actions/topic';
import { getPromptCapacity, savePromptSet } from '@/lib/actions/prompt';
import { addCompetitor } from '@/lib/actions/competitor';
import { addFeedSource } from '@/lib/actions/catalog';
import { syncCatalogSource } from '@/lib/catalog-client';
import { applyBrandSetup, getBrandSetup } from '@/lib/actions/brand-setup-copy';
import {
  addCompetitorChoice,
  bringCompetitors,
  mergeCompetitorSuggestions,
  type CompetitorChoice,
} from '@/lib/competitor-list';
import {
  brandRenamer,
  copiedCompetitors,
  copiedPromptGroups,
  copiedRegions,
  copiedTopics,
  DEFAULT_SETUP_PARTS,
  inOneCountry,
  pickFitting,
  promptsFitting,
  type BrandSetup,
  type SetupPart,
  type SetupParts,
} from '@/lib/setup-copy';
import { triggerTrackingCheck } from '@/lib/actions/tracking';
import { openWeekStep } from '@/lib/onboarding/first-week-place';
import { bootstrapBrandVolumes } from '@/lib/actions/volumes';
import { usePlanContext } from '@/components/providers/plan-provider';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { trackSavedWaiting } from '@/components/prompts/waiting-for-spot';
import {
  SETUP_TOPICS_MAX,
  addTopicChoice,
  clearPicks,
  keepTopicPrompts,
  pickedCount,
  promptRoom,
  sameTopics,
  tipLimit,
  topicsWithoutPrompts,
  pickOrigin,
  type PromptPick,
  type TopicPromptPicks,
  type WrittenTopicPrompts,
} from '@/lib/onboarding-prompt-picks';
import { getFaviconUrl } from '@/lib/favicon';
import { useTargetMarket } from '@/hooks/use-target-market';
import { frictionFlow } from '@/lib/friction-events';
import { useBrandStore } from '@/stores/use-brand-store';
import { US_STATES, US_STATE_ITEMS } from '@/config/prompt-options';
import { countryOptions, languageOptions } from '@/lib/market-options';
import { SearchSelect } from '@/components/dashboard/search-select';
import { ALL_MODELS, ALL_SCRAPERS } from '@/config/prompt-options';
import { withJobId } from '@/config/home';
import { getPlan, toPlanId, type PlanId } from '@/config/plans';
import type { Brand } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import { useCaughtErrorText, useServerErrorText } from '@/hooks/use-server-error';
import { ArrowLeft, Check, Globe, Loader2, Plus, Presentation, Sparkles, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SetupSteps, type SetupStepName } from '@/components/onboarding/setup-steps';
import {
  BRAND_SETUP_LIMITS,
  detectSiteType,
  setupSiteType,
  suggestTopics,
  generatePromptsFromTopics,
  suggestCompetitors,
} from '@/lib/ai-brand-setup';

// ── Step indicator ─────────────────────────────────────────────────────────────

/**
 * Where Add Brand is, at the top: the same line as the first brand's setup
 * (owner, 29 Dec 2026). An online store's product
 * feed is a fifth step.
 */
function StepTabs({ current, feed }: { current: number; feed: boolean }) {
  const steps: SetupStepName[] = ['brand', 'topics', 'prompts', 'competitors'];
  if (feed) steps.push('feed');
  return <SetupSteps current={current} steps={steps} />;
}

// ── Brand header (Steps 3-6) ───────────────────────────────────────────────────

function BrandHeader({ name, domain }: { name: string; domain: string }) {
  return (
    <div className="flex items-center gap-2.5 mb-8">
      {domain && (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img src={getFaviconUrl(domain, 32)} alt="" className="h-6 w-6 rounded" />
      )}
      <span className="text-sm font-medium">{name}</span>
      {domain && <span className="text-sm text-muted-foreground">{domain}</span>}
    </div>
  );
}

// ── Constants ─────────────────────────────────────────────────────────────────

// Keys under brands.new, resolved when the loading effect runs.
const TOPIC_LOADING_MESSAGES = [
  'loading.topics.researching',
  'loading.topics.industry',
  'loading.topics.themes',
  'loading.topics.audience',
  'loading.topics.competitive',
  'loading.topics.almost',
] as const;

const COMPETITOR_LOADING_MESSAGES = [
  'loading.competitors.searching',
  'loading.competitors.market',
  'loading.competitors.players',
  'loading.competitors.verifying',
  'loading.competitors.finalizing',
] as const;

/**
 * The market is asked on the first step (owner, 23 Dec 2026), so there is no
 * step 2: the others keep their numbers (3 topics, 4 prompts, 5 competitors,
 * 6 an online store's product feed). People see 4 steps, or 5 with the feed.
 */
const FEED_STEP = 6;
/** The position the step tabs show for a step number. */
const stepPosition = (step: number) => (step === 1 ? 1 : step - 1);

/** brand_add: from this page's first step to Finish. */
const BRAND_ADD = frictionFlow('brand_add');

// ── Main page ──────────────────────────────────────────────────────────────────

export default function NewBrandPage() {
  const router = useRouter();
  const { brands, addBrand, setActiveBrand, updateBrand: updateBrandInStore } = useBrandStore();
  // A read-only workspace (plan not active), also when this page is opened
  // directly: the brand isn't created, the upgrade dialog opens instead.
  const { guard } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  // Prompts past the plan's limit are saved waiting for a spot, not held back.
  const tWaiting = useTranslations('prompts.waiting');
  const t = useTranslations('brands.new');
  const tCopy = useTranslations('brands.new.copy');
  const format = useFormatter();
  const tMarket = useTranslations('marketPicker');
  const locale = useLocale();
  const serverError = useServerErrorText();
  const caughtError = useCaughtErrorText();
  const tPrompts = useTranslations('onboarding.prompts');
  const tCatalog = useTranslations('settings.catalog');
  // The state picker's own "no state" choice, ahead of the states themselves.
  const stateItems = [{ value: 'nationwide', label: t('step2.nationwide') }, ...US_STATE_ITEMS];

  const [step, setStep] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  // A pitch project (00677), from the brand switcher's New pitch project: the
  // same steps, for a prospect, outside the plan's brands and prompts.
  // (No search params outside the app router, as in the page's tests.)
  const isPitch = useSearchParams()?.get('pitch') === '1';
  const tPitch = useTranslations('pitchProjects');
  const [pitchRoom, setPitchRoom] = useState<PitchRoom | null>(null);
  // Why the server refused the pitch for this website, under the field.
  const [pitchRefused, setPitchRefused] = useState<string | null>(null);
  useEffect(() => {
    if (!isPitch) return;
    getPitchRoom()
      .then(setPitchRoom)
      .catch(() => setPitchRoom(null));
  }, [isPitch]);
  useEffect(() => BRAND_ADD.started(), []);
  // Each step from its top: the page keeps the scroll of the one before it.
  useEffect(() => {
    document.querySelector('main[data-slot="dashboard-main"]')?.scrollTo?.({ top: 0 });
  }, [step]);

  // Step 1: the brand and its market
  const [brandName, setBrandName] = useState('');
  const [website, setWebsite] = useState('');
  const [description, setDescription] = useState('');
  const { region, language, pickRegion, pickLanguage } = useTargetMarket(
    website,
    step === 1 && !isLoading,
  );
  const [usState, setUsState] = useState('');

  // Step 1, optional: another brand's setup to start from (#4239).
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [setup, setSetup] = useState<BrandSetup | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const [copyParts, setCopyParts] = useState<SetupParts>(DEFAULT_SETUP_PARTS);
  const readingSetup = useRef<string | null>(null);
  // What the steps were last filled in from, so Back → Continue keeps the
  // person's own ticks unless the choice changed.
  const filledFrom = useRef<string | null>(null);

  // Intermediate state
  const [createdBrand, setCreatedBrand] = useState<Brand | null>(null);
  const [currentPlanId, setCurrentPlanId] = useState<PlanId>('starter');

  // Step 3
  const [suggestedTopics, setSuggestedTopics] = useState<string[]>([]);
  const [selectedTopics, setSelectedTopics] = useState<Set<string>>(new Set());
  const [customTopic, setCustomTopic] = useState('');
  const [loadingTopics, setLoadingTopics] = useState(false);
  const [topicSuggestError, setTopicSuggestError] = useState(false);
  const [topicLoadingMsg, setTopicLoadingMsg] = useState('');
  const topicMsgIdx = useRef(0);

  useEffect(() => {
    if (!loadingTopics) {
      topicMsgIdx.current = 0;
      return;
    }
    setTopicLoadingMsg(t(TOPIC_LOADING_MESSAGES[0]));
    topicMsgIdx.current = 0;

    const interval = setInterval(() => {
      topicMsgIdx.current = (topicMsgIdx.current + 1) % TOPIC_LOADING_MESSAGES.length;
      setTopicLoadingMsg(t(TOPIC_LOADING_MESSAGES[topicMsgIdx.current]));
    }, 2500);

    return () => clearInterval(interval);
  }, [loadingTopics, t]);

  // Step 4
  const [topicPrompts, setTopicPrompts] = useState<TopicPromptPicks[]>([]);
  const [loadingPrompts, setLoadingPrompts] = useState(false);
  // The topics last saved (createTopics), so Back → Continue with the same
  // ones saves nothing again; null until saved, or after a save failed.
  const savedTopics = useRef<string[] | null>(null);
  const [promptCapacity, setPromptCapacity] = useState<{
    maxPrompts: number;
    used: number;
  } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Step 5
  const [suggestedCompetitors, setSuggestedCompetitors] = useState<CompetitorChoice[]>([]);
  const competitorResearch = useRef<Promise<void> | null>(null);
  const [loadingCompetitors, setLoadingCompetitors] = useState(false);
  const [competitorSuggestError, setCompetitorSuggestError] = useState(false);
  const [ecommerceDetected, setEcommerceDetected] = useState(false);
  const ecommerceSetup = useRef<Promise<void> | null>(null);
  const [competitorName, setCompetitorName] = useState('');
  const [competitorDomain, setCompetitorDomain] = useState('');
  const [savingCompetitors, setSavingCompetitors] = useState(false);
  const [competitorLoadingMsg, setCompetitorLoadingMsg] = useState('');
  const competitorMsgIdx = useRef(0);
  // The competitor research found the brand sells online (isEcommerce).
  const [sellsOnline, setSellsOnline] = useState(false);

  // Step 6, an online store's only
  const [feedUrl, setFeedUrl] = useState('');
  const [feedError, setFeedError] = useState<string | null>(null);
  const [addingFeed, setAddingFeed] = useState(false);

  const currentPlan = getPlan(currentPlanId);
  const allowedScraperIds = currentPlan.limits.allowedScrapers;
  const activeScrapers = allowedScraperIds
    ? ALL_SCRAPERS.filter((s) => allowedScraperIds.includes(s.id))
    : ALL_SCRAPERS;
  // From context, not the static plan config: Enterprise orgs can have Claude
  // switched on per customer via plan_overrides, which the layout merges in.
  const { allowedModelIds } = usePlanContext();
  const activeModels = allowedModelIds
    ? ALL_MODELS.filter((m) => allowedModelIds.includes(m.id))
    : ALL_MODELS;

  useEffect(() => {
    if (!loadingCompetitors) {
      competitorMsgIdx.current = 0;
      return;
    }
    setCompetitorLoadingMsg(t(COMPETITOR_LOADING_MESSAGES[0]));
    competitorMsgIdx.current = 0;

    const interval = setInterval(() => {
      competitorMsgIdx.current =
        (competitorMsgIdx.current + 1) % COMPETITOR_LOADING_MESSAGES.length;
      setCompetitorLoadingMsg(t(COMPETITOR_LOADING_MESSAGES[competitorMsgIdx.current]));
    }, 2500);

    return () => clearInterval(interval);
  }, [loadingCompetitors, t]);

  // Auto-fetch competitor suggestions when arriving at step 5 with none loaded
  useEffect(() => {
    if (step === 5 && !loadingCompetitors && suggestedCompetitors.length === 0 && createdBrand) {
      startCompetitorResearch();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // Know the plan's prompt cap while reviewing, so the step can warn and
  // disable Continue instead of failing the save afterwards.
  useEffect(() => {
    if ((step === 3 || step === 4) && createdBrand && !promptCapacity) {
      getPromptCapacity(createdBrand.id)
        .then(setPromptCapacity)
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, createdBrand]);

  // Load current plan from org on mount
  useEffect(() => {
    async function loadPlan() {
      try {
        const supabase = createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) return;

        const { data: profile } = await supabase
          .from('profiles')
          .select('organization_id')
          .eq('id', user.id)
          .single();

        if (profile?.organization_id) {
          const { data: org } = await supabase
            .from('organizations')
            .select('plan')
            .eq('id', profile.organization_id)
            .single();
          if (org?.plan) setCurrentPlanId(toPlanId(org.plan));
        }
      } catch {
        // Non-critical
      }
    }
    loadPlan();
  }, []);

  const domain = website
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .trim();

  // ── Another brand's setup (#4239) ──

  // The brands the person can see, as the brand switcher lists them.
  const copySources = (brands ?? []).filter((b) => !b.isDemo && b.id !== createdBrand?.id);

  const pickSource = async (brandId: string | null) => {
    readingSetup.current = brandId;
    setSourceId(brandId);
    setSetup(null);
    setCopyFailed(false);
    if (!brandId) return;
    const read = await getBrandSetup(brandId).catch(() => null);
    // Another brand picked meanwhile.
    if (readingSetup.current !== brandId) return;
    setSetup(read && isPitch ? inOneCountry(read) : read);
    setCopyFailed(!read);
  };

  const copies = (part: SetupPart) => setup !== null && copyParts[part] && hasPart(setup, part);
  const rename = setup ? brandRenamer(setup, { name: brandName, domain }) : (text: string) => text;
  const topicsCopied = setup && copies('topics') ? copiedTopics(setup, rename) : [];
  const topicWas = new Map(topicsCopied.map((topic) => [topic.text, topic.was]));
  // Every copied topic may stay ticked, with room for as many as usual besides.
  const topicsMax = SETUP_TOPICS_MAX + topicsCopied.length;
  const rivalsCopied =
    setup && copies('competitors')
      ? copiedCompetitors(setup, { name: brandName, domain })
      : { list: [], self: null };
  // The countries every prompt of the step is tracked in; null: the brand's own.
  const marketRegions =
    setup && copies('markets') ? copiedRegions(setup.regions, setup.region, region) : null;
  /** The plan's places a prompt takes: one per country. */
  const costOf = (pick: PromptPick) => (pick.regions ?? marketRegions ?? [region]).length;

  /** Fills the steps that follow from the setup picked; whether it brought topics. */
  const fillFromSetup = (): boolean => {
    const from = setup
      ? JSON.stringify([setup.brandId, copyParts, brandName.trim(), domain, region])
      : null;
    if (from === filledFrom.current) return topicsCopied.length > 0;
    filledFrom.current = from;
    setTopicPrompts([]);
    const names = topicsCopied.map((topic) => topic.text);
    setSuggestedTopics(names);
    setSelectedTopics(new Set(names));
    // Those copied before go; typed and suggested ones stay.
    setSuggestedCompetitors((prev) =>
      bringCompetitors(
        prev.filter((c) => !c.fromFile),
        rivalsCopied.list,
      ),
    );
    return names.length > 0;
  };

  /** The rules, alerts and columns, written last; what couldn't be is named. */
  const copyTheRest = async (brandId: string) => {
    if (!setup) return;
    const asked = { rules: copies('rules'), alerts: copies('alerts'), columns: copies('columns') };
    const wanted = (['rules', 'alerts', 'columns'] as const).filter((part) => asked[part]);
    if (wanted.length === 0) return;
    const { failed } = await applyBrandSetup({
      sourceId: setup.brandId,
      brandId,
      ...asked,
    }).catch(() => ({ failed: wanted }));
    if (failed.length === 0) return;
    const what = format.list(failed.map((part) => tCopy(`part.${part}`)));
    toast.warning(tCopy('applyFailed', { what }));
  };

  // ── Step 1 → Step 3 transition: create brand ──

  const handleCreateBrand = async () => {
    setIsLoading(true);
    try {
      // logo_url starts null — BrandAvatar derives the favicon at render time.

      // Back → Continue must not create a second brand (#447): once the brand
      // exists, re-submitting this step updates it in place instead.
      if (createdBrand) {
        let brand = await updateBrand(createdBrand.id, {
          name: brandName.trim(),
          description: description.trim() || null,
          region,
          state: region === 'US' ? usState || null : null,
          language,
        });

        const previousDomain =
          createdBrand.domains.find((d) => d.isPrimary)?.domain ?? createdBrand.domains[0]?.domain;
        if (domain !== (previousDomain ?? '')) {
          const domains = await syncDomains(
            createdBrand.id,
            domain ? [{ domain, isPrimary: true }] : [],
          );
          brand = { ...brand, domains };
        }
        // The prompts made already are written again, in the new language.
        if (language !== createdBrand.language) setTopicPrompts([]);

        setCreatedBrand(brand);
        updateBrandInStore(brand.id, brand);
      } else {
        const supabase = createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) throw new Error(t('errors.notAuthenticated'));

        const { data: profile } = await supabase
          .from('profiles')
          .select('organization_id')
          .eq('id', user.id)
          .single();

        if (!profile?.organization_id) throw new Error(t('errors.noOrganization'));

        const result = await createBrand({
          organizationId: profile.organization_id,
          name: brandName.trim(),
          description: description.trim() || undefined,
          region,
          state: region === 'US' ? usState || undefined : undefined,
          language,
          domains: domain ? [{ domain, isPrimary: true }] : [],
          browserTimeZone: viewerTimeZone(),
          ...(isPitch && { pitch: true }),
        });
        if ('error' in result && result.code === 'pitch_refused') {
          BRAND_ADD.failed(result.code);
          const text = tPitch(`refused.${result.reason}`, { domain });
          if (result.reason === 'pitched_recently') setPitchRefused(text);
          else toast.error(text);
          return;
        }
        if ('error' in result) {
          BRAND_ADD.failed(result.code);
          toast.error(serverError(result, result.error));
          return;
        }
        const { brand } = result;

        setCreatedBrand(brand);
        addBrand(brand);
        setActiveBrand(brand.id);
        void detectBrandType(brand.id);
      }

      const changed = filledFrom.current;
      const brought = fillFromSetup();
      setStep(3);

      if (!brought && (suggestedTopics.length === 0 || changed !== filledFrom.current)) {
        fetchTopicSuggestions();
      }
    } catch (err) {
      BRAND_ADD.failed();
      toast.error(caughtError(err, t('errors.saveBrand')));
    } finally {
      setIsLoading(false);
    }
  };

  // ── Topic suggestion ──

  const fetchTopicSuggestions = async () => {
    setLoadingTopics(true);
    setTopicSuggestError(false);
    try {
      const { topics } = await suggestTopics({
        brandName: brandName.trim(),
        description: description.trim(),
        website: domain,
        language,
        // Usually not read yet on the first call: the research reads the site.
        siteType: setupSiteType(createdBrand?.siteType),
      });
      setSuggestedTopics(topics);
      // All six come ticked: untick the ones you don't want.
      setSelectedTopics(new Set(topics));
    } catch (err) {
      // Inline banner + Try again instead of a transient toast (#447) — a
      // toast leaves the user stranded on an empty step with no way forward.
      console.error('Topic suggestion error:', err);
      setTopicSuggestError(true);
    } finally {
      setLoadingTopics(false);
    }
  };

  const toggleTopic = (topic: string) => {
    setSelectedTopics((prev) => {
      const next = new Set(prev);
      if (next.has(topic)) {
        next.delete(topic);
      } else if (next.size < topicsMax) {
        next.add(topic);
      }
      return next;
    });
  };

  // What Continue takes along: the ticks, and a topic still sitting in the
  // field. Someone who typed theirs and never pressed "+" isn't stuck.
  const chosenTopics = addTopicChoice(suggestedTopics, selectedTopics, customTopic, topicsMax);
  const topicsFull = selectedTopics.size >= topicsMax;

  const addCustomTopic = () => {
    if (!customTopic.trim() || topicsFull) return;
    setSuggestedTopics(chosenTopics.listed);
    setSelectedTopics(chosenTopics.selected);
    setCustomTopic('');
  };

  // ── Step 3 → Step 4: generate prompts from topics ──

  const handleGeneratePrompts = async () => {
    if (!createdBrand) return;
    setLoadingPrompts(true);
    try {
      addCustomTopic();
      const topicNames = Array.from(chosenTopics.selected);
      // Back on Topics, then Continue (owner, 12 Dec 2026): as on sign-up,
      // the prompts made already stay, ticks and prompts typed in with them,
      // and only topics with none yet get new ones; the same topics saved
      // already aren't saved again.
      // Copied prompts come ticked below; a copied topic without any stays
      // empty, as it was, so only topics added here get new prompts.
      const copied =
        setup && copies('prompts')
          ? copiedPromptGroups(
              setup,
              copies('topics') ? topicNames : null,
              rename,
              copies('markets') ? { region } : null,
            )
          : [];
      const onStep = [
        ...topicPrompts,
        ...copied.filter((group) => !topicPrompts.some((g) => g.topic === group.topic)),
      ];
      const toWrite = topicsWithoutPrompts(onStep, topicNames).filter(
        (topic) => !(copies('prompts') && topicWas.has(topic)),
      );
      if (!sameTopics(savedTopics.current, topicNames)) {
        // Until saved: a failure may have deleted the old ones.
        savedTopics.current = null;
        await createTopics(createdBrand.id, topicNames);
        savedTopics.current = topicNames;
      }

      let written: WrittenTopicPrompts[] = [];
      let capacity = promptCapacity;
      if (toWrite.length > 0) {
        const [{ topicPrompts: generated }, read] = await Promise.all([
          generatePromptsFromTopics(
            {
              brandName: brandName.trim(),
              description: description.trim(),
              website: domain,
              language,
              // Read from its home page by now: an online store gets buying questions.
              siteType: setupSiteType(createdBrand.siteType),
            },
            toWrite,
            // Mixed, as on sign-up: a third of each funnel stage, each labelled.
            { stage: 'balanced' },
          ),
          getPromptCapacity(createdBrand.id).catch(() => null),
        ]);
        written = generated;
        capacity = read;
        if (read) setPromptCapacity(read);
      } else if (!capacity) {
        // Copied prompts are ticked within the plan's room.
        capacity = await getPromptCapacity(createdBrand.id).catch(() => null);
        if (capacity) setPromptCapacity(capacity);
      }
      const room = promptRoom(capacity);
      const places = marketRegions?.length ?? 1;
      const groups = keepTopicPrompts(
        onStep,
        // The prompts without a topic (''), kept last.
        onStep.some((group) => group.topic === '') ? [...topicNames, ''] : topicNames,
        written,
        room === null ? null : Math.floor(room / places),
      );
      const isNew = (topic: string) =>
        copied.some((g) => g.topic === topic) && !topicPrompts.some((g) => g.topic === topic);
      setTopicPrompts(pickFitting(groups, room, costOf, (group) => isNew(group.topic)));
      setStep(4);
    } catch (err) {
      console.error('Prompt generation error:', err);
      BRAND_ADD.failed();
      toast.error(t('errors.generatePrompts'));
    } finally {
      setLoadingPrompts(false);
    }
  };

  // ── Step 4 → Step 5: save prompts + fetch competitors ──

  // Where a prompt is asked: the copied platforms the plan and the brand can
  // use, or every one of the plan's when none of them can be.
  const targetsOf = (platforms = setup?.platforms, models = setup?.models) => {
    const all = {
      platforms: activeScrapers.map((s) => s.id),
      models: activeModels.map((m) => m.id),
    };
    if (!copies('markets')) return all;
    const kept = {
      platforms: all.platforms.filter(
        (id) =>
          platforms?.includes(id) &&
          (id !== 'chatgpt-shopping' || createdBrand?.shoppingModeEnabled),
      ),
      models: all.models.filter((id) => models?.includes(id)),
    };
    return kept.platforms.length + kept.models.length > 0 ? kept : all;
  };

  const handleSavePromptsAndContinue = async () => {
    if (!createdBrand) return;
    setIsLoading(true);
    setSaveError(null);
    try {
      const allPrompts = topicPrompts.flatMap((tp) =>
        tp.prompts
          .filter((p) => p.picked)
          .map((pick) => ({ ...pick, addedFrom: pickOrigin(pick, tp.topic) }))
          .map(({ text, stage, addedFrom, tags, regions, platforms, models }) => ({
            text,
            category: tp.topic,
            ...targetsOf(platforms, models),
            isActive: true,
            ...(tags && { tags }),
            ...((regions ?? marketRegions) && { regions: regions ?? marketRegions ?? [] }),
            // The stage it was written for, kept on the prompt (00610).
            funnelStage: stage ?? null,
            addedFrom,
          })),
      );

      if (allPrompts.length === 0) {
        setSaveError(t('errors.noPrompts'));
        setIsLoading(false);
        return;
      }

      const result = await savePromptSet({
        brandId: createdBrand.id,
        name: 'Brand Setup Prompts',
        prompts: allPrompts,
      });
      if ('error' in result) {
        BRAND_ADD.failed(result.code);
        // No technical toasts on this step: actionable failures (plan limit)
        // show verbatim inline, anything else gets a friendly retry message.
        setSaveError(
          result.code === 'plan_limit'
            ? serverError(result, result.error)
            : t('errors.savePrompts'),
        );
        return;
      }
      trackSavedWaiting('new_brand', result.waiting ?? 0);

      setStep(5);
      startCompetitorResearch();
    } catch {
      BRAND_ADD.failed();
      setSaveError(t('errors.savePrompts'));
    } finally {
      setIsLoading(false);
    }
  };

  // ── Competitor suggestion ──

  // Kept, so Finish waits for it when copied competitors let it be pressed
  // first: the research also finds whether the brand sells online.
  const startCompetitorResearch = () => {
    competitorResearch.current = fetchCompetitorSuggestions();
  };

  const fetchCompetitorSuggestions = async () => {
    setLoadingCompetitors(true);
    setCompetitorSuggestError(false);
    try {
      const { competitors, isEcommerce } = await suggestCompetitors({
        brandName: brandName.trim(),
        description: description.trim(),
        website: domain,
        language,
        region,
      });
      setSuggestedCompetitors((prev) => mergeCompetitorSuggestions(prev, competitors));
      if (isEcommerce) setSellsOnline(true);
      // Kept, so Finish waits for it: it updates the prompts one by one.
      if (isEcommerce) ecommerceSetup.current = turnOnProductVisibility();
    } catch (err) {
      console.error('Competitor suggestion error:', err);
      setCompetitorSuggestError(true);
    } finally {
      setLoadingCompetitors(false);
    }
  };

  // The brand's kind of site, from its home page (Step 0): in the
  // background, best effort; the app goes on guessing when it can't tell.
  const detectBrandType = async (brandId: string) => {
    try {
      const { siteType, industry } = await detectSiteType(brandId);
      if (!siteType) return;
      const updates = {
        siteType,
        siteTypeSource: 'auto' as const,
        ...(industry ? { industry } : {}),
      };
      setCreatedBrand((b) => (b?.id === brandId ? { ...b, ...updates } : b));
      updateBrandInStore(brandId, updates);
    } catch (err) {
      console.error('Site type detection error:', err);
    }
  };

  // The research found an online store: Shopping mode goes on, so Product
  // Visibility shows in the menu. Best effort: it can be turned on in the
  // brand's settings too.
  const turnOnProductVisibility = async () => {
    if (!createdBrand || createdBrand.shoppingModeEnabled) return;
    try {
      const { industry, siteType } = await markBrandAsEcommerce(createdBrand.id);
      const updates = {
        industry: industry ?? undefined,
        shoppingModeEnabled: true,
        ...(siteType ? { siteType, siteTypeSource: 'auto' as const } : {}),
      };
      setCreatedBrand({ ...createdBrand, ...updates });
      updateBrandInStore(createdBrand.id, updates);
      setEcommerceDetected(true);
    } catch (err) {
      console.error('E-commerce setup error:', err);
    }
  };

  const toggleCompetitor = (index: number) => {
    setSuggestedCompetitors((prev) =>
      prev.map((c, i) => (i === index ? { ...c, selected: !c.selected } : c)),
    );
  };

  const removeCompetitor = (index: number) => {
    setSuggestedCompetitors((prev) => prev.filter((_, i) => i !== index));
  };

  const addManualCompetitor = () => {
    const { list, duplicate } = addCompetitorChoice(
      suggestedCompetitors,
      competitorName,
      competitorDomain,
    );
    if (list === suggestedCompetitors) return;
    if (duplicate) toast.info(t('toasts.duplicateCompetitor', { name: duplicate.name }));
    setSuggestedCompetitors(list);
    setCompetitorName('');
    setCompetitorDomain('');
  };

  /**
   * The list to save: a competitor still sitting in the manual fields — typed
   * but never added with "+" — is one the user meant to track, so Finish
   * takes it along instead of dropping it.
   */
  const takePendingCompetitor = () => {
    const { list } = addCompetitorChoice(suggestedCompetitors, competitorName, competitorDomain);
    if (list !== suggestedCompetitors) {
      setSuggestedCompetitors(list);
      setCompetitorName('');
      setCompetitorDomain('');
    }
    return list;
  };

  // An online store, by the competitor research or its home page: its
  // product feed is asked for last (step 6), and can be skipped.
  const isOnlineStore =
    sellsOnline ||
    createdBrand?.shoppingModeEnabled === true ||
    createdBrand?.siteType === 'ecommerce';

  // ── Step 6: the product feed, as Settings › Integrations › Product catalog adds one ──

  const handleAddFeed = async () => {
    if (!createdBrand) return;
    setAddingFeed(true);
    setFeedError(null);
    try {
      const added = await addFeedSource(createdBrand.id, feedUrl);
      // Already added: a Finish that failed after adding it, tried again.
      if (!added.ok && added.code !== 'duplicate') {
        setFeedError(tCatalog(`errors.${added.code}`));
        return;
      }
      // Read now, so its products are in the first run; the API reads it
      // daily from then on. Not awaited: a large feed takes a while.
      if (added.ok) void syncCatalogSource(added.id);
    } catch {
      setFeedError(tCatalog('errors.failed'));
      return;
    } finally {
      setAddingFeed(false);
    }
    await handleFinish();
  };

  // A read-only workspace opens the upgrade dialog, as Settings does.
  const addFeed = guard(() => void handleAddFeed(), { action: tActions('addCatalogSources') });

  // ── Step 5 (or 6): final save ──

  const handleFinish = async () => {
    if (!createdBrand) return;
    setSavingCompetitors(true);
    try {
      // Shopping mode first, if it is still going on: the first run should
      // track ChatGPT Shopping on every prompt, not some of them.
      await competitorResearch.current;
      await ecommerceSetup.current;
      const selected = takePendingCompetitor().filter((c) => c.selected);
      if (selected.length > 0) {
        await Promise.all(
          selected.map((c) => addCompetitor(createdBrand.id, { name: c.name, domain: c.domain })),
        );
      }

      await copyTheRest(createdBrand.id);

      // The first run's job, for the landing: Tracked Prompts shows its progress.
      let jobId: string | null = null;
      try {
        ({ jobId } = await triggerTrackingCheck(createdBrand.id));
        localStorage.setItem(
          'aeo:tracking-job',
          JSON.stringify({
            jobId,
            brandId: createdBrand.id,
            startedAt: Date.now(),
          }),
        );
      } catch {
        // Non-critical — scheduled tracking will still run
      }

      // Volumes run alongside the scrape rather than waiting for someone to
      // find the Analyze button. Awaited only until the server has taken the
      // work: the run itself outlives this page, but a server action left
      // in flight would be cancelled by the navigation below.
      await bootstrapBrandVolumes(createdBrand.id);

      BRAND_ADD.completed();
      // Its first week's cards open on Tracked Prompts, where this lands.
      openWeekStep(createdBrand.id, 'tracked');
      toast.success(t('toasts.setupComplete'));
      // The new brand's Tracked Prompts (config/home.ts): it has no answers
      // yet, so never Visibility's Overview, even in a workspace that has.
      // The run's job opens it as a first run's does (readMyHome); without
      // one, the home reads this brand (the active brand's cookie).
      router.push(withJobId('/dashboard', jobId));
    } catch (err) {
      BRAND_ADD.failed();
      toast.error(caughtError(err, t('errors.saveCompetitors')));
      setSavingCompetitors(false);
    }
  };

  // ── Topic prompt editing helpers ──

  const removeTopic = (index: number) => {
    setTopicPrompts((prev) => prev.filter((_, i) => i !== index));
  };

  const addPromptToTopic = (topicIndex: number, prompt: string) => {
    setTopicPrompts((prev) =>
      prev.map((tp, i) =>
        i === topicIndex
          ? { ...tp, prompts: [...tp.prompts, { text: prompt, picked: true, typed: true }] }
          : tp,
      ),
    );
  };

  const togglePrompt = (topicIndex: number, promptIndex: number) => {
    setTopicPrompts((prev) =>
      prev.map((tp, i) =>
        i === topicIndex
          ? {
              ...tp,
              prompts: tp.prompts.map((p, pi) =>
                pi === promptIndex ? { ...p, picked: !p.picked } : p,
              ),
            }
          : tp,
      ),
    );
  };

  // Select all ticks within the plan's room; both act on one topic, given its index.
  const pickAllPrompts = (topicIndex?: number) => {
    setTopicPrompts((prev) =>
      pickFitting(
        prev,
        promptRoom(promptCapacity),
        costOf,
        topicIndex === undefined ? undefined : (_, i) => i === topicIndex,
      ),
    );
  };

  const clearPrompts = (topicIndex?: number) => {
    setTopicPrompts((prev) => clearPicks(prev, topicIndex));
  };

  // The prompts offered, and the ticked ones: only those are saved and count
  // toward the plan.
  const offeredPrompts = topicPrompts.reduce((sum, tp) => sum + tp.prompts.length, 0);
  const totalPrompts = pickedCount(topicPrompts);
  // Prompts this brand may save before hitting the org's plan cap (null =
  // unknown or unlimited); over that, Continue is disabled with an inline hint.
  const promptLimit = promptRoom(promptCapacity);
  const ticked = topicPrompts.flatMap((tp) => tp.prompts.filter((p) => p.picked));
  const overPrompts = totalPrompts - promptsFitting(ticked.map(costOf), promptLimit);
  // Whether Select all (or a topic's) would tick anything more.
  const canPick = (topicIndex?: number) =>
    pickedCount(
      pickFitting(
        topicPrompts,
        promptLimit,
        costOf,
        topicIndex === undefined ? undefined : (_, i) => i === topicIndex,
      ),
    ) > totalPrompts;
  // With copied prompts: how many of the step's fit the plan, from none ticked.
  const hasCopied = topicPrompts.some((tp) => tp.prompts.some((p) => p.copied));
  const fitting = hasCopied
    ? pickedCount(pickFitting(clearPicks(topicPrompts), promptLimit, costOf))
    : 0;

  // ── Step 1: Brand info and market ──

  if (step === 1) {
    return (
      <div className="flex min-h-svh flex-col items-center justify-center gap-6 p-6 md:p-10">
        <div className="w-full max-w-2xl">
          <StepTabs current={stepPosition(1)} feed={isOnlineStore} />
        </div>
        <div className="flex w-full max-w-md flex-col gap-6">
          <div className="flex flex-col items-center gap-2 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              {isPitch ? <Presentation className="h-6 w-6" /> : <Globe className="h-6 w-6" />}
            </div>
            <h1 className="text-2xl font-bold tracking-tight">
              {isPitch ? tPitch('create.title') : t('step1.title')}
            </h1>
            <p className="text-sm text-muted-foreground">
              {isPitch ? tPitch('create.subtitle') : t('step1.subtitle')}
            </p>
          </div>

          {isPitch && (
            <div
              data-slot="pitch-info"
              className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm dark:border-sky-900/50 dark:bg-sky-950/30"
            >
              <p className="font-medium text-sky-900 dark:text-sky-100">
                {tPitch('create.infoTitle', { days: PITCH_DAYS })}
              </p>
              <p className="mt-1 text-sky-900/80 dark:text-sky-200/80">
                {tPitch('create.infoBody', {
                  prompts: PITCH_PROMPT_CAP,
                  days: PITCH_DAYS,
                  grace: PITCH_GRACE_DAYS,
                })}
              </p>
            </div>
          )}

          {copySources.length > 0 && (
            <SetupCopyBox
              brands={copySources}
              sourceId={sourceId}
              setup={setup}
              loading={sourceId !== null && !setup && !copyFailed}
              failed={copyFailed}
              parts={copyParts}
              onPick={(brandId) => void pickSource(brandId)}
              onPartsChange={setCopyParts}
            />
          )}

          <div data-guide="new-brand" className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="brandName">
                {isPitch ? tPitch('create.brandName') : t('step1.brandName')}
              </Label>
              <Input
                id="brandName"
                placeholder={t('step1.brandNamePlaceholder')}
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                autoFocus
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="website">{t('step1.website')}</Label>
              <div className="flex">
                <span className="inline-flex items-center rounded-s-md border border-e-0 bg-muted px-3 text-sm text-muted-foreground">
                  {t('step1.protocol')}
                </span>
                <Input
                  id="website"
                  placeholder={t('step1.websitePlaceholder')}
                  value={website}
                  onChange={(e) => {
                    setPitchRefused(null);
                    setWebsite(e.target.value);
                  }}
                  className="rounded-s-none"
                  aria-invalid={pitchRefused ? true : undefined}
                />
              </div>
              {pitchRefused && (
                <p className="text-xs text-red-600 dark:text-red-400" role="alert">
                  {pitchRefused}
                </p>
              )}
            </div>

            {/* The market, between the website and the description: one step
                fewer (owner, 23 Dec 2026). It follows the website's country
                ending until the person picks one. */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5">
                <Label htmlFor="region">{t('step2.region')}</Label>
                <InfoTip label={t('step2.region')} text={t('step2.regionTip')} />
              </div>
              <SearchSelect
                id="region"
                options={countryOptions(locale, region)}
                value={region}
                onChange={(v) => {
                  pickRegion(v);
                  if (v !== 'US') setUsState('');
                }}
                searchPlaceholder={tMarket('searchCountries')}
                emptyText={tMarket('empty')}
                aria-label={t('step2.region')}
              />
            </div>

            {region === 'US' && (
              <div className="space-y-2">
                <Label>{t('step2.state')}</Label>
                <Select
                  items={stateItems}
                  value={usState || 'nationwide'}
                  onValueChange={(v) => {
                    // A state is a choice of the country too.
                    pickRegion('US');
                    setUsState(!v || v === 'nationwide' ? '' : v);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="nationwide">{t('step2.nationwide')}</SelectItem>
                    {US_STATES.map((s) => (
                      <SelectItem key={s.code} value={s.code}>
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">{t('step2.stateHint')}</p>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center gap-1.5">
                <Label htmlFor="language">{t('step2.language')}</Label>
                <InfoTip label={t('step2.language')} text={t('step2.languageTip')} />
              </div>
              <SearchSelect
                id="language"
                options={languageOptions(locale, language)}
                value={language}
                onChange={pickLanguage}
                searchPlaceholder={tMarket('searchLanguages')}
                emptyText={tMarket('empty')}
                aria-label={t('step2.language')}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="description">
                {t.rich('step1.describe', {
                  optional: (chunks) => <span className="text-muted-foreground">{chunks}</span>,
                })}
              </Label>
              <Textarea
                id="description"
                placeholder={t('step1.descriptionPlaceholder')}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
              />
              <ul className="text-xs text-muted-foreground space-y-1 list-disc ms-4">
                <li>{t('step1.hintIndustry')}</li>
                <li>{t('step1.hintAudience')}</li>
              </ul>
            </div>

            {isPitch && pitchRoom && (
              <p className="text-center text-xs text-muted-foreground" data-slot="pitch-room">
                {tPitch('create.room', {
                  running: pitchRoom.usage.running,
                  atOnce: pitchRoom.limits.atOnce,
                  started: pitchRoom.usage.startedThisMonth,
                  perMonth: pitchRoom.limits.perMonth,
                })}
              </p>
            )}

            <Button
              className="w-full"
              onClick={guard(handleCreateBrand, { action: tActions('addBrands') })}
              disabled={
                !brandName.trim() ||
                !website.trim() ||
                isLoading ||
                (sourceId !== null && !setup && !copyFailed) ||
                Boolean(pitchRefused) ||
                (isPitch && pitchRoom !== null && pitchRoom.refusal !== null)
              }
            >
              {isLoading ? (
                <>
                  <Loader2 className="me-2 h-4 w-4 animate-spin" />
                  {t('step2.settingUp')}
                </>
              ) : (
                t('continue')
              )}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // ── Step 3: Topic Selection ──

  if (step === 3) {
    return (
      <div className="flex min-h-svh flex-col p-6 md:p-10">
        <div className="mx-auto w-full max-w-4xl flex-1">
          <div className="mb-8">
            <StepTabs current={stepPosition(3)} feed={isOnlineStore} />
          </div>
          <BrandHeader name={brandName} domain={domain} />

          <div className="grid grid-cols-1 gap-10 lg:grid-cols-5">
            <div className="lg:col-span-3 space-y-6">
              <div>
                <h1 className="text-2xl font-bold tracking-tight">{t('step3.title')}</h1>
                {setup && topicsCopied.length > 0 ? (
                  <p className="mt-1 text-sm text-muted-foreground">
                    {tCopy('topicsNote', { brand: setup.name })}
                  </p>
                ) : (
                  <div className="flex items-center gap-2 mt-3">
                    <span className="text-sm text-muted-foreground">{t('step3.selectUpTo')}</span>
                    <div className="flex-1 h-1.5 rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full bg-primary rounded-full transition-all"
                        style={{
                          width: `${(selectedTopics.size / 10) * 100}%`,
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {loadingTopics ? (
                <div className="flex flex-col items-center gap-3 py-12 text-muted-foreground">
                  <Sparkles className="h-5 w-5 animate-pulse" />
                  <span key={topicLoadingMsg} className="text-sm animate-in fade-in duration-500">
                    {topicLoadingMsg}
                  </span>
                </div>
              ) : (
                <div data-guide="new-brand-topics" className="space-y-2">
                  {topicSuggestError && (
                    <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
                      <span>{t('step3.suggestError')}</span>
                      <Button variant="outline" size="sm" onClick={fetchTopicSuggestions}>
                        {t('tryAgain')}
                      </Button>
                    </div>
                  )}
                  {suggestedTopics.map((topic) => {
                    const isSelected = selectedTopics.has(topic);
                    return (
                      <button
                        key={topic}
                        onClick={() => toggleTopic(topic)}
                        disabled={topicsFull && !isSelected}
                        className={cn(
                          'flex items-center gap-3 w-full rounded-lg border disabled:opacity-50 px-4 py-3 text-start text-sm transition-colors',
                          isSelected
                            ? 'border-primary bg-primary/5'
                            : 'border-border hover:border-muted-foreground/30',
                        )}
                      >
                        <div
                          className={cn(
                            'flex h-5 w-5 shrink-0 items-center justify-center rounded border',
                            isSelected
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-muted-foreground/30',
                          )}
                        >
                          {isSelected && <Check className="h-3 w-3" />}
                        </div>
                        {topicWas.get(topic) ? (
                          <span className="min-w-0">
                            {topic}
                            <CopiedFrom was={topicWas.get(topic) ?? ''} />
                          </span>
                        ) : (
                          topic
                        )}
                      </button>
                    );
                  })}

                  <div className="flex items-center gap-2 pt-2">
                    <Input
                      placeholder={t('step3.customPlaceholder')}
                      maxLength={BRAND_SETUP_LIMITS.topic}
                      value={customTopic}
                      onChange={(e) => setCustomTopic(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && addCustomTopic()}
                      className="text-sm"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={addCustomTopic}
                      disabled={!customTopic.trim() || topicsFull}
                    >
                      <Plus className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              )}

              <Button
                className="w-full"
                disabled={chosenTopics.selected.size === 0 || loadingPrompts || loadingTopics}
                onClick={handleGeneratePrompts}
              >
                {loadingPrompts ? (
                  <>
                    <Loader2 className="me-2 h-4 w-4 animate-spin" />
                    {t('step3.generating')}
                  </>
                ) : (
                  t('step3.looksGood')
                )}
              </Button>
            </div>

            <div className="lg:col-span-2">
              <div className="rounded-xl border bg-card p-5 sticky top-10">
                <h3 className="text-sm font-semibold mb-4">{t('step3.tipsTitle')}</h3>
                <div className="space-y-4">
                  <div className="flex gap-3">
                    <Check className="h-4 w-4 text-foreground shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-medium">{t('step3.tip1Title')}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {t('step3.tip1Body', tipLimit(promptCapacity))}
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-3">
                    <Check className="h-4 w-4 text-foreground shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-medium">{t('step3.tip2Title')}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">{t('step3.tip2Body')}</p>
                    </div>
                  </div>
                  <div className="flex gap-3">
                    <Check className="h-4 w-4 text-foreground shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-medium">{t('step3.tip3Title')}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">{t('step3.tip3Body')}</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="flex mx-auto w-full max-w-4xl items-center justify-between mt-8">
          <button
            onClick={() => setStep(1)}
            className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t('back')}
          </button>
          <div className="w-12" />
        </div>
      </div>
    );
  }

  // ── Step 4: Prompt Review ──

  if (step === 4) {
    return (
      <div className="flex min-h-svh flex-col p-6 md:p-10">
        <div className="mx-auto w-full max-w-4xl flex-1">
          <div className="mb-8">
            <StepTabs current={stepPosition(4)} feed={isOnlineStore} />
          </div>
          <BrandHeader name={brandName} domain={domain} />

          <div className="mb-6">
            <h1 className="text-2xl font-bold tracking-tight">{tPrompts('title')}</h1>
            <p className="text-sm text-muted-foreground mt-1">{tPrompts('intro')}</p>
            {isPitch && (
              <p className="text-sm text-sky-700 dark:text-sky-400 mt-1" data-slot="pitch-prompts">
                {tPitch('create.promptsNote', { count: PITCH_PROMPT_CAP })}
              </p>
            )}
          </div>

          {hasCopied && setup && (
            <p data-slot="copied-prompts-note" className="mb-4 text-sm">
              {fitting < offeredPrompts
                ? tCopy('promptsFit', { fit: fitting, count: offeredPrompts })
                : tCopy('promptsAll', { brand: setup.name })}
            </p>
          )}
          {setup && marketRegions && (
            <div className="mb-4">
              <CopiedMarkets setup={setup} regions={marketRegions} />
            </div>
          )}

          {overPrompts > 0 && (
            <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
              {tWaiting('brandNote', { room: promptLimit ?? 0, count: overPrompts })}
            </div>
          )}

          {saveError && (
            <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
              {saveError}
            </div>
          )}

          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-sm font-medium">{t('step4.listTitle')}</p>
              <p data-slot="prompt-count" className="text-xs text-muted-foreground">
                {tPrompts('count', { picked: totalPrompts, total: offeredPrompts })}
              </p>
              {!hasCopied && promptLimit !== null && promptLimit < offeredPrompts && (
                <p className="text-xs text-muted-foreground">
                  {tPrompts('selectAllRoom', { room: promptLimit })}
                </p>
              )}
            </div>
            <div className="flex items-center gap-1">
              <Button
                size="sm"
                variant="outline"
                onClick={() => pickAllPrompts()}
                disabled={!canPick()}
              >
                {tPrompts('selectAll')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => clearPrompts()}
                disabled={totalPrompts === 0}
              >
                {tPrompts('clear')}
              </Button>
            </div>
          </div>

          <PromptStagesLine groups={topicPrompts} />

          <div className="rounded-lg border">
            <div className="flex items-center gap-4 px-4 py-2.5 border-b bg-muted/50 text-xs font-medium text-muted-foreground">
              <span className="flex-1">{t('step4.topicColumn')}</span>
            </div>
            {topicPrompts.map((tp, idx) => (
              <TopicAccordion
                key={`${tp.topic}-${idx}`}
                data={tp}
                name={tp.topic || tCopy('noTopic')}
                defaultOpen={idx === 0}
                onRemoveTopic={() => removeTopic(idx)}
                onAddPrompt={(p) => addPromptToTopic(idx, p)}
                onTogglePrompt={(pi) => togglePrompt(idx, pi)}
                onPickAll={() => pickAllPrompts(idx)}
                onClear={() => clearPrompts(idx)}
                canPickAll={canPick(idx)}
              />
            ))}
            {topicPrompts.length === 0 && (
              <div className="py-8 text-center text-sm text-muted-foreground">
                {t('step4.noPrompts')}
              </div>
            )}
          </div>

          <Button
            className="mt-6 w-full"
            onClick={handleSavePromptsAndContinue}
            disabled={isLoading || totalPrompts === 0}
          >
            {isLoading ? (
              <>
                <Loader2 className="me-2 h-4 w-4 animate-spin" />
                {t('step4.saving')}
              </>
            ) : (
              t('continue')
            )}
          </Button>
        </div>

        <div className="flex mx-auto w-full max-w-4xl items-center justify-between mt-8">
          <button
            onClick={() => setStep(3)}
            className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t('back')}
          </button>
          <div className="w-12" />
        </div>
      </div>
    );
  }

  // ── Step 5: Competitors ──

  if (step === 5) {
    const selectedCompetitorCount = suggestedCompetitors.filter((c) => c.selected).length;

    return (
      <div className="flex min-h-svh flex-col p-6 md:p-10">
        <div className="mx-auto w-full max-w-lg flex-1">
          <div className="mb-8">
            <StepTabs current={stepPosition(5)} feed={isOnlineStore} />
          </div>
          <BrandHeader name={brandName} domain={domain} />

          <div className="mb-6">
            <h1 className="text-2xl font-bold tracking-tight">{t('step5.title')}</h1>
            <p className="text-sm text-muted-foreground mt-1">{t('step5.subtitle')}</p>
          </div>

          {ecommerceDetected && <EcommerceNote brandName={brandName.trim()} />}

          {setup && (
            <div className="mb-6 space-y-2 empty:hidden">
              <SetupCopySummary setup={setup} parts={copyParts} onPartsChange={setCopyParts} />
              {rivalsCopied.self && (
                <p data-slot="self-left-out" className="text-sm text-muted-foreground">
                  {tCopy('selfLeftOut', { name: rivalsCopied.self })}
                </p>
              )}
            </div>
          )}

          {/* First, and outside the loading state: people arrive knowing their
              rivals and should not have to wait for, or scroll past, ours. */}
          <div className="mb-6 space-y-2">
            <p className="text-sm text-muted-foreground">{t('step5.manualPrompt')}</p>
            <div className="flex items-center gap-2">
              <Input
                placeholder={t('step5.namePlaceholder')}
                value={competitorName}
                onChange={(e) => setCompetitorName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addManualCompetitor()}
                className="text-sm"
              />
              <Input
                placeholder={t('step5.domainPlaceholder')}
                value={competitorDomain}
                onChange={(e) => setCompetitorDomain(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addManualCompetitor()}
                className="text-sm"
              />
              <Button
                size="sm"
                variant="outline"
                onClick={addManualCompetitor}
                disabled={!competitorName.trim()}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* Copied competitors are there at once; the suggestions join them. */}
          {loadingCompetitors && rivalsCopied.list.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-16 text-muted-foreground">
              <Sparkles className="h-5 w-5 animate-pulse" />
              <span key={competitorLoadingMsg} className="text-sm animate-in fade-in duration-500">
                {competitorLoadingMsg}
              </span>
            </div>
          ) : (
            <div className="space-y-4">
              {competitorSuggestError && (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
                  <span>{t('step5.suggestError')}</span>
                  <Button variant="outline" size="sm" onClick={startCompetitorResearch}>
                    {t('tryAgain')}
                  </Button>
                </div>
              )}
              {suggestedCompetitors.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                    {t('step5.toTrack')}
                  </p>
                  {suggestedCompetitors.map((c, idx) => (
                    <div
                      key={`${c.domain}-${idx}`}
                      className={cn(
                        'flex items-center gap-3 rounded-lg border px-4 py-3 cursor-pointer transition-colors',
                        c.selected
                          ? 'border-primary/50 bg-primary/5'
                          : 'border-border hover:bg-muted/50',
                      )}
                      onClick={() => toggleCompetitor(idx)}
                    >
                      <div
                        className={cn(
                          'flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors',
                          c.selected
                            ? 'bg-primary border-primary text-primary-foreground'
                            : 'border-muted-foreground/30',
                        )}
                      >
                        {c.selected && <Check className="h-3 w-3" />}
                      </div>
                      {c.domain && (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={getFaviconUrl(c.domain)}
                          alt=""
                          className="h-5 w-5 rounded-sm"
                          onError={(e) => {
                            (e.target as HTMLImageElement).style.display = 'none';
                          }}
                        />
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{c.name}</p>
                        {c.domain && (
                          <p className="text-xs text-muted-foreground truncate">{c.domain}</p>
                        )}
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          removeCompetitor(idx);
                        }}
                        className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-destructive"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <Button
                className="w-full"
                onClick={isOnlineStore ? () => setStep(FEED_STEP) : handleFinish}
                disabled={savingCompetitors}
              >
                {savingCompetitors ? (
                  <>
                    <Loader2 className="me-2 h-4 w-4 animate-spin" />
                    {t('step5.finishing')}
                  </>
                ) : isOnlineStore ? (
                  t('continue')
                ) : selectedCompetitorCount > 0 ? (
                  t('step5.start', { count: selectedCompetitorCount })
                ) : (
                  t('step5.skip')
                )}
              </Button>
            </div>
          )}
        </div>

        <div className="flex mx-auto w-full max-w-lg items-center justify-between mt-8">
          <button
            onClick={() => setStep(4)}
            className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t('back')}
          </button>
          <div className="w-12" />
        </div>
      </div>
    );
  }

  // ── Step 6: Product feed (online stores, optional) ──

  if (step === FEED_STEP) {
    const busy = addingFeed || savingCompetitors;
    return (
      <div className="flex min-h-svh flex-col p-6 md:p-10">
        <div className="mx-auto w-full max-w-lg flex-1">
          <div className="mb-8">
            <StepTabs current={stepPosition(FEED_STEP)} feed={true} />
          </div>
          <BrandHeader name={brandName} domain={domain} />

          <div className="mb-6">
            <h1 className="text-2xl font-bold tracking-tight">{t('feed.title')}</h1>
            <p className="text-sm text-muted-foreground mt-1">{t('feed.value')}</p>
          </div>

          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              addFeed();
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="feedUrl">{tCatalog('urlLabel')}</Label>
              <Input
                id="feedUrl"
                type="url"
                inputMode="url"
                placeholder={tCatalog('urlPlaceholder')}
                maxLength={2048}
                value={feedUrl}
                onChange={(e) => setFeedUrl(e.target.value)}
                autoFocus
              />
              <p className="text-xs text-muted-foreground">{t('feed.hint')}</p>
            </div>

            {feedError && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
                {feedError}
              </div>
            )}

            <Button type="submit" className="w-full" disabled={!feedUrl.trim() || busy}>
              {busy ? (
                <>
                  <Loader2 className="me-2 h-4 w-4 animate-spin" />
                  {t('step5.finishing')}
                </>
              ) : (
                t('feed.add')
              )}
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="w-full"
              onClick={handleFinish}
              disabled={busy}
            >
              {t('feed.skip')}
            </Button>
          </form>
        </div>

        <div className="flex mx-auto w-full max-w-lg items-center justify-between mt-8">
          <button
            onClick={() => setStep(5)}
            className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t('back')}
          </button>
          <div className="w-12" />
        </div>
      </div>
    );
  }

  return null;
}
