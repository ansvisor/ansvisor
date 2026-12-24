import {
  CUSTOM_PLAN_STARTING_PRICE,
  FIRST_MONTH_OFFER,
  NO_CARD_TRIAL,
  PLANS,
  firstMonthOfferOn,
  type Plan,
} from '@/config/plans';
import { ENGINE_NAMES } from '@/config/platform-labels';
import { SLOT_PLATFORMS, SLOT_UNIT, STANDARD_SLOT_PLATFORMS } from '@/config/tracking-slots';
import { noCardTrialOn } from '@/lib/billing/no-card-trial-on';
import { TRIAL_DAYS } from '@/lib/billing/trial';

/**
 * The plan facts anyone may read (development plan, job 1: one source for
 * plan facts): prices, brands, prompt locations, engines and the free
 * trial's terms, built from config/plans.ts, tracking-slots.ts and
 * platform-labels.ts. GET /api/public/plans serves it; the marketing site
 * fills its numbers from it (public/plan-facts.js), and plan-fact-check.ts
 * holds help/, docs/ and the README to it.
 *
 * Only what the pricing page says: no AI budgets (they never reach a
 * browser, DECISIONS R), no daily trial cap, no Stripe ids.
 */

/** Bumped when a field is renamed or removed; adding one keeps it. */
export const PUBLIC_PLANS_VERSION = 1;

export type PublicPlanId = 'starter' | 'growth' | 'enterprise';

export interface PublicPlan {
  id: PublicPlanId;
  name: string;
  /** US dollars a month; Enterprise's is what it starts at (`priceFrom`). */
  priceMonthly: number;
  /** Whether `priceMonthly` is a starting price, set per contract above it. */
  priceFrom: boolean;
  /** A year paid up front, in US dollars; null when set per contract. */
  priceAnnual: number | null;
  /** Brands included. */
  brands: number;
  /** Prompt locations included: one prompt, in one location, on each engine, every day. */
  promptLocations: number;
  /** The engines its prompt locations run on, by name. */
  engines: string[];
  engineCount: number;
  /** Whether brands, prompt locations and engines are raised per contract (Enterprise). */
  byContract: boolean;
}

export interface PublicPlanFacts {
  version: number;
  currency: 'USD';
  /** Starter, Growth and Enterprise, by id. */
  plans: Record<PublicPlanId, PublicPlan>;
  /** The plans in the pricing page's order. */
  order: PublicPlanId[];
  /** The lowest monthly price: "from $49 a month". */
  priceFrom: number;
  trial: {
    days: number;
    /** Whether it starts without a card. */
    withoutCard: boolean;
    /** The plan the trial that starts after sign-up is of. */
    plan: PublicPlanId;
    /** Until a card is added: */
    promptLocations: number;
    brands: number;
    engines: string[];
    engineCount: number;
  };
  /** The first month's discount with "Buy now", in percent; null when the offer is off. */
  firstMonthPercentOff: number | null;
  /** Every engine a workspace can track, with tracking slots bought on top of its plan. */
  enginesAvailable: string[];
  enginesAvailableCount: number;
  /**
   * The same without the ads engines: "12 AI platforms and ChatGPT Ads" is
   * `answerEnginesCount` and `adEngines`.
   */
  answerEngines: string[];
  answerEnginesCount: number;
  adEngines: string[];
  /** Extra tracking slots: `unit` prompt locations a month on one engine, at its price. */
  slots: {
    unit: number;
    prices: { engine: string; usdPerMonth: number }[];
  };
}

const nameOf = (id: string) => ENGINE_NAMES[id] ?? id;

/** An engine tracked for its ads (ChatGPT with ads), not its answers. */
const isAds = (p: { id: string }) => p.id.endsWith('-ads');

/** The engines a plan's prompt locations run on: Starter's own, otherwise the standard ones. */
const enginesOf = (plan: Plan) => [...(plan.limits.allowedScrapers ?? STANDARD_SLOT_PLATFORMS)];

function publicPlan(id: PublicPlanId): PublicPlan {
  const plan = PLANS[id];
  const engines = enginesOf(plan).map(nameOf);
  const monthly = plan.pricing?.monthly;
  return {
    id,
    name: plan.name,
    priceMonthly: monthly ?? CUSTOM_PLAN_STARTING_PRICE,
    priceFrom: monthly === undefined,
    priceAnnual: plan.pricing?.annual ?? null,
    brands: plan.limits.maxBrands,
    promptLocations: plan.limits.maxPrompts,
    engines,
    engineCount: engines.length,
    byContract: monthly === undefined,
  };
}

/** The facts, as GET /api/public/plans gives them; `env` for NO_CARD_TRIAL=on|off. */
export function publicPlanFacts(
  env: Record<string, string | undefined> = process.env,
): PublicPlanFacts {
  const order: PublicPlanId[] = ['starter', 'growth', 'enterprise'];
  const plans = Object.fromEntries(order.map((id) => [id, publicPlan(id)])) as Record<
    PublicPlanId,
    PublicPlan
  >;
  const answerEngines = SLOT_PLATFORMS.filter((p) => !isAds(p));
  const trialPlan = NO_CARD_TRIAL.startPlan;
  const trialEngines = (
    trialPlan === 'growth' ? NO_CARD_TRIAL.growthScrapers : enginesOf(PLANS[trialPlan])
  ).map(nameOf);
  return {
    version: PUBLIC_PLANS_VERSION,
    currency: 'USD',
    plans,
    order,
    priceFrom: Math.min(...order.map((id) => plans[id].priceMonthly)),
    trial: {
      days: TRIAL_DAYS,
      withoutCard: noCardTrialOn(env),
      plan: trialPlan,
      promptLocations: NO_CARD_TRIAL.maxPrompts,
      brands: NO_CARD_TRIAL.maxBrands,
      engines: trialEngines,
      engineCount: trialEngines.length,
    },
    firstMonthPercentOff: firstMonthOfferOn() ? FIRST_MONTH_OFFER.percentOff : null,
    enginesAvailable: SLOT_PLATFORMS.map((p) => nameOf(p.id)),
    enginesAvailableCount: SLOT_PLATFORMS.length,
    answerEngines: answerEngines.map((p) => nameOf(p.id)),
    answerEnginesCount: answerEngines.length,
    adEngines: SLOT_PLATFORMS.filter(isAds).map((p) => nameOf(p.id)),
    slots: {
      unit: SLOT_UNIT,
      prices: SLOT_PLATFORMS.map((p) => ({
        engine: nameOf(p.id),
        usdPerMonth: p.centsPer100 / 100,
      })),
    },
  };
}
