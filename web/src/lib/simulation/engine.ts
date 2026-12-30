/**
 * Customer simulation: what invented customers do after reading a real AI
 * answer. A model only reads the answer once (what it says of each brand, a
 * BrandReading); every decision is made here, by fixed rules that are the same
 * for every brand, so a result can be shown step by step and a what-if costs
 * no model call.
 *
 * Nothing here knows an industry. What customers care about (Need) comes from
 * the brand and its topic: delivery for a shop, specialists for a clinic,
 * integrations for software. Price is one kind of need, not a given.
 *
 * The coefficients are assumptions until they are checked against real AI
 * visits: a result is a simulation, never a sales forecast.
 */

/** How the answer speaks of a brand, strongest first. */
export type Tell = 'best' | 'recommended' | 'reserved' | 'mentioned';

export interface Need {
  id: string;
  /** 'price': met when the brand's price is within the customer's budget. */
  kind?: 'price';
}

/** What one answer says of one brand. */
export interface BrandReading {
  id: string;
  /** The customer's own brand. It only labels the result, never the scores. */
  own?: boolean;
  tell: Tell;
  /** Where in the answer the brand first appears, 0 (start) to 1 (end). */
  from: number;
  /** A link beside its name, not only in the sources. */
  link: boolean;
  price?: number | null;
  /** By need: met, not met, or null when the answer doesn't say. */
  facts: Record<string, boolean | null | undefined>;
}

export interface Persona {
  id: string;
  /** Its share of the customers; any scale. */
  share: number;
  /** By need, any scale: turned into shares of 1. */
  priorities: Record<string, number>;
  /** The most it pays; none when price is no matter of a budget. */
  budget?: number | null;
  /** A need it won't do without: a brand said not to meet it is out. */
  mustHave?: string | null;
  /** How much of an answer it reads closely, 0-1. */
  readDepth: number;
  /** How much the answer's own opinion weighs against the facts, 0-1. */
  aiTrust: number;
  /** How hard it is to convince, 0-100. */
  threshold: number;
}

export interface Coefficients {
  /** What a need the answer is silent on is worth, 0-1. */
  unknown: number;
  /** How much a strong recommendation lifts that. */
  halo: number;
  tell: Record<Tell, number>;
  /** The least chance of noticing a brand below where the customer reads. */
  noticeFloor: number;
  noticeFall: number;
  /** Personal taste, in points: random, the same size for every brand. */
  taste: number;
  /** Added to a persona's threshold, so that choosing nobody is as real here. */
  thresholdBase: number;
  /** Points below the threshold at which a customer still keeps a brand in mind. */
  nearly: number;
  remembered: number;
  clickWithLink: number;
  clickWithoutLink: number;
}

export const COEFFICIENTS: Coefficients = {
  unknown: 0.3,
  halo: 0.35,
  tell: { best: 1, recommended: 0.8, reserved: 0.5, mentioned: 0.3 },
  noticeFloor: 0.35,
  noticeFall: 1.1,
  taste: 8,
  thresholdBase: 26,
  nearly: 14,
  remembered: 30,
  clickWithLink: 0.4,
  clickWithoutLink: 0.08,
};

export const OUTCOMES = ['own', 'rival', 'asked', 'kept_looking', 'nobody'] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** A shortlist holds this many brands at most. */
export const SHORTLIST_SIZE = 3;
/** At a budget overrun of up to this share, the price half meets the need. */
const BUDGET_STRETCH = 1.1;

export interface Customer {
  index: number;
  personaId: string;
  /** Shares of 1, one per need. */
  priorities: Record<string, number>;
  budget: number | null;
  mustHave: string | null;
  readDepth: number;
  aiTrust: number;
  threshold: number;
  seed: number;
}

export interface Score {
  brandId: string;
  own: boolean;
  seen: boolean;
  /** It is said not to meet the customer's must-have. */
  ruledOut: boolean;
  /** By need: its worth here (0-1) and whether the answer is silent on it. */
  needs: Record<string, { value: number; unknown: boolean }>;
  /** How well the brand meets the needs, 0-1, before the answer's opinion. */
  fit: number;
  total: number;
}

export interface Decision {
  customer: Customer;
  /** Which of the answers it read. */
  answerIndex: number;
  scores: Score[];
  outcome: Outcome;
  /** The brand chosen, or the closest one when it asked or kept looking. */
  brandId: string | null;
  /** How a chosen brand is reached: a search doesn't show up as an AI visit. */
  via: 'click' | 'search' | null;
}

const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));

