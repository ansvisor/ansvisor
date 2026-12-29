'use client';

import { useState, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useCaughtErrorText, useServerErrorText } from '@/hooks/use-server-error';
import { useBrandShine } from '@/hooks/use-brand-shine';
import { useRouter } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';
import { createBrand, markBrandAsEcommerce, updateBrand } from '@/lib/actions/brand';
import { viewerTimeZone } from '@/lib/time-zone';
import { syncDomains } from '@/lib/actions/brand-domain';
import { TopicAccordion } from '@/components/onboarding/topic-accordion';
import { EcommerceNote } from '@/components/onboarding/ecommerce-note';
import { createTopics, getTopics } from '@/lib/actions/topic';
import { getPromptCapacity, getTrackedPromptCount, savePromptSet } from '@/lib/actions/prompt';
import { triggerTrackingCheck } from '@/lib/actions/tracking';
import { bootstrapBrandVolumes } from '@/lib/actions/volumes';
import { addCompetitor, getCompetitors } from '@/lib/actions/competitor';
import { finishSetupAfterPurchase } from '@/lib/actions/setup-after-purchase';
import {
  canManagePlan,
  needsSetupAfterPurchase,
  planLapsed,
  readSetupProgress,
  SETUP_BILLING_HREF,
  setupDeferredCookie,
  setupFlowProps,
  setupLanding,
} from '@/lib/onboarding/setup-after-purchase';
import {
  autoStartsTrial,
  opensOnStartChoice,
  startChoiceName,
  startPositionProps,
} from '@/lib/onboarding/start-choice';
import { ensureOrganization, nameWorkspaceFromBrand } from '@/lib/onboarding/organization';
import { ensureMyOrganization, markMyOnboardingCompleted } from '@/lib/actions/organization';
import { countPlanBrands } from '@/lib/plan-brand-count';
import { getFaviconUrl } from '@/lib/favicon';
import {
  addCompetitorChoice,
  bringCompetitors,
  mergeCompetitorSuggestions,
  type CompetitorChoice,
} from '@/lib/competitor-list';
import { BringPrompts } from '@/components/onboarding/bring-prompts';
import { BringStep } from '@/components/onboarding/bring-step';
import { FromToolLine } from '@/components/onboarding/from-tool-line';
import { fromToolOf, importSkipped, rememberImportSkipped } from '@/lib/signup-from';
import type { ImportTool } from '@/lib/import-tools';
import { bringPrompts, waitingPicks } from '@/lib/onboarding/brought-prompts';
import type { CollectedImport } from '@/components/prompts/bulk-import-prompts';
import { useTargetMarket } from '@/hooks/use-target-market';
import { regionLabel } from '@/lib/region';
import { useBrandStore } from '@/stores/use-brand-store';
import { US_STATES, US_STATE_ITEMS } from '@/config/prompt-options';
import { countryOptions, languageOptions } from '@/lib/market-options';
import { SearchSelect } from '@/components/dashboard/search-select';
import { ALL_MODELS, ALL_SCRAPERS } from '@/config/prompt-options';
import {
  firstMonthOfferOn,
  isCloud,
  isSubscriptionActive,
  NO_CARD_TRIAL,
  PLANS,
  SUBSCRIBABLE_PLANS,
  getPlan,
  toPlanId,
  type PlanId,
} from '@/config/plans';
import { checkoutCode, choicePeriod, type CheckoutMode } from '@/lib/billing/plan-purchase';
import {
  PlanDetailsToggle,
  PlanStart,
  PlanStartCard,
  StartChoicePicker,
  startNoCardTrial,
  useFirstMonthOffer,
  useStartChoice,
  useStartCheckout,
} from '@/components/billing/plan-start';
import { CheckoutCanceledNote } from '@/components/billing/checkout-canceled-note';
import { TRIAL_DAYS } from '@/lib/billing/trial';
import { OnboardingPlanBadge } from '@/components/onboarding/plan-badge';
import { SetupSteps, type SetupStepName } from '@/components/onboarding/setup-steps';
import { SuggestionSkeleton } from '@/components/onboarding/suggestion-skeleton';
import {
  SETUP_ACTION_CLASS,
  SETUP_FIELD_CLASS,
  SetupField,
  SetupStep,
} from '@/components/onboarding/setup-step';
import { getAIProviderDisplayName, resolveAIProvider } from '@/components/ai-provider-avatar';
import { InfoTip } from '@/components/settings/info-tip';
import { PromptStagesLine } from '@/components/onboarding/prompt-stages-line';
import { setsUpInTwoSteps, TWO_STEP_LANDING } from '@/lib/onboarding/two-step-setup';
import { setPersonProperties, track } from '@/lib/analytics';

/**
 * Choose how to start (cloud only): a new admin's first screen, the choice
 * (lib/onboarding/start-choice.ts), with setup after buying; or the last
 * step, right after the competitors, for a brand set up under the old order.
 */
const PLAN_STEP = 6;
/**
 * Setup's steps by name, keyed by the step number the page keeps; the plan
 * step only when the plan comes last. The market is asked on the brand step
 * (owner, 23 Dec 2026): there is no step 2, and the others keep their
 * numbers, so saved progress and analytics read as before.
 */
const SETUP_STEPS: { step: number; name: SetupStepName }[] = [
  { step: 1, name: 'brand' },
  { step: 3, name: 'topics' },
  { step: 4, name: 'prompts' },
  { step: 5, name: 'competitors' },
  { step: PLAN_STEP, name: 'plan' },
];

const ONBOARDING_STEP_NAMES: Record<number, string> = {
  1: 'brand_setup',
  3: 'topics',
  4: 'prompts',
  5: 'competitors',
  [PLAN_STEP]: 'plan',
};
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
import { ArrowLeft, ArrowRight, Check, Info, Loader2, Plus, X } from 'lucide-react';
import { checkedSite, forgetCheckedSite } from '@/lib/public-tools/checked-site';
import { cn } from '@/lib/utils';
import {
  BRAND_SETUP_LIMITS,
  detectSiteType,
  suggestTopics,
  generatePromptsFromTopics,
  suggestCompetitors,
  suggestFailure,
  type SuggestFailure,
} from '@/lib/ai-brand-setup';
import { DashboardPreview } from '@/components/onboarding/dashboard-preview';
import { ExploreDemoLine } from '@/components/onboarding/explore-demo-card';
import { WhyAnsvisor } from '@/components/onboarding/why-ansvisor';
import { DemoSetupDialog } from '@/components/demo/demo-setup-dialog';
import { useExploreDemo, usePreloadDemo } from '@/hooks/use-explore-demo';
import { wantsDemoAhead } from '@/lib/demo/demo-ahead';
import { OnboardingFrame } from '@/components/onboarding/onboarding-frame';
import {
  SETUP_TOPICS_MAX,
  addTopicChoice,
  keepTopicPrompts,
  pickedCount,
  promptRoom,
  sameTopics,
  tipLimit,
  topicsWithoutPrompts,
  pickOrigin,
  type TopicPromptPicks,
  type WrittenTopicPrompts,
} from '@/lib/onboarding-prompt-picks';

// ── Brand header (Steps 2-4) ───────────────────────────────────────────────────

function BrandHeader({ name, domain }: { name: string; domain: string }) {
  // The light over your logo: when it first shows, and when the pointer comes
  // onto your brand's line.
  const { onPointerEnter, ...shine } = useBrandShine('onboarding', Boolean(domain));
  return (
    <div className="flex items-center gap-2.5 mb-8" onPointerEnter={onPointerEnter}>
      {domain && (
        <span className="brand-shine brand-shine-over inline-flex shrink-0 rounded" {...shine}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={getFaviconUrl(domain, 32)} alt="" className="h-6 w-6 rounded" />
        </span>
      )}
      <span className="text-sm font-medium">{name}</span>
      {domain && <span className="text-sm text-muted-foreground">{domain}</span>}
    </div>
  );
}

// A topic's suggested prompts, each ticked or not: a checklist.
type TopicPromptsData = TopicPromptPicks;

// ── Constants ─────────────────────────────────────────────────────────────────

// Card width per step. Setup's steps all take the same card, one size on every
// step, so it doesn't jump between them (owner, 12 Dec 2026).
const STEP_FRAME_WIDTH: Record<number, 'medium' | 'wide'> = {
  1: 'wide',
  3: 'wide',
  4: 'wide',
  5: 'wide',
  [PLAN_STEP]: 'medium',
};

const TOPIC_LOADING_KEYS = [
  'topicLoading1',
  'topicLoading2',
  'topicLoading3',
  'topicLoading4',
  'topicLoading5',
  'topicLoading6',
] as const;

const COMPETITOR_LOADING_KEYS = [
  'competitorLoading1',
  'competitorLoading2',
  'competitorLoading3',
  'competitorLoading4',
  'competitorLoading5',
] as const;

// ── Main page ──────────────────────────────────────────────────────────────────

