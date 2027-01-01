import { overridesOf, parsePlatforms } from '@/lib/staff-plan-overrides';

/**
 * The plans a handed-over account may buy (owner, 2026-12-31): only what
 * staff picked for it, Starter, Growth, or a deal agreed with the customer.
 * It sees no other plan or price anywhere, before it pays or after, and
 * writes to us to change its plan. Kept in organizations.plan_overrides as
 * `offer`; an account without one buys as everyone does. Plain module: the
 * staff's card, the customer's screens and the purchase all read it.
 */

export const OFFER_PLANS = ['starter', 'growth'] as const;
export type OfferPlan = (typeof OFFER_PLANS)[number];
export type OfferChoice = OfferPlan | 'deal';
export type OfferInterval = 'month' | 'year';

/** A plan agreed with one customer. */
export interface PlanDeal {
  name: string;
  /** US dollars a month; null when it isn't sold by the month. */
  monthlyUsd: number | null;
  /** US dollars for a year, paid at once; null when it isn't sold by the year. */
  yearlyUsd: number | null;
  prompts: number;
  brands: number;
  platforms: string[];
  /**
   * Prompts it may simulate a month; 0 for Customer Simulation not included.
   * Missing on a deal saved before deals had it: still sold, and bought it
   * leaves the account the prompts to try it until staff say a number.
   */
  simulatedPrompts?: number;
}

export interface PlanOffer {
  plans: OfferPlan[];
  deal: PlanDeal | null;
  /** Start tracking the brand once it is paid. */
  startTracking: boolean;
}

export const NO_OFFER: PlanOffer = { plans: [], deal: null, startTracking: true };

/** The most a deal may hold: what the staff's own limits take, and Stripe's largest price. */
export const DEAL_MAX = {
  name: 60,
  usd: 500_000,
  prompts: 100_000,
  brands: 1_000,
  simulatedPrompts: 100_000,
} as const;

const whole = (value: unknown, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= max;

/** A price in dollars and cents, or null for none; undefined for anything else. */
function price(value: unknown): number | null | undefined {
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  if (value < 1 || value > DEAL_MAX.usd) return undefined;
  return Math.round(value * 100) === Number((value * 100).toFixed(4)) ? value : undefined;
}

/** A deal; null when anything in it isn't right, or it has no price. */
export function parseDeal(input: unknown): PlanDeal | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Partial<Record<keyof PlanDeal, unknown>>;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const monthlyUsd = price(raw.monthlyUsd);
  const yearlyUsd = price(raw.yearlyUsd);
  const platforms = parsePlatforms(raw.platforms);
  if (!name || name.length > DEAL_MAX.name || !platforms) return null;
  if (monthlyUsd === undefined || yearlyUsd === undefined) return null;
  if (monthlyUsd === null && yearlyUsd === null) return null;
  if (!whole(raw.prompts, DEAL_MAX.prompts) || !whole(raw.brands, DEAL_MAX.brands)) return null;
  const simulated = raw.simulatedPrompts ?? undefined;
  if (simulated !== undefined && simulated !== 0 && !whole(simulated, DEAL_MAX.simulatedPrompts))
    return null;
  return {
    name,
    monthlyUsd,
    yearlyUsd,
    prompts: raw.prompts,
    brands: raw.brands,
    platforms,
    ...(simulated !== undefined && { simulatedPrompts: simulated }),
  };
}

/** An offer as the staff's card sends it; null when anything isn't right. */
export function parseOffer(input: unknown): PlanOffer | null {
  if (!input || typeof input !== 'object') return null;
  const { plans, deal, startTracking } = input as Partial<Record<keyof PlanOffer, unknown>>;
  if (!Array.isArray(plans) || !plans.every((id) => OFFER_PLANS.includes(id))) return null;
  if (typeof startTracking !== 'boolean') return null;
  const parsed = deal === null ? null : parseDeal(deal);
  if (deal !== null && !parsed) return null;
  return { plans: OFFER_PLANS.filter((id) => plans.includes(id)), deal: parsed, startTracking };
}

/**
 * The account's offer, or null for one that buys as everyone does. A
 * handed-over account staff set no plan for, or whose offer can't be read,
 * is offered none and writes to us: never the plans it was meant not to see.
 */
export function planOfferOf(overrides: unknown): PlanOffer | null {
  const { offer, handOver, trial } = overridesOf(overrides);
  if (offer !== undefined && offer !== null) return parseOffer(offer) ?? NO_OFFER;
  return handOver || trial ? NO_OFFER : null;
}

/** The offer as it is shown while Customer Simulation is off: no word of it. */
export function withoutSimulation<T extends PlanOffer | null>(offer: T): T {
  if (!offer?.deal) return offer;
  return { ...offer, deal: { ...offer.deal, simulatedPrompts: undefined } };
}

/** Whether an offer has the choice, billed so. */
export function offers(offer: PlanOffer, choice: OfferChoice, interval: OfferInterval): boolean {
  if (choice !== 'deal') return offer.plans.includes(choice);
  return offer.deal !== null && dealPrice(offer.deal, interval) !== null;
}

/** What a deal costs for a period, in US dollars; null when it isn't sold so. */
export function dealPrice(deal: PlanDeal, interval: OfferInterval): number | null {
  return interval === 'year' ? deal.yearlyUsd : deal.monthlyUsd;
}

/** What the account bought from its offer: the subscription it opened with, and the plan's name for a deal. */
export interface BoughtOffer {
  subscription: string;
  name: string | null;
}

/** The purchase in plan_overrides (`bought`); null for none. */
export function boughtOfferOf(overrides: unknown): BoughtOffer | null {
  const { bought } = overridesOf(overrides) as { bought?: Partial<Record<string, unknown>> };
  if (!bought || typeof bought.subscription !== 'string') return null;
  return {
    subscription: bought.subscription,
    name: typeof bought.name === 'string' ? bought.name : null,
  };
}