/** Mulberry32: small, seeded, the same on every machine. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a: a brand's own number, so its draws don't move when others join. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** The customers, split over the personas by share (largest remainders). */
export function makeCustomers(
  personas: Persona[],
  needs: Need[],
  count: number,
  seed = 1,
): Customer[] {
  const shares = personas.map((p) => Math.max(0, p.share || 0));
  const total = shares.reduce((s, x) => s + x, 0);
  if (!personas.length || count <= 0) return [];
  const exact = shares.map((s) => (total ? (count * s) / total : count / personas.length));
  const sizes = exact.map(Math.floor);
  const left = count - sizes.reduce((s, x) => s + x, 0);
  exact
    .map((x, i) => ({ i, rest: x - sizes[i] }))
    .sort((a, b) => b.rest - a.rest || a.i - b.i)
    .slice(0, left)
    .forEach(({ i }) => (sizes[i] += 1));

  const draw = random(seed);
  const customers: Customer[] = [];
  personas.forEach((persona, p) => {
    for (let n = 0; n < sizes[p]; n += 1) {
      const raw = needs.map((need) => {
        const weight = Math.max(0, persona.priorities[need.id] || 0);
        return weight * (0.75 + 0.5 * draw());
      });
      const sum = raw.reduce((s, x) => s + x, 0);
      customers.push({
        index: customers.length,
        personaId: persona.id,
        priorities: Object.fromEntries(
          needs.map((need, i) => [need.id, sum ? raw[i] / sum : 1 / needs.length]),
        ),
        budget: persona.budget ? persona.budget * (0.9 + 0.2 * draw()) : null,
        mustHave: persona.mustHave ?? null,
        readDepth: clamp(persona.readDepth + (draw() - 0.5) * 0.24, 0.15, 1),
        aiTrust: clamp(persona.aiTrust + (draw() - 0.5) * 0.1, 0.05, 0.6),
        threshold: persona.threshold + (draw() - 0.5) * 16,
        seed: Math.floor(draw() * 1e9),
      });
    }
  });
  return customers;
}

/** Met (1), not met (0), half met, or null: the answer doesn't say. */
function needMet(need: Need, brand: BrandReading, customer: Customer): number | null {
  if (need.kind === 'price' && brand.price != null && customer.budget != null) {
    if (brand.price <= customer.budget) return 1;
    return brand.price <= customer.budget * BUDGET_STRETCH ? 0.5 : 0;
  }
  const fact = brand.facts[need.id];
  return fact == null ? null : Number(fact);
}

function scoreBrand(
  customer: Customer,
  brand: BrandReading,
  needs: Need[],
  k: Coefficients,
  round: number,
): Score {
  const draw = random((customer.seed ^ hash(brand.id)) + round * 7919);
  const noticed = draw();
  const taste = clamp(draw(), 1e-6, 1 - 1e-6);
  const opinion = k.tell[brand.tell];
  const silent = Math.min(0.75, k.unknown + k.halo * opinion * opinion);
  const chance =
    brand.from <= customer.readDepth
      ? 1
      : clamp(1 - (brand.from - customer.readDepth) * k.noticeFall, k.noticeFloor, 1);

  const byNeed: Score['needs'] = {};
  let fit = 0;
  for (const need of needs) {
    const met = needMet(need, brand, customer);
    byNeed[need.id] = { value: met ?? silent, unknown: met == null };
    fit += customer.priorities[need.id] * byNeed[need.id].value;
  }
  const must = customer.mustHave ? byNeed[customer.mustHave] : undefined;
  return {
    brandId: brand.id,
    own: Boolean(brand.own),
    seen: noticed < chance,
    ruledOut: Boolean(must && !must.unknown && must.value === 0),
    needs: byNeed,
    fit,
    total:
      100 * ((1 - customer.aiTrust) * fit + customer.aiTrust * opinion) +
      k.taste * (-Math.log(-Math.log(taste)) - 0.577),
  };
}

const inPlay = (scores: Score[]) =>
  scores
    .filter((s) => s.seen && !s.ruledOut)
    .sort((a, b) => b.total - a.total || (a.brandId < b.brandId ? -1 : 1));

/** One customer, one answer. */
export function decide(
  customer: Customer,
  answer: BrandReading[],
  needs: Need[],
  k: Coefficients = COEFFICIENTS,
  round = 0,
  answerIndex = 0,
): Decision {
  const scores = answer.map((brand) => scoreBrand(customer, brand, needs, k, round));
  const top = inPlay(scores)[0];
  const threshold = customer.threshold + k.thresholdBase;
  const base = { customer, answerIndex, scores };

  if (!top || top.total < threshold - k.nearly) {
    return { ...base, outcome: 'nobody', brandId: null, via: null };
  }
  if (top.total < threshold) {
    // What it cares about and the answer left out: enough of it, and it asks.
    const missing = needs.reduce(
      (s, need) => s + (top.needs[need.id].unknown ? customer.priorities[need.id] : 0),
      0,
    );
    const outcome = missing > 0.22 ? 'asked' : 'kept_looking';
    return { ...base, outcome, brandId: top.brandId, via: null };
  }
  const link = answer.find((brand) => brand.id === top.brandId)?.link;
  const clicks = random(customer.seed + 17 + round * 7919)();
  return {
    ...base,
    outcome: top.own ? 'own' : 'rival',
    brandId: top.brandId,
    via: clicks < (link ? k.clickWithLink : k.clickWithoutLink) ? 'click' : 'search',
  };
}