export default function OnboardingPage() {
  const router = useRouter();
  const tWizard = useTranslations('brands.wizard');
  const tNewBrand = useTranslations('brands.new');
  const tOffer = useTranslations('planOffer');
  const tPlans = useTranslations('readOnly.plans');
  const tWaiting = useTranslations('prompts.waiting');
  const tPrompts = useTranslations('onboarding.prompts');
  const tSetup = useTranslations('onboarding');
  const tBar = useTranslations('onboarding.setupBar');
  const locale = useLocale();
  const tMarket = useTranslations('marketPicker');
  const tStart = useTranslations('onboarding.start');
  const tExplore = useTranslations('demo.explore');
  const caughtError = useCaughtErrorText();
  const serverError = useServerErrorText();
  // The name a workspace made on the choice screen has until its first brand.
  const workspacePlaceholder = tStart('workspaceName');
  const workspaceFailed = tStart('workspaceFailed');
  const { addBrand, setActiveBrand, updateBrand: updateBrandInStore } = useBrandStore();
  const stateItems = [
    { value: 'nationwide', label: tSetup('setup.nationwide') },
    ...US_STATE_ITEMS,
  ];

  const [step, setStep] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);

  // Step 1
  const [brandName, setBrandName] = useState('');
  const [website, setWebsite] = useState('');
  const [description, setDescription] = useState('');

  // Step 2
  const { region, language, pickRegion, pickLanguage } = useTargetMarket(
    website,
    step === 1 && !isLoading,
  );
  const [usState, setUsState] = useState('');

  // Intermediate state
  const [createdBrand, setCreatedBrand] = useState<Brand | null>(null);

  // Step 3
  const [suggestedTopics, setSuggestedTopics] = useState<string[]>([]);
  const [selectedTopics, setSelectedTopics] = useState<Set<string>>(new Set());
  // The tool whose compare page they came from (#3842): its import opens once,
  // before the topics, until it is used or skipped.
  const [fromTool, setFromTool] = useState<ImportTool | null>(null);
  const [importAsked, setImportAsked] = useState(false);
  const [customTopic, setCustomTopic] = useState('');
  const [loadingTopics, setLoadingTopics] = useState(false);
  // #379 — suggestions can fail even after the server's retries; each step
  // then shows an inline "add your own" fallback instead of a bare toast.
  // 'dailyLimit': the day's setup suggestions are used up (429), so it says
  // to try tomorrow, and offers no Try again.
  const [topicSuggestError, setTopicSuggestError] = useState<SuggestFailure | null>(null);
  const [topicLoadingMsg, setTopicLoadingMsg] = useState('');
  const topicMsgIdx = useRef(0);
  // Topics from another tool's file: they stay when suggestions come after them.
  const broughtTopics = useRef<string[]>([]);

  useEffect(() => {
    if (!loadingTopics) {
      topicMsgIdx.current = 0;
      return;
    }
    setTopicLoadingMsg(tSetup(`setup.${TOPIC_LOADING_KEYS[0]}`));
    topicMsgIdx.current = 0;

    const interval = setInterval(() => {
      topicMsgIdx.current = (topicMsgIdx.current + 1) % TOPIC_LOADING_KEYS.length;
      setTopicLoadingMsg(tSetup(`setup.${TOPIC_LOADING_KEYS[topicMsgIdx.current]}`));
    }, 2500);

    return () => clearInterval(interval);
  }, [loadingTopics, tSetup]);

  // The site checked on the free agent readiness page before signing up
  // (#3833), once the resume check has found no brand of theirs. It stays kept
  // until the brand is made: Checkout, in between, loads this page anew.
  useEffect(() => {
    if (initialLoading) return;
    if (createdBrand) {
      forgetCheckedSite();
      return;
    }
    const site = checkedSite();
    if (site) setWebsite((typed) => typed || site);
  }, [initialLoading, createdBrand]);

  // Step 4
  const [topicPrompts, setTopicPrompts] = useState<TopicPromptsData[]>([]);
  const [loadingPrompts, setLoadingPrompts] = useState(false);
  const [promptGenError, setPromptGenError] = useState<SuggestFailure | null>(null);
  const [topicSaveError, setTopicSaveError] = useState(false);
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
  const [loadingCompetitors, setLoadingCompetitors] = useState(false);
  const [competitorSuggestError, setCompetitorSuggestError] = useState<SuggestFailure | null>(null);
  const [ecommerceDetected, setEcommerceDetected] = useState(false);
  const ecommerceSetup = useRef<Promise<void> | null>(null);
  // Rivals are looked for from Market's Continue on, beside the topics, so
  // they're ready by the last step (owner, 14 Dec 2026). The brand and market
  // they were asked for: asked again only when one of them changes.
  const competitorsAskedFor = useRef<string | null>(null);
  // The domains the last search suggested: dropped when the market changes.
  const competitorsSuggested = useRef<Set<string>>(new Set());
  // The search found an online store: Product Visibility goes on once the
  // prompts are saved, since it updates them one by one.
  const [ecommerceFound, setEcommerceFound] = useState(false);
  // How many rivals were ready before the last step: its green line.
  const [competitorsFoundEarly, setCompetitorsFoundEarly] = useState(0);
  const stepNow = useRef(step);
  const [competitorName, setCompetitorName] = useState('');
  const [competitorDomain, setCompetitorDomain] = useState('');
  const [savingCompetitors, setSavingCompetitors] = useState(false);
  const [competitorLoadingMsg, setCompetitorLoadingMsg] = useState('');
  const competitorMsgIdx = useRef(0);

  // Setup after purchase (cloud): the organization's plan is active or
  // trialing already, so setup has no plan step. Finish aligns the prompts to
  // the plan and starts the brand's first run (lib/onboarding/setup-after-purchase.ts).
  const [afterPurchase, setAfterPurchase] = useState(false);
  // The admin, who manages the plan: in setup after purchase, "Manage your
  // plan" puts setup off for a while and opens Billing.
  const [managesPlan, setManagesPlan] = useState(false);
  // Setup in two steps, brand and competitors (lib/onboarding/two-step-setup.ts):
  // the topics are saved behind them, and the prompts are picked on Prompt Suggestions.
  const [twoSteps, setTwoSteps] = useState(false);
  // The topics' save behind the competitors: whether the brand has topics once it ends.
  const topicsReady = useRef<Promise<boolean> | null>(null);
  // The organization's plan is a free trial: the prompt list says so.
  const [onTrial, setOnTrial] = useState(false);
  // The card's plan badge: a trial without a card (its limits, from the plan
  // it was started from), or the plan's name.
  const [trialLimited, setTrialLimited] = useState(false);
  const [trialPlan, setTrialPlan] = useState<'starter' | 'growth'>(NO_CARD_TRIAL.startPlan);
  const [orgPlan, setOrgPlan] = useState<PlanId | null>(null);
  const notePlan = (
    org: {
      plan?: string | null;
      trial_without_card?: boolean | null;
      no_card_trial_plan?: string | null;
    } | null,
  ) => {
    if (!org) return;
    if (org.plan) setOrgPlan(toPlanId(org.plan));
    setTrialLimited(Boolean(org.trial_without_card));
    if (org.no_card_trial_plan === 'starter' || org.no_card_trial_plan === 'growth') {
      setTrialPlan(org.no_card_trial_plan);
    }
  };

  // Setup after purchase whose plan lapsed meanwhile (a trial canceled, a
  // payment failed): setup's writes would refuse it, so nothing is written.
  // Billing opens for its admin, the read-only dashboard for anyone else
  // (planLapsed: neither layout sends them back). Read before each step's
  // writes; a plan that can't be read leaves it to the write.
  const leaveIfPlanLapsed = async (orgId: string | null | undefined): Promise<boolean> => {
    if (!afterPurchase || !orgId) return false;
    try {
      const { data: org, error } = await createClient()
        .from('organizations')
        .select('subscription_status, stripe_subscription_id')
        .eq('id', orgId)
        .single();
      if (
        error ||
        !org ||
        !planLapsed({
          cloud: isCloud(),
          subscriptionStatus: org.subscription_status,
          everSubscribed: Boolean(org.stripe_subscription_id),
        })
      ) {
        return false;
      }
    } catch {
      return false;
    }
    toast.error(tSetup('planLapsed'));
    window.location.href = managesPlan ? SETUP_BILLING_HREF : '/dashboard';
    return true;
  };

  // Plan step (cloud only)
  const [organizationId, setOrganizationId] = useState<string | null>(null);
  // A choice on the first screen waiting for its organization to be made:
  // the plan's button (and how it starts), or the sample brand.
  const [preparing, setPreparing] = useState<
    { planId: PlanId; mode: CheckoutMode } | 'demo' | null
  >(null);
  // The plan step as onboarding's first screen, the choice: the trial (or a
  // plan bought), then setup after purchase; or the sample brand, no setup.
  const [startFirst, setStartFirst] = useState(false);
  // Trial length when the plan step is reached; null once the organization has
  // had a subscription, which then only buys now (Checkout refuses its trial).
  const [trialDays, setTrialDays] = useState<number | null>(TRIAL_DAYS);
  // Whether that trial starts without a card (api/stripe/trial's `noCard`).
  const [noCard, setNoCard] = useState(false);
  // Whether api/stripe/trial has answered (or failed) since the step opened.
  const [trialAsked, setTrialAsked] = useState(false);
  // The first screen starts the no-card trial by itself (autoStartsTrial):
  // null until decided, 'starting' while it starts, 'off' once the choice
  // shows instead (no no-card trial today, or it was refused).
  const [autoStart, setAutoStart] = useState<'starting' | 'off' | null>(null);
  // The trial was found to take a card today (the day's no-card trials
  // started): asked again, the route's `noCard` doesn't count the day.
  const cardTrialToday = useRef(false);
  // How the plan starts, as on the plan dialog: one choice above the cards,
  // the first-month offer shown from the first frame (the person setting up
  // the workspace is its admin), its code checked once the step is reached.
  // Asked once the organization exists: the route reads its customer. On the
  // first screen, before a choice makes it, the configured offer shows, and
  // Checkout checks the code.
  const [offer, setOffer] = useFirstMonthOffer(
    firstMonthOfferOn(),
    step === PLAN_STEP && organizationId != null,
  );
  // The free trial first, while the workspace may have one: Monthly once
  // it's found used.
  const [choice, setChoice] = useStartChoice(trialDays != null, 'trial');
  // The plans' details (what each is for and includes), in the cards.
  const [planDetails, setPlanDetails] = useState(false);
  const { checkout, failed, start } = useStartCheckout({
    organizationId,
    period: choicePeriod(choice),
    // A canceled Checkout comes back to this step.
    returnTo: null,
    // Stripe turned the code down since it was checked: the plain prices.
    onCodeRefused: (code) => {
      setOffer(null);
      toast.error(tPlans('promo.invalid', { code: code.toUpperCase() }));
    },
    // Its trial is used after all: buying now is the way.
    onTrialUsed: () => {
      setTrialDays(null);
      setNoCard(false);
    },
    noCard,
  });

  // Asked again once the organization exists: the trial is its first
  // subscription's. A new person on the first screen, with none yet, may have
  // it; asked then too, for whether it starts without a card.
  useEffect(() => {
    if (step !== PLAN_STEP) return;
    let cancelled = false;
    fetch('/api/stripe/trial')
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { trialAvailable: boolean; trialDays: number; noCard?: boolean } | null) => {
        if (cancelled) return;
        if (body) {
          setTrialDays(body.trialAvailable ? body.trialDays : null);
          setNoCard(Boolean(body.trialAvailable && body.noCard) && !cardTrialToday.current);
        }
        setTrialAsked(true);
      })
      // Keeps the default copy; checkout itself decides whether there is a trial.
      .catch(() => {
        if (!cancelled) setTrialAsked(true);
      });
    return () => {
      cancelled = true;
    };
  }, [step, organizationId]);
  const [currentPlanId, setCurrentPlanId] = useState<PlanId>('starter');

  // Whether the organization has no demo brand yet: then the plan step starts
  // its setup ahead, so "Explore the demo" waits less.
  const [demoMissing, setDemoMissing] = useState(false);
  useEffect(() => {
    if (step !== PLAN_STEP || !organizationId) return;
    let cancelled = false;
    createClient()
      .from('brands')
      .select('id')
      .eq('organization_id', organizationId)
      .eq('is_demo', true)
      .limit(1)
      .then(({ data }) => {
        if (!cancelled) setDemoMissing(!data?.length);
      });
    return () => {
      cancelled = true;
    };
  }, [step, organizationId]);
  usePreloadDemo(step === PLAN_STEP && demoMissing);
  // The demo brand, the plan step's other way in: a small line under the
  // plans, so the free trial stays the main path. It runs the one explore
  // action, with its setup screen.
  const exploreDemo = useExploreDemo();

  // A new workspace's demo brand is built as soon as the organization exists,
  // while its admin sets up their own brand: the first build takes a few
  // seconds, and "Explore the demo" on the plan step then opens at once.
  const [demoAhead, setDemoAhead] = useState(false);
  useEffect(() => {
    if (!isCloud() || !organizationId) return;
    let cancelled = false;
    const supabase = createClient();
    void supabase.auth
      .getUser()
      .then(({ data: { user } }) =>
        user ? wantsDemoAhead(supabase, { organizationId, userId: user.id }) : false,
      )
      .catch(() => false)
      .then((wanted) => {
        if (!cancelled) setDemoAhead(wanted);
      });
    return () => {
      cancelled = true;
    };
  }, [organizationId]);
  usePreloadDemo(demoAhead);

  // What the dashboard preview shows when the plan step is reached by resuming
  // (a cancelled checkout, a lapsed trial) rather than by walking the steps, so
  // the wizard state it normally reads is empty. Kept apart from that state:
  // filling the real competitor list here would have Back → Finish save them again.
  const [resumedPreview, setResumedPreview] = useState<{
    brandName: string;
    domain: string;
    topics: string[];
    competitors: { name: string; domain: string }[];
  } | null>(null);
  // The own brand the plan step was resumed on (no wizard state then).
  const [resumedBrandId, setResumedBrandId] = useState<string | null>(null);

  // What the plan step's "Ready to track" says: the own brand's real setup,
  // read when the step is reached. Nothing is said until it is read.
  const planBrandId = createdBrand?.id ?? resumedBrandId;
  const [readyCounts, setReadyCounts] = useState<{
    prompts: number;
    topics: number;
    competitors: number;
  } | null>(null);
  useEffect(() => {
    if (step !== PLAN_STEP || !planBrandId) return;
    let cancelled = false;
    Promise.all([
      getTrackedPromptCount(planBrandId),
      getTopics(planBrandId),
      getCompetitors(planBrandId),
    ])
      .then(([prompts, topics, competitors]) => {
        if (!cancelled) {
          setReadyCounts({ prompts, topics: topics.length, competitors: competitors.length });
        }
      })
      // No line rather than a guessed one.
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [step, planBrandId]);

  // Self-host has no plan step, nor setup after purchase. The AI Traffic
  // snippet is no setup step: it is added later, from AI Traffic or Settings.
  const totalSteps = isCloud() && !afterPurchase ? PLAN_STEP : 5;
  const setupSteps = SETUP_STEPS.filter(
    (st) => st.step <= totalSteps && (!twoSteps || st.step === 1 || st.step === 5),
  );

  // Determine which scrapers/models are available based on the plan
  const currentPlan = getPlan(currentPlanId);
  const allowedScraperIds = currentPlan.limits.allowedScrapers;
  const activeScrapers = allowedScraperIds
    ? ALL_SCRAPERS.filter((s) => allowedScraperIds.includes(s.id))
    : ALL_SCRAPERS;
  const allowedModelIds = currentPlan.limits.allowedModels;
  const activeModels = allowedModelIds
    ? ALL_MODELS.filter((m) => allowedModelIds.includes(m.id))
    : ALL_MODELS;

  useEffect(() => {
    if (!loadingCompetitors) {
      competitorMsgIdx.current = 0;
      return;
    }
    setCompetitorLoadingMsg(tSetup(`setup.${COMPETITOR_LOADING_KEYS[0]}`));
    competitorMsgIdx.current = 0;

    const interval = setInterval(() => {
      competitorMsgIdx.current = (competitorMsgIdx.current + 1) % COMPETITOR_LOADING_KEYS.length;
      setCompetitorLoadingMsg(tSetup(`setup.${COMPETITOR_LOADING_KEYS[competitorMsgIdx.current]}`));
    }, 2500);

    return () => clearInterval(interval);
  }, [loadingCompetitors, tSetup]);

  // Auto-fetch topic suggestions when arriving at step 3 with none loaded:
  // coming back to setup with the brand saved but no topics yet. Saved topics
  // fill the list on resume, and step 2 → 3 starts its own fetch, which this
  // sees in flight. After a failure, the step's message and Try again stand.
  useEffect(() => {
    if (
      step === 3 &&
      !initialLoading &&
      !loadingTopics &&
      !topicSuggestError &&
      suggestedTopics.length === 0 &&
      createdBrand
    ) {
      fetchTopicSuggestions();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, initialLoading]);

  // Competitor suggestions for a setup resumed on Topics, Prompts or
  // Competitors with none loaded: Brand's Continue starts its own search,
  // which this sees asked for already.
  useEffect(() => {
    stepNow.current = step;
    if (
      step >= 3 &&
      step <= 5 &&
      !initialLoading &&
      !loadingCompetitors &&
      suggestedCompetitors.length === 0 &&
      competitorsAskedFor.current !== competitorsKey() &&
      createdBrand
    ) {
      fetchCompetitorSuggestions();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, initialLoading]);

  // Two steps, resumed on the competitors with no topics saved: they are
  // suggested and saved now. Brand's Continue starts its own, seen here.
  useEffect(() => {
    if (twoSteps && step === 5 && !initialLoading && createdBrand && !topicsReady.current) {
      void saveTopicsBehind(createdBrand.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, twoSteps, initialLoading]);

  // An online store: Product Visibility goes on once the prompts are saved
  // (step 5), whenever the search that found it ends.
  useEffect(() => {
    if (step === 5 && ecommerceFound && !ecommerceSetup.current) {
      // Kept, so Finish waits for it: it updates the prompts one by one.
      ecommerceSetup.current = turnOnProductVisibility();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, ecommerceFound]);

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

  // Resume logic: check existing state on mount
  useEffect(() => {
    async function checkResume() {
      // The organization's plan is active or trialing already: setup after
      // purchase. Set with the step the resume opens, so its first
      // onboarding_step_viewed carries it.
      let planActive = false;
      let role: string | null = null;
      // Who sets up, for which steps they get (two-step-setup.ts).
      let userId: string | null = null;
      let bringsPrompts = false;
      let hasPrompts = false;
      const inTwoSteps = () =>
        userId !== null && setsUpInTwoSteps({ userId, planActive, bringsPrompts, hasPrompts });
      try {
        const supabase = createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) return;
        userId = user.id;
        const tool = fromToolOf(user, document.cookie);
        bringsPrompts = tool !== null;
        setFromTool(tool);

        const { data: profile } = await supabase
          .from('profiles')
          .select('organization_id, onboarding_completed, role')
          .eq('id', user.id)
          .single();
        role = profile?.role ?? null;

        // Onboarded, in an organization. Onboarded with none (it couldn't be
        // made, or was left) goes on below, where setup makes one: the
        // dashboard would only send them back here.
        if (profile?.onboarding_completed && profile.organization_id) {
          // Setup after purchase, due or left unfinished, goes on below too.
          let setupOpens = false;
          if (isCloud()) {
            // Check subscription status — if not active/trialing, show plan selection
            const { data: org } = await supabase
              .from('organizations')
              .select(
                'subscription_status, plan, stripe_subscription_id, trial_without_card, no_card_trial_plan',
              )
              .eq('id', profile.organization_id)
              .single();
            if (org?.plan) setCurrentPlanId(toPlanId(org.plan));
            notePlan(org);
            const subStatus = org?.subscription_status;
            setOnTrial(subStatus === 'trialing');
            if (subStatus !== 'active' && subStatus !== 'trialing') {
              setOrganizationId(profile.organization_id);
              // No plan ever and no brand of its own (the sample brand
              // explored from the choice, and back here): the choice again,
              // as the first screen. A brand set up under the old order:
              // the plan step after it, with the brand, as before.
              const ownBrands = await countPlanBrands(supabase, profile.organization_id).catch(
                () => null,
              );
              if (
                opensOnStartChoice({
                  cloud: true,
                  hasOrganization: true,
                  role: profile.role,
                  subscriptionStatus: subStatus,
                  everSubscribed: Boolean(org?.stripe_subscription_id),
                  ownBrands,
                })
              ) {
                setStartFirst(true);
              } else {
                void loadResumedPreview(profile.organization_id);
              }
              setStep(PLAN_STEP);
              setInitialLoading(false);
              return;
            }
            // Setup after purchase: the plan is active, the organization has
            // no brand of its own, or its one brand was left part-way (read
            // from its data, as the dashboard's layout reads it, so setup
            // opens where it stands and never bounces back), for someone who
            // can set one up.
            const gate = { cloud: true, subscriptionStatus: subStatus, role: profile.role };
            setupOpens = needsSetupAfterPurchase({
              ...gate,
              progress: await readSetupProgress(supabase, profile.organization_id),
            });
          }
          if (!setupOpens) {
            router.push('/dashboard');
            router.refresh();
            return;
          }
        }

        // A new admin on the cloud: the choice first. Its organization is
        // made once a choice is made (choiceOrganization), not on opening, so
        // someone who opens onboarding and leaves (before accepting an
        // invitation, say) leaves no workspace behind. Until then the screen
        // needs none: a new person may have the free trial, and the demo
        // brand's setup starts ahead once the organization exists.
        if (
          profile &&
          !profile.organization_id &&
          opensOnStartChoice({ cloud: isCloud(), hasOrganization: false, role: profile.role })
        ) {
          setStartFirst(true);
          setStep(PLAN_STEP);
          return;
        }

        if (profile?.organization_id) {
          setOrganizationId(profile.organization_id);
          // On the cloud, a plan bought before setup (setup after purchase,
          // resumed or just bought from the choice): Finish then starts
          // tracking, with no plan step, and the prompts are made for the
          // plan's engines. No plan ever: the choice may come first (below).
          // A plan that lapsed after a subscription opens the dashboard
          // read-only instead, Billing included (planLapsed): setup's writes
          // would refuse it.
          let subscriptionStatus: string | null = null;
          let everSubscribed = false;
          if (isCloud()) {
            const { data: org } = await supabase
              .from('organizations')
              .select(
                'subscription_status, plan, stripe_subscription_id, trial_without_card, no_card_trial_plan',
              )
              .eq('id', profile.organization_id)
              .single();
            subscriptionStatus = org?.subscription_status ?? null;
            setOnTrial(subscriptionStatus === 'trialing');
            notePlan(org);
            everSubscribed = Boolean(org?.stripe_subscription_id);
            if (org && planLapsed({ cloud: true, subscriptionStatus, everSubscribed })) {
              router.push('/dashboard');
              router.refresh();
              return;
            }
            if (isSubscriptionActive(org?.subscription_status)) {
              planActive = true;
              if (org?.plan) setCurrentPlanId(toPlanId(org.plan));
            }
          }
          // The person's own brand: the demo brand may be built already (demo ahead).
          const { data: brands } = await supabase
            .from('brands')
            .select('*, brand_domains(*)')
            .eq('organization_id', profile.organization_id)
            .eq('is_demo', false)
            .limit(1);

          if (brands?.length) {
            const b = brands[0];
            const mapped: Brand = {
              id: b.id,
              organizationId: b.organization_id,
              name: b.name,
              slug: b.slug,
              logoUrl: b.logo_url ?? undefined,
              industry: b.industry ?? undefined,
              description: b.description ?? undefined,
              region: b.region ?? undefined,
              state: b.state ?? undefined,
              language: b.language ?? undefined,
              shoppingModeEnabled: !!b.shopping_mode_enabled,
              isActive: (b as { is_active?: boolean }).is_active ?? true,
              domains: (b.brand_domains || []).map((d: Record<string, unknown>) => ({
                id: d.id as string,
                brandId: d.brand_id as string,
                domain: d.domain as string,
                country: (d.country as string) ?? undefined,
                isPrimary: d.is_primary as boolean,
              })),
              createdAt: b.created_at,
              updatedAt: b.updated_at,
            };
            setCreatedBrand(mapped);
            addBrand(mapped);
            setActiveBrand(mapped.id);
            setBrandName(mapped.name);
            setWebsite(mapped.domains[0]?.domain || '');
            setDescription(mapped.description || '');
            pickRegion(mapped.region || 'US');
            setUsState(mapped.state || '');
            pickLanguage(mapped.language || 'en');

            const topics = await getTopics(mapped.id);
            if (topics.length > 0 || importSkipped(mapped.id)) setImportAsked(true);
            const { data: promptSets } =
              topics.length > 0
                ? await supabase.from('prompt_sets').select('id').eq('brand_id', mapped.id)
                : { data: null };
            hasPrompts = (promptSets?.length ?? 0) > 0;
            if (topics.length > 0) {
              setSuggestedTopics(topics.map((t) => t.name));
              setSelectedTopics(new Set(topics.map((t) => t.name)));
            }
            if (hasPrompts || inTwoSteps()) {
              // Prompts exist, or are picked after setup: the competitors.
              const existingCompetitors = await getCompetitors(mapped.id);
              if (existingCompetitors.length > 0) {
                setSuggestedCompetitors(
                  existingCompetitors.map((c) => ({
                    name: c.name,
                    domain: c.domain,
                    selected: true,
                  })),
                );
              }
              if (topics.length > 0) topicsReady.current = Promise.resolve(true);
              setStep(5);
            } else {
              setStep(3);
            }
          } else if (
            // The organization made on the choice screen, no plan and no
            // brand yet (a reload, a canceled Checkout): the choice again.
            opensOnStartChoice({
              cloud: isCloud(),
              hasOrganization: true,
              role: profile.role,
              subscriptionStatus,
              everSubscribed,
              ownBrands: brands ? 0 : null,
            })
          ) {
            setStartFirst(true);
            setStep(PLAN_STEP);
          }
        }
      } catch (err) {
        console.error('Resume check failed:', err);
      } finally {
        if (planActive) {
          setAfterPurchase(true);
          setManagesPlan(canManagePlan(role));
        }
        setTwoSteps(inTwoSteps());
        setInitialLoading(false);
      }
    }
    checkResume();
  }, [router, addBrand, setActiveBrand, pickRegion, pickLanguage]);

  // Fire `onboarding_step_viewed` whenever the wizard advances (or resumes).
  // This is the funnel surface — PostHog will compute drop-off between any
  // two adjacent step_viewed events without us needing per-step columns.
  // In setup after purchase, the same events with setup_after_purchase; the
  // choice as the first screen is the plan step with position: 'first'. Once
  // the resume has decided the step, so a step never shown isn't counted.
  useEffect(() => {
    if (initialLoading) return;
    const stepName = ONBOARDING_STEP_NAMES[step];
    if (stepName) {
      track('onboarding_step_viewed', {
        step,
        step_name: stepName,
        ...setupFlowProps(afterPurchase, twoSteps),
        ...startPositionProps(startFirst && step === PLAN_STEP),
      });
    }
  }, [step, afterPurchase, twoSteps, startFirst, initialLoading]);

  const domain = website
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .trim();

  // ── Step 1 → Step 3 transition: create org + brand (the market is on step 1) ──

  const handleCreateOrgAndBrand = async () => {
    setIsLoading(true);
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error(tSetup('setup.notAuthenticated'));

      // The organization: the one made on the choice screen or resumed, or
      // made now, named after the brand (a self-hosted install: no choice).
      const { id: orgId, created: orgCreated } = await ensureOrganization(
        supabase,
        user.id,
        brandName,
      );

      setOrganizationId(orgId);

      // Topics suggested in another language or market are asked again.
      let askTopics = suggestedTopics.length === 0;
      let brandId = createdBrand?.id;
      // Create brand if not already created
      if (!createdBrand) {
        // Setup after purchase: never with a plan that lapsed meanwhile.
        // Onboarding stays as it is: a setup left half-way resumes from the
        // brand's own data (readSetupProgress).
        if (await leaveIfPlanLapsed(orgId)) return;
        // logo_url starts null — BrandAvatar derives the favicon at render time.
        const result = await createBrand({
          organizationId: orgId,
          name: brandName.trim(),
          description: description.trim() || undefined,
          region,
          state: region === 'US' ? usState || undefined : undefined,
          language,
          domains: domain ? [{ domain, isPrimary: true }] : [],
          browserTimeZone: viewerTimeZone(),
        });
        if ('error' in result) {
          toast.error(serverError(result, result.error));
          return;
        }
        const { brand } = result;
        // A workspace made on the choice screen takes its first brand's name,
        // as one made here does.
        if (!orgCreated && isCloud()) {
          await nameWorkspaceFromBrand(supabase, orgId, {
            placeholder: workspacePlaceholder,
            brandName: brand.name,
          });
        }

        brandId = brand.id;
        setCreatedBrand(brand);
        addBrand(brand);
        setActiveBrand(brand.id);
        void detectBrandType(brand.id);
        track('onboarding_brand_created', {
          region: brand.region,
          ...setupFlowProps(afterPurchase, twoSteps),
        });
        setPersonProperties({
          region: brand.region,
          language: brand.language,
        });
      } else {
        // Back → Continue: the brand is updated in place with what changed,
        // as Add Brand does (#447). Kept only in this page before, a market or
        // language changed on the way back never reached the brand, and
        // everything generated later (prompt suggestions, content) used the
        // first pass's language.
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
        if (brand.language !== createdBrand.language || brand.region !== createdBrand.region) {
          // What came from another tool's file is the person's own: it stays, in any language.
          const own = topicPrompts
            .map((g) => ({ ...g, prompts: g.prompts.filter((p) => p.fromFile) }))
            .filter((g) => g.prompts.length > 0);
          broughtTopics.current = own.map((g) => g.topic);
          setSuggestedTopics(broughtTopics.current);
          // The prompts made already go too: they are written again, in the new language.
          setTopicPrompts(own);
          askTopics = true;
        }
        setCreatedBrand(brand);
        updateBrandInStore(brand.id, brand);
      }

      setStep(twoSteps ? 5 : 3);

      // Auto-suggest topics: to pick on their step, or saved behind the competitors.
      if (askTopics) {
        if (twoSteps && brandId) void saveTopicsBehind(brandId);
        else fetchTopicSuggestions();
      }
      // And look for rivals now, side by side, unless they were asked for
      // this brand and market already.
      if (competitorsAskedFor.current !== competitorsKey()) {
        // Another market's suggestions go; competitors typed in stay.
        const old = competitorsSuggested.current;
        setSuggestedCompetitors((prev) => prev.filter((c) => c.fromFile || !old.has(c.domain)));
        fetchCompetitorSuggestions();
      }
    } catch (err) {
      toast.error(caughtError(err, tSetup('setup.createBrandFailed')));
    } finally {
      setIsLoading(false);
    }
  };

  // ── Topic suggestion ──

  /**
   * Two steps: the topics suggested for the brand are all saved, with nothing
   * to pick, while the person picks competitors; Finish waits for it. One
   * after another when asked again (another language), since a save replaces
   * the brand's topics. False when none could be suggested or saved.
   */
  const saveTopicsBehind = (brandId: string) => {
    const before = topicsReady.current ?? Promise.resolve(false);
    const ready = before.then(async () => {
      try {
        const { topics } = await suggestTopics({
          brandName: brandName.trim(),
          description: description.trim(),
          website: domain,
          language,
        });
        if (topics.length === 0) return false;
        await createTopics(brandId, topics);
        savedTopics.current = topics;
        setSuggestedTopics(topics);
        setSelectedTopics(new Set(topics));
        return true;
      } catch (err) {
        console.error('Topic suggestion error:', err);
        setTopicSuggestError(suggestFailure(err));
        return false;
      }
    });
    topicsReady.current = ready;
    return ready;
  };

  const fetchTopicSuggestions = async () => {
    setLoadingTopics(true);
    setTopicSuggestError(null);
    try {
      const { topics } = await suggestTopics({
        brandName: brandName.trim(),
        description: description.trim(),
        website: domain,
        language,
      });
      const own = broughtTopics.current;
      const names = new Set(own.map((name) => name.toLowerCase()));
      setSuggestedTopics([...own, ...topics.filter((name) => !names.has(name.toLowerCase()))]);
      // All six come ticked: untick the ones you don't want. With topics from
      // another tool's file, those are ticked and the suggestions wait below.
      setSelectedTopics(new Set(own.length > 0 ? own : topics));
    } catch (err) {
      console.error('Topic suggestion error:', err);
      setTopicSuggestError(suggestFailure(err));
    } finally {
      setLoadingTopics(false);
    }
  };

  /** Another tool's file (#3841): its topics, prompts and competitors, ticked on their steps. */
  const bringFromTool = ({ prompts, competitors }: CollectedImport) => {
    if (prompts.length > 0) {
      const { groups, topics } = bringPrompts(
        topicPrompts,
        prompts,
        suggestedTopics,
        tSetup('bring.noTopic'),
      );
      // The first file's topics replace the ticks on the suggestions; a second one adds its own.
      const own = [...new Set([...broughtTopics.current, ...topics])];
      const keep = broughtTopics.current.length > 0 ? [...selectedTopics] : [];
      broughtTopics.current = own;
      setTopicPrompts(groups);
      setSuggestedTopics((prev) => [...own, ...prev.filter((name) => !own.includes(name))]);
      setSelectedTopics(new Set([...keep, ...topics]));
    }
    setSuggestedCompetitors((prev) => bringCompetitors(prev, competitors));
    track('onboarding_brought_from_tool', {
      prompts: prompts.length,
      competitors: competitors.length,
      ...setupFlowProps(afterPurchase, twoSteps),
    });
    toast.success(
      tSetup('bring.added', { prompts: prompts.length, competitors: competitors.length }),
    );
  };

  /** The import before the topics, done with: used, or skipped. */
  const leaveImport = (how: 'brought' | 'skipped') => {
    setImportAsked(true);
    if (how === 'brought' || !createdBrand) return;
    rememberImportSkipped(createdBrand.id);
    track('onboarding_import_skipped', {
      from_tool: fromTool?.id,
      ...setupFlowProps(afterPurchase, twoSteps),
    });
  };

  const toggleTopic = (topic: string) => {
    setSelectedTopics((prev) => {
      const next = new Set(prev);
      if (next.has(topic)) {
        next.delete(topic);
      } else if (next.size < SETUP_TOPICS_MAX) {
        next.add(topic);
      }
      return next;
    });
  };

  // What Continue takes along: the ticks, and a topic still sitting in the
  // field. Someone who typed theirs and never pressed "+" isn't stuck.
  const chosenTopics = addTopicChoice(suggestedTopics, selectedTopics, customTopic);
  const topicsFull = selectedTopics.size >= SETUP_TOPICS_MAX;

  const addCustomTopic = () => {
    if (!customTopic.trim() || topicsFull) return;
    setSuggestedTopics(chosenTopics.listed);
    setSelectedTopics(chosenTopics.selected);
    setCustomTopic('');
  };

  // ── Step 3 → Step 4: generate prompts from topics ──

  const handleGeneratePrompts = async () => {
    if (!createdBrand) return;
    if (await leaveIfPlanLapsed(createdBrand.organizationId)) return;
    setLoadingPrompts(true);
    setTopicSaveError(false);
    setPromptGenError(null);
    addCustomTopic();
    const topicNames = Array.from(chosenTopics.selected);
    // Back on Topics, then Continue (owner, 12 Dec 2026): the prompts made
    // already stay as they are, ticks and prompts typed in with them, and
    // only topics with none yet get new ones. Writing them all again lost
    // the person's choices and spent another of the day's generations.
    const toWrite = topicsWithoutPrompts(topicPrompts, topicNames);

    // Save topics to DB first, with its own error handling. createTopics
    // deletes the brand's existing topics before inserting the new ones, so
    // a failure here must keep the user on this step to retry rather than
    // falling through to the prompt-generation catch below — otherwise the
    // brand is left with zero topics while the wizard blames prompt
    // generation and advances anyway. The same topics saved already are
    // left as they are.
    if (!sameTopics(savedTopics.current, topicNames)) {
      // Until saved: a failure may have deleted the old ones.
      savedTopics.current = null;
      try {
        await createTopics(createdBrand.id, topicNames);
        savedTopics.current = topicNames;
      } catch (err) {
        console.error('Topic save error:', err);
        setTopicSaveError(true);
        setLoadingPrompts(false);
        return;
      }
    }

    try {
      // The plan's room, read alongside: the prompts ticked at first fit in
      // it, so none start out waiting for a spot. Unread, 15 as usual.
      // Written Mixed (owner, 11 Dec 2026): a third of each funnel stage,
      // each prompt labelled Learn · TOFU, Compare · MOFU or Choose · BOFU.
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
            },
            toWrite,
            { stage: 'balanced' },
          ),
          promptCapacity ?? getPromptCapacity(createdBrand.id).catch(() => null),
        ]);
        written = generated;
        capacity = read;
        if (read) setPromptCapacity(read);
      }
      setTopicPrompts(keepTopicPrompts(topicPrompts, topicNames, written, promptRoom(capacity)));
      track('onboarding_step_completed', {
        step: 3,
        step_name: 'topics',
        topic_count: selectedTopics.size,
        ...setupFlowProps(afterPurchase, twoSteps),
      });
      setStep(4);
    } catch (err) {
      console.error('Prompt generation error:', err);
      // #379 — don't strand the user on the topics step behind a bare toast:
      // advance with empty groups for the topics with no prompts (the ones
      // made already stay) so the manual add inputs are usable, and explain
      // inline. Continue stays disabled until a prompt is ticked.
      setPromptGenError(suggestFailure(err));
      setTopicPrompts(keepTopicPrompts(topicPrompts, topicNames));
      setStep(4);
    } finally {
      setLoadingPrompts(false);
    }
  };

  // ── Step 4 → Step 5: save prompts + fetch competitors ──

  const handleSavePromptsAndContinue = async () => {
    if (!createdBrand) return;
    if (await leaveIfPlanLapsed(createdBrand.organizationId)) return;
    setIsLoading(true);
    setSaveError(null);
    try {
      const allPrompts = topicPrompts.flatMap((tp) =>
        tp.prompts
          .filter((p) => p.picked)
          .map((pick) => ({ ...pick, addedFrom: pickOrigin(pick, tp.topic) }))
          .map(({ text, stage, tags, regions, addedFrom }) => ({
            text,
            category: tp.topic,
            platforms: activeScrapers.map((s) => s.id),
            models: activeModels.map((m) => m.id),
            isActive: true,
            // The stage it was written for, kept on the prompt (00610).
            funnelStage: stage ?? null,
            addedFrom,
            ...(tags ? { tags } : {}),
            ...(regions ? { regions } : {}),
          })),
      );

      if (allPrompts.length === 0) {
        setSaveError(tSetup('setup.addPrompt'));
        setIsLoading(false);
        return;
      }

      const result = await savePromptSet({
        brandId: createdBrand.id,
        name: 'Onboarding Prompts',
        prompts: allPrompts,
      });
      if ('error' in result) {
        // No technical toasts on this step: actionable failures (plan limit)
        // show verbatim inline, anything else gets a friendly retry message.
        setSaveError(
          result.code === 'plan_limit' ? result.error : tSetup('setup.savePromptsFailed'),
        );
        return;
      }
      track('onboarding_prompts_saved', {
        count: allPrompts.length,
        ...setupFlowProps(afterPurchase, twoSteps),
      });
      track('onboarding_step_completed', {
        step: 4,
        step_name: 'prompts',
        prompt_count: allPrompts.length,
        topic_count: topicPrompts.length,
        ...setupFlowProps(afterPurchase, twoSteps),
      });

      setStep(5);
      // Asked for at Market's Continue: shown as they come. Asked again
      // after a failure.
      if (competitorsAskedFor.current !== competitorsKey()) fetchCompetitorSuggestions();
    } catch {
      setSaveError(tSetup('setup.savePromptsFailed'));
    } finally {
      setIsLoading(false);
    }
  };

  // ── Competitor suggestion ──

  /** The brand and market a competitor search is for. */
  const competitorsKey = () => [brandName.trim(), domain, language, region].join('|');

  const fetchCompetitorSuggestions = async () => {
    const key = competitorsKey();
    competitorsAskedFor.current = key;
    setLoadingCompetitors(true);
    setCompetitorSuggestError(null);
    setCompetitorsFoundEarly(0);
    try {
      const { competitors, isEcommerce } = await suggestCompetitors({
        brandName: brandName.trim(),
        description: description.trim(),
        website: domain,
        language,
        region,
      });
      // A newer search, for another market, replaced this one.
      if (competitorsAskedFor.current !== key) return;
      competitorsSuggested.current = new Set(
        mergeCompetitorSuggestions([], competitors).map((c) => c.domain),
      );
      setSuggestedCompetitors((prev) => mergeCompetitorSuggestions(prev, competitors));
      if (stepNow.current < 5) setCompetitorsFoundEarly(competitors.length);
      if (isEcommerce) setEcommerceFound(true);
    } catch (err) {
      if (competitorsAskedFor.current !== key) return;
      console.error('Competitor suggestion error:', err);
      setCompetitorSuggestError(suggestFailure(err));
      // Asked again on the way to the last step, or with Try again.
      competitorsAskedFor.current = null;
    } finally {
      if (competitorsAskedFor.current === key || competitorsAskedFor.current === null) {
        setLoadingCompetitors(false);
      }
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
      track('onboarding_site_type_detected', { site_type: siteType });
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
      track('onboarding_ecommerce_detected');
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
    if (duplicate) toast.info(tSetup('setup.alreadyInList', { name: duplicate.name }));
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

  // ── Step 5: final save ──

  const handleFinish = async () => {
    if (!createdBrand) return;
    const selected = takePendingCompetitor().filter((c) => c.selected);
    if (selected.length === 0) {
      toast.error(tSetup('setup.addCompetitor'));
      return;
    }

    setSavingCompetitors(true);
    try {
      // Shopping mode first, if it is still going on: the first run should
      // track ChatGPT Shopping on every prompt, not some of them.
      await ecommerceSetup.current;
      if (await leaveIfPlanLapsed(createdBrand.organizationId)) return;
      // Two steps: the questions are written under the brand's topics. With
      // none, the person names them on the Topics step, and setup goes on in
      // its longer way. Before anything is saved, so a setup left there resumes.
      if (twoSteps && !(await topicsReady.current)) {
        setTwoSteps(false);
        setStep(3);
        setSavingCompetitors(false);
        return;
      }
      // Save selected competitors
      await Promise.all(
        selected.map((c) => addCompetitor(createdBrand.id, { name: c.name, domain: c.domain })),
      );

      // Setup after purchase: the plan is active already, so the server ends
      // setup (the prompts aligned to the plan, the brand's first run
      // started, onboarding marked completed) and the dashboard shows the
      // run, as after a purchase. A plan found not active any more: lapsed
      // after a subscription, the read-only dashboard (Billing for its
      // admin); else the plan step below, as setup without a plan does.
      if (afterPurchase) {
        const finished = await (
          twoSteps
            ? finishSetupAfterPurchase(createdBrand.id, { startTracking: false })
            : finishSetupAfterPurchase(createdBrand.id)
        ).catch(() => null);
        if (finished?.ok) {
          track('onboarding_step_completed', {
            step: 5,
            step_name: 'competitors',
            competitor_count: selected.length,
            ...setupFlowProps(true, twoSteps),
          });
          track('onboarding_finished', { paid: true, ...setupFlowProps(true, twoSteps) });
          setPersonProperties({ onboarding_completed: true, ...setupFlowProps(true, twoSteps) });
          toast.success(tSetup('setup.setupComplete'));
          // A full page navigation, as below: the layout reads the fresh flag.
          window.location.href = twoSteps ? TWO_STEP_LANDING : setupLanding(finished.jobId);
          return;
        }
        if (finished?.reason !== 'no_plan') throw new Error(tSetup('finishFailed'));
        if (await leaveIfPlanLapsed(createdBrand.organizationId)) return;
        setAfterPurchase(false);
      }

      // Mark onboarding as complete
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        await supabase.from('profiles').update({ onboarding_completed: true }).eq('id', user.id);
      }

      const competitorCount = selected.length;
      track('onboarding_step_completed', {
        step: 5,
        step_name: 'competitors',
        competitor_count: competitorCount,
        ...setupFlowProps(false, twoSteps),
      });
      setPersonProperties({
        onboarding_completed: true,
      });

      // Cloud mode → subscription step (tracking triggered after payment)
      if (isCloud()) {
        setSavingCompetitors(false);
        toast.success(tSetup('saved', { trial: trialDays != null ? 'yes' : 'no' }));
        setStep(PLAN_STEP);
        return;
      }

      track('onboarding_finished', { paid: false, ...setupFlowProps(false, twoSteps) });

      // Two steps: tracking starts with the first prompt picked there.
      if (twoSteps) {
        window.location.href = TWO_STEP_LANDING;
        return;
      }

      // Self-hosted: trigger tracking immediately
      try {
        const { jobId } = await triggerTrackingCheck(createdBrand.id);
        localStorage.setItem(
          'aeo:tracking-job',
          JSON.stringify({
            jobId,
            brandId: createdBrand.id,
            startedAt: Date.now(),
          }),
        );
      } catch {
        // Non-critical — tracking will run on schedule
      }

      // Volumes run alongside the scrape rather than waiting for someone to
      // find the Analyze button. The cloud flow returns above and gets this
      // from the Stripe success route once the plan is confirmed.
      await bootstrapBrandVolumes(createdBrand.id);

      toast.success(tSetup('setup.setupComplete'));

      // Full page navigation bypasses Next.js router cache, ensuring
      // the server-side layout reads the fresh onboarding_completed flag.
      // /dashboard opens the person's start page.
      window.location.href = '/dashboard';
    } catch (err) {
      toast.error(caughtError(err, tSetup('setup.saveCompetitorsFailed')));
      setSavingCompetitors(false);
    }
  };

  // Setup after purchase, put off for half an hour: Billing opens (a full
  // page navigation, so the dashboard's layout reads the cookie), where the
  // admin can change or cancel the plan before setting up a brand.
  const openBillingFirst = () => {
    document.cookie = setupDeferredCookie({ secure: window.location.protocol === 'https:' });
    track('onboarding_manage_plan_opened', { step, ...setupFlowProps(true, twoSteps) });
    window.location.href = SETUP_BILLING_HREF;
  };

  // The organization a choice goes on with (Checkout or the sample brand):
  // the person's, or made now with their own session, named for now (the
  // brand step names it after the brand). ensureOrganization makes one only:
  // a second click, another tab or a reload finds it. Null, with the error
  // said, when it couldn't be made: the choice stays, and nothing else is
  // written.
  const choiceOrganization = async (): Promise<string | null> => {
    if (organizationId) return organizationId;
    try {
      // From the server: a network that blocks the database's address lets
      // our own site through (a browser write there failed to fetch).
      const { id } = await ensureMyOrganization(workspacePlaceholder);
      setOrganizationId(id);
      return id;
    } catch (err) {
      console.error('Could not make the organization:', err);
      toast.error(workspaceFailed);
      return null;
    }
  };

  // ── Plan step: Stripe checkout ──

  // The choice made above the cards: the free trial, or bought now (monthly
  // with the first-month offer while it's on, or a year); a card either way.
  // The events carry the choice (trial, monthly, yearly), and position:
  // 'first' on the first screen.
  const handleCheckout = async (planId: PlanId, mode: CheckoutMode) => {
    if (checkout || preparing) return;
    // The first screen makes the organization now, for Checkout.
    setPreparing({ planId, mode });
    const orgId = await choiceOrganization();
    setPreparing(null);
    if (!orgId) return;
    const chosen = { choice: startChoiceName(choice), ...startPositionProps(startFirst) };
    track('onboarding_step_completed', {
      step: PLAN_STEP,
      step_name: 'plan',
      plan_id: planId,
      ...chosen,
    });
    track('onboarding_plan_selected', { plan_id: planId, checkout_mode: mode, ...chosen });
    setPersonProperties({
      intended_plan: planId,
    });
    void start(planId, mode, checkoutCode(choice, offer), orgId);
  };

  // The first screen with a no-card trial today: no choice to make. The
  // workspace is made and Growth's trial starts without a card (the owner,
  // 2026-12-07: it tracks AI Overviews too), then setup after purchase; the
  // plan is chosen in the trial's band or at its end. Anything else (the
  // day's no-card trials started, the trial used, a refusal, no answer)
  // shows the choice as before, the refusal said there when it is ours to
  // say (a work e-mail) by the person's own click. Events as the trial's
  // button, with entry: 'auto'.
  const autoStartTrial = async () => {
    setAutoStart('starting');
    const orgId = await choiceOrganization();
    if (!orgId) {
      setAutoStart('off');
      return;
    }
    const planId: PlanId = NO_CARD_TRIAL.startPlan;
    const chosen = {
      choice: startChoiceName('trial'),
      entry: 'auto',
      ...startPositionProps(true),
    };
    track('onboarding_step_completed', {
      step: PLAN_STEP,
      step_name: 'plan',
      plan_id: planId,
      ...chosen,
    });
    track('onboarding_plan_selected', { plan_id: planId, checkout_mode: 'trial', ...chosen });
    setPersonProperties({ intended_plan: planId });
    const outcome = await startNoCardTrial(planId, orgId);
    if (outcome.kind === 'started') {
      window.location.href = outcome.url;
      // No reset: the page is leaving for the workspace.
      return;
    }
    if (outcome.kind === 'card') {
      cardTrialToday.current = true;
      setNoCard(false);
    }
    if (outcome.kind === 'refused' && outcome.code === 'trial_unavailable') {
      setTrialDays(null);
      setNoCard(false);
    }
    setAutoStart('off');
  };

  useEffect(() => {
    if (step !== PLAN_STEP || !startFirst || !trialAsked || autoStart !== null) return;
    if (!autoStartsTrial({ noCard, trialOffered: trialDays != null })) {
      setAutoStart('off');
      return;
    }
    void autoStartTrial();
    // autoStartTrial reads the state named here; it runs once (autoStart set).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, startFirst, trialAsked, autoStart, noCard, trialDays]);

  // The sample brand, the plan step's other way in (choice: 'demo', from the
  // line under the plans: entry 'link'). From the
  // first screen it needs no setup: onboarding is marked completed first, so
  // the dashboard opens on the demo, read-only (a workspace that never had a
  // plan, with its demo brand). Its own brand is set up once a plan is bought.
  // Only with the organization, made now if need be: without one the demo
  // can't be made, and an onboarding marked completed with no organization
  // would bounce between the dashboard and here. Then the error is said, the
  // choice stays, and nothing is written.
  const handleExploreDemo = async () => {
    if (exploreDemo.opening || preparing) return;
    if (startFirst) {
      setPreparing('demo');
      const orgId = await choiceOrganization();
      if (!orgId) {
        setPreparing(null);
        return;
      }
      const done = await markMyOnboardingCompleted().catch(() => false);
      setPreparing(null);
      if (!done) {
        toast.error(tExplore('failed'));
        return;
      }
    }
    track('onboarding_step_completed', {
      step: PLAN_STEP,
      step_name: 'plan',
      choice: startChoiceName('demo'),
      entry: 'link',
      ...startPositionProps(startFirst),
    });
    void exploreDemo.explore();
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

  const broughtTexts = useMemo(
    () => topicPrompts.flatMap((g) => g.prompts.map((p) => p.text)),
    [topicPrompts],
  );
  // The ticked prompts: only those are saved, and they count toward the plan.
  const totalPrompts = pickedCount(topicPrompts);
  // Prompts this brand may track before hitting the org's plan cap (null =
  // unknown or unlimited); past it, the rest are saved waiting for a spot
  // (savePromptSet), as on a new brand's wizard, and a note says how many.
  const promptLimit = promptRoom(promptCapacity);
  const overPrompts = waitingPicks(topicPrompts, promptLimit);

  async function loadResumedPreview(orgId: string) {
    try {
      const supabase = createClient();
      // The person's own brand, not the demo brand they may have explored.
      const { data: brands } = await supabase
        .from('brands')
        .select('id, name, brand_domains(domain, is_primary)')
        .eq('organization_id', orgId)
        .eq('is_demo', false)
        .limit(1);
      const b = brands?.[0];
      if (!b) return;
      setResumedBrandId(b.id);
      const domains = (b.brand_domains ?? []) as { domain: string; is_primary: boolean }[];
      const [topics, competitors] = await Promise.all([getTopics(b.id), getCompetitors(b.id)]);
      setResumedPreview({
        brandName: b.name,
        domain: (domains.find((d) => d.is_primary) ?? domains[0])?.domain ?? '',
        topics: topics.map((t) => t.name),
        competitors: competitors.map((c) => ({ name: c.name, domain: c.domain })),
      });
    } catch {
      // Decoration only — the plan step works the same with an empty preview.
    }
  }

  // The plan's AI platforms: a trial without a card tracks its own few.
  const planPlatformIds: readonly string[] =
    onTrial && trialLimited
      ? trialPlan === 'growth'
        ? NO_CARD_TRIAL.growthScrapers
        : (PLANS.starter.limits.allowedScrapers ?? [])
      : activeScrapers.map((s) => s.id);
  // The AI platforms by name, once each (chatgpt-web and chatgpt-api are one).
  const platformNames = [...new Set(planPlatformIds.map((id) => resolveAIProvider(id, id)))].map(
    (p) => getAIProviderDisplayName(p),
  );
  // A count in the setup bar, its number in bold.
  const bold = (chunks: ReactNode) => <b className="font-semibold text-foreground">{chunks}</b>;

  const renderStep = () => {
    // ── Loading state ──

    if (initialLoading) {
      return (
        <div className="flex h-64 items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      );
    }

    // ── Step 1: Brand and market ──

    if (step === 1) {
      const brandFilled = brandName.trim() !== '';
      const websiteFilled = website.trim() !== '';
      const brandReady = brandFilled && websiteFilled;
      return (
        <SetupStep
          summary={
            brandReady ? (
              <span className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                <Check className="size-3.5 shrink-0" aria-hidden />
                {tBar(twoSteps ? 'brandReadyCompetitors' : 'brandReady')}
              </span>
            ) : (
              <>
                <Info className="size-3.5 shrink-0" aria-hidden />
                {tBar('brandNeeded')}
              </>
            )
          }
          action={
            <Button
              className={SETUP_ACTION_CLASS}
              disabled={!brandReady || isLoading}
              onClick={() => {
                track('onboarding_step_completed', {
                  step: 1,
                  step_name: 'brand_setup',
                  brand_name: brandName.trim(),
                  brand_domain: domain,
                  has_description: description.trim().length > 0,
                  region,
                  language,
                  ...setupFlowProps(afterPurchase, twoSteps),
                });
                setPersonProperties({
                  company_url: domain,
                });
                void handleCreateOrgAndBrand();
              }}
            >
              {isLoading ? (
                <>
                  <Loader2 className="me-2 h-4 w-4 animate-spin" />
                  {tSetup('setup.settingUp')}
                </>
              ) : (
                <>
                  {tSetup('setup.continue')}
                  <ArrowRight data-icon="inline-end" />
                </>
              )}
            </Button>
          }
        >
          <div className="mx-auto flex w-full max-w-xl flex-col gap-6">
            <div className="space-y-1.5">
              <h1 className="text-2xl font-bold tracking-tight">{tSetup('setup.brandTitle')}</h1>
              <p className="text-sm text-muted-foreground">{tSetup('setup.brandIntro')}</p>
            </div>

            {fromTool && !importAsked && (
              <FromToolLine className="bg-card shadow-xs">
                {tSetup.rich('bring.brandFirst', {
                  tool: fromTool.name,
                  b: (chunks) => <span className="font-medium text-foreground">{chunks}</span>,
                })}
              </FromToolLine>
            )}

            {/* White fields, the first empty one saying "Start here":
                people missed the faint fields on the card (owner, 14 Dec 2026).
                The market sits between the website and the description, one
                step fewer (owner, 23 Dec 2026). */}
            <div className="space-y-5">
              <SetupField
                htmlFor="brandName"
                label={tNewBrand('step1.brandName')}
                state={brandFilled ? 'done' : 'current'}
              >
                <Input
                  id="brandName"
                  placeholder={tNewBrand('step1.brandNamePlaceholder')}
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  className={SETUP_FIELD_CLASS}
                  autoFocus
                />
              </SetupField>

              <SetupField
                htmlFor="website"
                label={tNewBrand('step1.website')}
                state={websiteFilled ? 'done' : brandFilled ? 'current' : 'todo'}
              >
                <div className="flex">
                  <span className="inline-flex items-center rounded-s-lg border border-e-0 border-foreground/20 bg-muted px-3 text-sm text-muted-foreground">
                    https://
                  </span>
                  <Input
                    id="website"
                    placeholder={tNewBrand('step1.websitePlaceholder')}
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    className={cn(SETUP_FIELD_CLASS, 'rounded-s-none')}
                  />
                </div>
              </SetupField>

              <div className="grid gap-5 sm:grid-cols-2">
                {/* Always set (a default market), so ticked from the start. Named
                    as the customers', not the app's own language (owner, 27 Dec 2026). */}
                <SetupField
                  htmlFor="region"
                  label={
                    <>
                      {tNewBrand('step2.region')}
                      <InfoTip
                        label={tNewBrand('step2.region')}
                        text={tNewBrand('step2.regionTip')}
                      />
                    </>
                  }
                  state="done"
                >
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
                    className={cn(SETUP_FIELD_CLASS, 'w-full')}
                    aria-label={tNewBrand('step2.region')}
                  />
                </SetupField>

                <SetupField
                  htmlFor="language"
                  label={
                    <>
                      {tNewBrand('step2.language')}
                      <InfoTip
                        label={tNewBrand('step2.language')}
                        text={tNewBrand('step2.languageTip')}
                      />
                    </>
                  }
                  state="done"
                >
                  <SearchSelect
                    id="language"
                    options={languageOptions(locale, language)}
                    value={language}
                    onChange={pickLanguage}
                    searchPlaceholder={tMarket('searchLanguages')}
                    emptyText={tMarket('empty')}
                    className={cn(SETUP_FIELD_CLASS, 'w-full')}
                    aria-label={tNewBrand('step2.language')}
                  />
                </SetupField>
              </div>

              {region === 'US' && (
                <div className="space-y-2">
                  <Label htmlFor="usState">{tNewBrand('step2.state')}</Label>
                  <Select
                    items={stateItems}
                    value={usState || 'nationwide'}
                    onValueChange={(v) => {
                      // A state is a choice of the country too.
                      pickRegion('US');
                      setUsState(!v || v === 'nationwide' ? '' : v);
                    }}
                  >
                    <SelectTrigger id="usState" className={cn(SETUP_FIELD_CLASS, 'w-full')}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="nationwide">{tSetup('setup.nationwide')}</SelectItem>
                      {US_STATES.map((s) => (
                        <SelectItem key={s.code} value={s.code}>
                          {s.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">{tSetup('setup.stateHelp')}</p>
                </div>
              )}

              <SetupField
                htmlFor="description"
                label={
                  <span>
                    {tBar('describeBrand')}{' '}
                    <span className="font-normal text-muted-foreground">{tBar('optional')}</span>
                  </span>
                }
                state={description.trim() ? 'done' : 'todo'}
              >
                <Textarea
                  id="description"
                  placeholder={tSetup('setup.descriptionPlaceholder')}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                  className="border-foreground/20 bg-card dark:bg-card"
                />
              </SetupField>
            </div>
          </div>
        </SetupStep>
      );
    }

    // ── Step 3: Topic Selection ──

    if (step === 3 && fromTool && !importAsked && createdBrand) {
      return (
        <BringStep
          tool={fromTool}
          brandId={createdBrand.id}
          brandName={brandName}
          region={region}
          room={promptCapacity}
          onBack={() => setStep(1)}
          onSkip={() => leaveImport('skipped')}
          onBring={(collected) => {
            bringFromTool(collected);
            leaveImport('brought');
          }}
        />
      );
    }

    if (step === 3) {
      return (
        <SetupStep
          onBack={() => setStep(1)}
          summary={
            <span data-slot="setup-topic-count">
              {tBar.rich('topicsSelected', {
                count: chosenTopics.selected.size,
                // A file may bring more than setup's own ten.
                max: Math.max(SETUP_TOPICS_MAX, chosenTopics.selected.size),
                b: bold,
              })}
            </span>
          }
          action={
            <Button
              className={SETUP_ACTION_CLASS}
              disabled={chosenTopics.selected.size === 0 || loadingPrompts || loadingTopics}
              onClick={handleGeneratePrompts}
            >
              {loadingPrompts ? (
                <>
                  <Loader2 className="me-2 h-4 w-4 animate-spin" />
                  {tSetup('setup.generatingPrompts')}
                </>
              ) : (
                <>
                  {tSetup('setup.continueTopics', { count: chosenTopics.selected.size })}
                  <ArrowRight data-icon="inline-end" />
                </>
              )}
            </Button>
          }
        >
          <div className="mx-auto w-full max-w-3xl space-y-6">
            <div>
              <BrandHeader name={brandName} domain={domain} />
              <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
                {tNewBrand('step3.title')}
                <InfoTip
                  label={tSetup('setup.tipsTitle')}
                  text={[
                    `${tSetup('setup.tip1Title')}: ${tSetup('setup.tip1Body')}`,
                    `${tSetup('setup.tip2Title')}: ${tSetup('setup.tip2Body')}`,
                    `${tSetup('setup.tip3Title')}: ${tSetup('setup.tip3Body', tipLimit(promptCapacity))}`,
                  ]}
                />
              </h1>
              {/* What topics are for, and what comes next (owner, 14 Dec 2026). */}
              <p className="mt-1 text-sm text-muted-foreground">{tSetup('setup.topicsIntro')}</p>
              <div className="flex items-center gap-2 mt-3">
                <span className="text-sm text-muted-foreground">
                  {tNewBrand('step3.selectUpTo')}
                </span>
                <div className="flex-1 h-1.5 rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full bg-primary rounded-full transition-all"
                    style={{
                      width: `${Math.min(1, selectedTopics.size / 10) * 100}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            {createdBrand && (
              <BringPrompts
                brandId={createdBrand.id}
                brandName={brandName}
                existingTexts={broughtTexts}
                region={region}
                room={promptCapacity}
                initialTool={fromTool?.id}
                onBring={bringFromTool}
              />
            )}

            {loadingTopics ? (
              <SuggestionSkeleton message={topicLoadingMsg} />
            ) : (
              <div className="space-y-2">
                {topicSuggestError && (
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
                    <span>
                      {topicSuggestError === 'dailyLimit' ? (
                        tWizard('suggestionsUsedUp')
                      ) : (
                        <>{tSetup('setup.topicSuggestFailed')}</>
                      )}
                    </span>
                    {topicSuggestError !== 'dailyLimit' && (
                      <Button variant="outline" size="sm" onClick={fetchTopicSuggestions}>
                        {tSetup('setup.tryAgain')}
                      </Button>
                    )}
                  </div>
                )}
                {/* White rows in two columns: the step fits the card without
                    scrolling (owner, 14 Dec 2026). */}
                <div className="grid gap-2 sm:grid-cols-2">
                  {suggestedTopics.map((topic) => {
                    const isSelected = selectedTopics.has(topic);
                    return (
                      <button
                        key={topic}
                        onClick={() => toggleTopic(topic)}
                        disabled={topicsFull && !isSelected}
                        aria-pressed={isSelected}
                        className={cn(
                          'flex items-center gap-3 w-full rounded-lg border bg-card disabled:opacity-50 px-4 py-3 text-start text-sm shadow-xs transition-colors',
                          isSelected
                            ? 'border-primary ring-1 ring-primary'
                            : 'border-foreground/15 text-muted-foreground hover:border-foreground/30',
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
                        {topic}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2 pt-2">
                  <Input
                    aria-label={tSetup('setup.customTopicLabel')}
                    placeholder={tSetup('setup.customTopicPlaceholder')}
                    maxLength={BRAND_SETUP_LIMITS.topic}
                    value={customTopic}
                    onChange={(e) => setCustomTopic(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && addCustomTopic()}
                    className={cn(SETUP_FIELD_CLASS, 'h-9 text-sm')}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-9"
                    onClick={addCustomTopic}
                    disabled={!customTopic.trim() || topicsFull}
                    aria-label={tSetup('setup.addTopic')}
                  >
                    <Plus className="h-4 w-4" aria-hidden />
                  </Button>
                </div>
              </div>
            )}

            {topicSaveError && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
                {tBar('topicsSaveFailed')}
              </div>
            )}
          </div>
        </SetupStep>
      );
    }

    // ── Step 4: Prompt Review ──

    if (step === 4) {
      return (
        <SetupStep
          onBack={() => setStep(3)}
          summary={
            <>
              {/* The ticked prompts against the plan's room, amber once past it
                  (owner, 12 Dec 2026), where the tracking plan's count was. */}
              <span
                data-slot="setup-prompt-count"
                className={cn(overPrompts > 0 && 'text-amber-700 dark:text-amber-400')}
              >
                {promptLimit !== null
                  ? tBar.rich('promptsTicked', { count: totalPrompts, cap: promptLimit, b: bold })
                  : tBar.rich('promptsTickedNoCap', { count: totalPrompts, b: bold })}
              </span>
              {platformNames.length > 0 && (
                <>
                  <span aria-hidden>·</span>
                  <span className="truncate">
                    {tBar('askedDaily', { count: platformNames.length })}
                  </span>
                  <InfoTip
                    label={tBar('platformsLabel')}
                    text={[
                      tBar('platformsTip', { names: platformNames.join(', ') }),
                      tBar('answersADay', {
                        prompts: totalPrompts,
                        platforms: platformNames.length,
                        answers: totalPrompts * platformNames.length,
                      }),
                      tBar('firstAnswers'),
                    ]}
                  />
                </>
              )}
            </>
          }
          action={
            <Button
              className={SETUP_ACTION_CLASS}
              onClick={handleSavePromptsAndContinue}
              disabled={isLoading || totalPrompts === 0}
            >
              {isLoading ? (
                <>
                  <Loader2 className="me-2 h-4 w-4 animate-spin" />
                  {tSetup('setup.savingPrompts')}
                </>
              ) : (
                <>
                  {tPrompts('continue', { count: totalPrompts })}
                  <ArrowRight data-icon="inline-end" />
                </>
              )}
            </Button>
          }
        >
          <div className="mx-auto w-full max-w-3xl">
            <BrandHeader name={brandName} domain={domain} />
            <div className="mb-6">
              <h1 className="text-2xl font-bold tracking-tight">{tPrompts('title')}</h1>
              <p className="text-sm text-muted-foreground mt-1">{tPrompts('intro')}</p>
            </div>

            {promptGenError && (
              <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
                {promptGenError === 'dailyLimit' ? (
                  tWizard('promptSuggestionsUsedUp')
                ) : (
                  <>{tSetup('setup.promptSuggestFailed')}</>
                )}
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

            {/* No prompt meter here (owner, 12 Dec 2026): the bar under the
                step counts the ticked prompts against the plan. */}
            <PromptStagesLine groups={topicPrompts} />

            <div className="rounded-lg border bg-card px-3 shadow-xs">
              {topicPrompts.map((tp, idx) => (
                <TopicAccordion
                  key={`${tp.topic}-${idx}`}
                  data={tp}
                  defaultOpen={idx === 0}
                  onRemoveTopic={() => removeTopic(idx)}
                  onAddPrompt={(p) => addPromptToTopic(idx, p)}
                  onTogglePrompt={(pi) => togglePrompt(idx, pi)}
                />
              ))}
              {topicPrompts.length === 0 && (
                <div className="py-8 text-center text-sm text-muted-foreground">
                  {tSetup('setup.noPrompts')}
                </div>
              )}
            </div>
          </div>
        </SetupStep>
      );
    }

    // ── Step 5: Competitors ──

    if (step === 5) {
      // Counted over the list Finish will save, which takes along a competitor
      // still sitting in the manual fields — otherwise the button stays
      // disabled for someone who typed theirs and never pressed "+".
      const selectedCompetitorCount = addCompetitorChoice(
        suggestedCompetitors,
        competitorName,
        competitorDomain,
      ).list.filter((c) => c.selected).length;
      const hasSelectedCompetitors = selectedCompetitorCount > 0;

      return (
        <SetupStep
          onBack={() => setStep(twoSteps ? 1 : 4)}
          summary={
            <>
              <span data-slot="setup-competitor-count">
                {tBar.rich('competitorsSelected', { count: selectedCompetitorCount, b: bold })}
              </span>
              {/* When tracking starts, behind (i) in the bar (owner, 14 Dec 2026). */}
              {(isCloud() || twoSteps) && (
                <span data-slot="tracking-starts" className="inline-flex">
                  <InfoTip
                    label={tBar('trackingLabel')}
                    text={
                      twoSteps
                        ? tSetup('trackingStartsWithPick')
                        : afterPurchase
                          ? tSetup('trackingStartsNow', { trial: onTrial ? 'yes' : 'no' })
                          : tSetup('trackingStarts', { trial: trialDays != null ? 'yes' : 'no' })
                    }
                  />
                </span>
              )}
            </>
          }
          action={
            !loadingCompetitors && (
              <Button
                className={SETUP_ACTION_CLASS}
                onClick={handleFinish}
                disabled={savingCompetitors || !hasSelectedCompetitors}
              >
                {savingCompetitors ? (
                  <>
                    <Loader2 className="me-2 h-4 w-4 animate-spin" />
                    {tSetup('setup.finishingSetup')}
                  </>
                ) : hasSelectedCompetitors ? (
                  <>
                    {/* On the cloud, tracking starts with the plan step's
                        Checkout (the trial or a plan bought), not here; with
                        a plan active already, it starts here. */}
                    {twoSteps
                      ? tSetup('competitors.seeIdeas')
                      : tSetup(
                          isCloud() && !afterPurchase
                            ? 'competitors.continue'
                            : 'competitors.startTracking',
                          { count: selectedCompetitorCount },
                        )}
                    <ArrowRight data-icon="inline-end" />
                  </>
                ) : (
                  tSetup('setup.addCompetitorToContinue')
                )}
              </Button>
            )
          }
        >
          <div className="mx-auto w-full max-w-3xl">
            <BrandHeader name={brandName} domain={domain} />
            <div className="mb-6">
              <h1 className="text-2xl font-bold tracking-tight">{tNewBrand('step5.title')}</h1>
              <p className="text-sm text-muted-foreground mt-1">
                {tSetup('setup.competitorsIntro')}
              </p>
              {/* Ready before this step: found side by side with the topics. */}
              {competitorsFoundEarly > 0 && !loadingCompetitors && (
                <p
                  data-slot="competitors-found-early"
                  className="mt-2 flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-400"
                >
                  <Check className="size-3.5 shrink-0" />
                  {tSetup('setup.competitorsFoundEarly', {
                    count: competitorsFoundEarly,
                    country: regionLabel(region, locale),
                  })}
                </p>
              )}
            </div>

            {ecommerceDetected && <EcommerceNote brandName={brandName.trim()} />}

            {/* First, and outside the loading state: people arrive knowing their
                rivals and should not have to wait for, or scroll past, ours. */}
            <div className="mb-6 space-y-2">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                {tBar('addYourOwn')}
              </p>
              <div className="flex items-center gap-2">
                <Input
                  aria-label={tSetup('setup.competitorNameLabel')}
                  placeholder={tSetup('setup.companyName')}
                  value={competitorName}
                  onChange={(e) => setCompetitorName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addManualCompetitor()}
                  className={cn(SETUP_FIELD_CLASS, 'h-9 text-sm')}
                />
                <Input
                  aria-label={tSetup('setup.competitorDomainLabel')}
                  placeholder={tNewBrand('step5.domainPlaceholder')}
                  value={competitorDomain}
                  onChange={(e) => setCompetitorDomain(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addManualCompetitor()}
                  className={cn(SETUP_FIELD_CLASS, 'h-9 text-sm')}
                />
                <Button
                  size="sm"
                  variant="outline"
                  className="h-9"
                  onClick={addManualCompetitor}
                  disabled={!competitorName.trim()}
                >
                  <Plus className="h-4 w-4" />
                  {tBar('add')}
                </Button>
              </div>
            </div>

            {loadingCompetitors ? (
              <SuggestionSkeleton message={competitorLoadingMsg} />
            ) : (
              <div className="space-y-4">
                {competitorSuggestError && (
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
                    <span>
                      {competitorSuggestError === 'dailyLimit'
                        ? tWizard('suggestionsUsedUp')
                        : tNewBrand('step5.suggestError')}
                    </span>
                    {competitorSuggestError !== 'dailyLimit' && (
                      <Button variant="outline" size="sm" onClick={fetchCompetitorSuggestions}>
                        {tSetup('setup.tryAgain')}
                      </Button>
                    )}
                  </div>
                )}
                {suggestedCompetitors.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      {tSetup('setup.competitorsToTrack')}
                    </p>
                    {/* White rows in two columns, like the topics (owner, 14 Dec 2026). */}
                    <div className="grid gap-2 sm:grid-cols-2">
                      {suggestedCompetitors.map((c, idx) => (
                        <div
                          key={`${c.domain}-${idx}`}
                          className={cn(
                            'flex items-center gap-3 rounded-lg border bg-card px-4 py-3 cursor-pointer shadow-xs transition-colors',
                            c.selected
                              ? 'border-primary ring-1 ring-primary'
                              : 'border-foreground/15 text-muted-foreground hover:border-foreground/30',
                          )}
                          onClick={() => toggleCompetitor(idx)}
                        >
                          {/* The row's toggle for the keyboard and screen readers
                              (#3443); its click reaches the row's onClick. */}
                          <button
                            type="button"
                            aria-pressed={c.selected}
                            className="flex min-w-0 flex-1 items-center gap-3 rounded-sm text-start outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                          >
                            <span
                              className={cn(
                                'flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors',
                                c.selected
                                  ? 'bg-primary border-primary text-primary-foreground'
                                  : 'border-muted-foreground/30',
                              )}
                            >
                              {c.selected && <Check className="h-3 w-3" aria-hidden />}
                            </span>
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
                            <span className="block flex-1 min-w-0">
                              <span className="block text-sm font-medium truncate">{c.name}</span>
                              {c.domain && (
                                <span className="block text-xs text-muted-foreground truncate">
                                  {c.domain}
                                </span>
                              )}
                              {c.fromFile && (
                                <span className="block text-xs text-muted-foreground">
                                  {tPrompts('fromFile')}
                                </span>
                              )}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeCompetitor(idx);
                            }}
                            aria-label={tSetup('setup.removeCompetitor', { name: c.name })}
                            className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-destructive"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </SetupStep>
      );
    }

    // ── Choose Plan (cloud only) ──

    if (step !== PLAN_STEP) return null;

    // The first screen while the trial is asked about or starts by itself.
    if (startFirst && autoStart !== 'off') {
      return (
        <div
          data-slot="trial-starting"
          role="status"
          className="flex min-h-64 flex-col items-center justify-center gap-3 p-6 text-center"
        >
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          {autoStart === 'starting' && (
            <>
              <h1 className="text-2xl font-bold tracking-tight">{tStart('startingTitle')}</h1>
              <p className="max-w-md text-sm text-balance text-muted-foreground">
                {tStart('startingText', { days: trialDays ?? TRIAL_DAYS })}
              </p>
            </>
          )}
        </div>
      );
    }

    const trialOffered = trialDays != null;
    const planBrandName = createdBrand?.name ?? resumedPreview?.brandName ?? (brandName || null);

    // Laid out to fit a laptop screen whole (1024×768 and up): the plans'
    // details open inside their cards. As the first screen, the choice: how
    // it goes on from here in place of the brand's setup, and nothing before.
    return (
      <div className="flex flex-col p-6 md:px-8">
        <div className="mx-auto w-full max-w-2xl flex-1">
          <div className="mb-4 text-center">
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              {startFirst
                ? tStart('title')
                : trialOffered
                  ? tOffer('chooseHowToStart')
                  : tOffer('choosePlan')}
            </h1>
            {/* Its line's room is kept while the counts are read: nothing moves. */}
            <div className="mt-2 min-h-5">
              {startFirst ? (
                <p
                  data-slot="start-intro"
                  className="mx-auto max-w-xl text-sm text-balance text-muted-foreground"
                >
                  {tStart('intro', {
                    trial: trialOffered ? (noCard ? 'nocard' : 'yes') : 'no',
                    days: trialDays ?? 0,
                  })}
                </p>
              ) : (
                readyCounts &&
                planBrandName && (
                  <p
                    data-slot="ready-to-track"
                    className="inline-flex items-start gap-1.5 text-sm text-muted-foreground"
                  >
                    <Check
                      className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                      aria-hidden
                    />
                    <span>
                      {tOffer.rich('readyToTrack', {
                        brand: planBrandName,
                        ...readyCounts,
                        b: (chunks) => (
                          <strong className="font-medium text-foreground">{chunks}</strong>
                        ),
                      })}
                    </span>
                  </p>
                )
              )}
            </div>
          </div>

          {/* Why Ansvisor: four short reasons before the choice. */}
          <WhyAnsvisor className="mb-4" />

          {/* How the plan starts: the trial, monthly, or a year */}
          <div className="mb-5 flex">
            <StartChoicePicker
              choice={choice}
              onChange={setChoice}
              trialOffered={trialOffered}
              centered
              monthOffer={offer}
            />
          </div>

          <div className="mb-4">
            <CheckoutCanceledNote demo />
          </div>

          {/* Plan cards */}
          <div className="grid gap-4 sm:grid-cols-2">
            {SUBSCRIBABLE_PLANS.map((planId) => (
              <PlanStartCard
                key={planId}
                planId={planId}
                choice={choice}
                offer={offer}
                details={planDetails}
              >
                <PlanStart
                  planId={planId}
                  choice={choice}
                  offer={offer}
                  trialOffered={trialOffered}
                  onPickMonth={() => setChoice('month')}
                  opening={
                    checkout?.planId === planId
                      ? checkout.mode
                      : preparing !== null && preparing !== 'demo' && preparing.planId === planId
                        ? preparing.mode
                        : null
                  }
                  // The first screen makes its organization on the click.
                  disabled={
                    (!organizationId && !startFirst) || checkout != null || preparing !== null
                  }
                  error={failed?.planId === planId ? failed.message : null}
                  onStart={(mode) => handleCheckout(planId, mode)}
                  noCard={noCard}
                />
              </PlanStartCard>
            ))}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span data-slot="card-note">
              {noCard && choice === 'trial'
                ? tOffer('noCardNote')
                : tOffer('cardNote', { both: trialOffered ? 'yes' : 'no' })}
            </span>
            <PlanDetailsToggle
              open={planDetails}
              onToggle={() => setPlanDetails((open) => !open)}
            />
          </div>

          {/* Not ready for a card: the demo, straight from one line. The trial
              needs no card when it starts without one (owner, 2026-12-04). */}
          {!noCard && (
            <ExploreDemoLine
              className="mt-5"
              opening={exploreDemo.opening || preparing === 'demo'}
              onExplore={() => void handleExploreDemo()}
            />
          )}
          <DemoSetupDialog {...exploreDemo.setupDialog} />
        </div>

        {/* The first screen has no step before it, and setup's steps come after. */}
        {!startFirst && (
          <div className="flex mx-auto w-full max-w-2xl items-center justify-between mt-5">
            <button
              onClick={() => setStep(5)}
              className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {tSetup('setup.back')}
            </button>
            <div className="w-12" />
          </div>
        )}
      </div>
    );
  };

  const previewTopics = step >= 4 ? topicPrompts.map((tp) => tp.topic) : Array.from(selectedTopics);

  return (
    <OnboardingFrame
      width={initialLoading ? 'narrow' : (STEP_FRAME_WIDTH[step] ?? 'narrow')}
      // Setup after purchase (steps 1-5): the plan it sets up on, and the
      // admin's way to Billing first ("Manage your plan").
      badge={
        !initialLoading && afterPurchase && step < PLAN_STEP ? (
          <OnboardingPlanBadge
            trial={onTrial}
            trialLimited={onTrial && trialLimited}
            trialPlan={trialPlan}
            planName={orgPlan ? PLANS[orgPlan].name : null}
            onManagePlan={managesPlan ? openBillingFirst : null}
          />
        ) : null
      }
      // Setup's named steps on every step, the plan step too unless it is the
      // first screen (nothing comes before it there).
      steps={
        !initialLoading &&
        step >= 1 &&
        step <= totalSteps &&
        !(step === PLAN_STEP && startFirst) ? (
          <SetupSteps
            current={setupSteps.findIndex((st) => st.step === step) + 1}
            steps={setupSteps.map((st) => st.name)}
          />
        ) : null
      }
      preview={
        resumedPreview && !brandName ? (
          <DashboardPreview {...resumedPreview} promptCount={0} />
        ) : (
          <DashboardPreview
            brandName={brandName}
            // The website field is typed live on step 1; waiting until it is
            // submitted keeps the favicon lookup from firing on every keystroke.
            domain={step >= 2 ? domain : ''}
            topics={previewTopics}
            promptCount={step >= 4 ? totalPrompts : 0}
            competitors={suggestedCompetitors.filter((c) => c.selected)}
          />
        )
      }
    >
      {renderStep()}
    </OnboardingFrame>
  );
}