export interface SimulationInput {
  /** The answers to one prompt on one platform, for example its last 7 days. */
  answers: BrandReading[][];
  needs: Need[];
  personas: Persona[];
  customers: number;
  seed?: number;
}

/**
 * Every customer reads one of the answers, in turn, so a day's odd answer
 * weighs no more than its share. The same seed gives the same customers, each
 * at the same answer: a before and after differ by the answers alone.
 */
export function simulate(
  { answers, needs, personas, customers, seed = 1 }: SimulationInput,
  k: Coefficients = COEFFICIENTS,
  round = 0,
): Decision[] {
  if (!answers.length || !needs.length) return [];
  return makeCustomers(personas, needs, customers, seed).map((customer) => {
    const index = customer.index % answers.length;
    return decide(customer, answers[index], needs, k, round, index);
  });
}

/** Percent of the customers by outcome; all 0 without customers. */
export function outcomeShares(decisions: Decision[]): Record<Outcome, number> {
  const shares = Object.fromEntries(OUTCOMES.map((o) => [o, 0])) as Record<Outcome, number>;
  for (const d of decisions) shares[d.outcome] += 100 / decisions.length;
  return shares;
}

/** A prompt's stage: at each, another thing is asked of the customers. */
export type Stage = 'tofu' | 'mofu' | 'bofu';

/**
 * Percent of the customers per brand: who they chose (BOFU), put on a
 * shortlist (MOFU) or remember (TOFU). Past BOFU a customer can keep several
 * brands, so the shares can add up to more than 100.
 */
export function brandShares(
  decisions: Decision[],
  stage: Stage,
  k: Coefficients = COEFFICIENTS,
): Record<string, number> {
  const shares: Record<string, number> = {};
  for (const d of decisions) {
    let kept: string[];
    if (stage === 'bofu') {
      kept = (d.outcome === 'own' || d.outcome === 'rival') && d.brandId ? [d.brandId] : [];
    } else {
      const floor =
        d.customer.threshold + k.thresholdBase - (stage === 'mofu' ? k.nearly : k.remembered);
      const near = inPlay(d.scores).filter((s) => s.total >= floor);
      kept = (stage === 'mofu' ? near.slice(0, SHORTLIST_SIZE) : near).map((s) => s.brandId);
    }
    for (const id of kept) shares[id] = (shares[id] ?? 0) + 100 / decisions.length;
  }
  return shares;
}

/** Runs behind a range. */
const RANGE_RUNS = 24;

/**
 * The range one brand's share falls in when the customers are drawn again and
 * the assumed coefficients move too: the middle 80% of the runs, and the
 * result itself. Null without a result.
 */
export function shareRange(
  input: SimulationInput,
  stage: Stage,
  brandId: string,
): { low: number; high: number } | null {
  const share = (decisions: Decision[], k?: Coefficients) =>
    brandShares(decisions, stage, k)[brandId] ?? 0;
  const result = simulate(input);
  if (!result.length) return null;
  const now = share(result);
  const runs: number[] = [];
  for (let i = 0; i < RANGE_RUNS; i += 1) {
    const draw = random(100 + i);
    const k: Coefficients = {
      ...COEFFICIENTS,
      unknown: 0.18 + 0.24 * draw(),
      tell: { ...COEFFICIENTS.tell, mentioned: 0.18 + 0.27 * draw() },
      noticeFloor: 0.2 + 0.4 * draw(),
      noticeFall: 0.7 + 0.9 * draw(),
      taste: 6 + 4 * draw(),
      halo: 0.2 + 0.3 * draw(),
    };
    runs.push(share(simulate({ ...input, seed: 1000 + i }, k, i + 1), k));
  }
  runs.sort((a, b) => a - b);
  let high = Math.max(now, runs[Math.ceil(RANGE_RUNS * 0.9) - 1]);
  // None of n is not zero for certain: the rule of three. A brand no answer
  // names, though, can't be chosen from them.
  const named = input.answers.some((a) => a.some((b) => b.id === brandId));
  if (now === 0 && named) high = Math.max(high, Math.min(30, 300 / result.length));
  return { low: Math.min(now, runs[Math.floor(RANGE_RUNS * 0.1)]), high };
}
