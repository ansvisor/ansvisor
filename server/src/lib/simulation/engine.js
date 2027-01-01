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

/**
 * How the answer speaks of a brand, strongest first; 'against': it advises
 * not to choose it.
 * @typedef {'best' | 'recommended' | 'reserved' | 'mentioned' | 'against'} Tell
 *
 * @typedef {object} Need
 * @property {string} id
 * @property {'price'} [kind] - 'price': met when the brand's price is within the customer's budget.
 *
 * What one answer says of one brand.
 * @typedef {object} BrandReading
 * @property {string} id
 * @property {boolean} [own] - The customer's own brand. It only labels the result, never the scores.
 * @property {Tell} tell
 * @property {number} from - Where in the answer the brand first appears, 0 (start) to 1 (end).
 * @property {boolean} link - A link beside its name, not only in the sources.
 * @property {number | null} [price]
 * @property {Record<string, boolean | null | undefined>} facts - By need: met, not met, or null when the answer doesn't say.
 *
 * @typedef {object} Persona
 * @property {string} id
 * @property {number} share - Its share of the customers; any scale.
 * @property {Record<string, number>} priorities - By need, any scale: turned into shares of 1.
 * @property {number | null} [budget] - The most it pays; none when price is no matter of a budget.
 * @property {string | null} [mustHave] - A need it won't do without: a brand said not to meet it is out.
 * @property {number} readDepth - How much of an answer it reads closely, 0-1.
 * @property {number} aiTrust - How much the answer's own opinion weighs against the facts, 0-1.
 * @property {number} threshold - How hard it is to convince, 0-100.
 *
 * @typedef {object} SimulationInput
 * @property {BrandReading[][]} answers - The answers to one prompt on one platform, for example its last 7 days.
 * @property {Need[]} needs
 * @property {Persona[]} personas
 * @property {number} customers
 * @property {number} [seed]
 *
 * A prompt's stage: at each, another thing is asked of the customers.
 * @typedef {'tofu' | 'mofu' | 'bofu'} Stage
 */

/**
 * The starting coefficients. An install can use its own: every function takes them.
 * @typedef {typeof COEFFICIENTS} Coefficients
 */
export const COEFFICIENTS = {
  /** What a need the answer is silent on is worth, 0-1. */
  unknown: 0.3,
  /** How much a strong recommendation lifts that. */
  halo: 0.35,
  tell: { best: 1, recommended: 0.8, reserved: 0.5, mentioned: 0.3, against: 0 },
  /** The least chance of noticing a brand below where the customer reads. */
  noticeFloor: 0.35,
  noticeFall: 1.1,
  /** Personal taste, in points: random, the same size for every brand. */
  taste: 8,
  /** Added to a persona's threshold, so that choosing nobody is as real here. */
  thresholdBase: 26,
  /** Points below the threshold at which a customer still keeps a brand in mind. */
  nearly: 14,
  remembered: 30,
  clickWithLink: 0.4,
  clickWithoutLink: 0.08,
};

/** Goes up with every change to the rules or the starting coefficients. */
export const ENGINE_VERSION = 1;

export const OUTCOMES = ['own', 'rival', 'asked', 'kept_looking', 'nobody'];

/** A shortlist holds this many brands at most. */
export const SHORTLIST_SIZE = 3;

/** At a budget overrun of up to this share, the price half meets the need. */
const BUDGET_STRETCH = 1.1;

const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));

/** Mulberry32: small, seeded, the same on every machine. */
export function random(seed) {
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
export function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** The customers, split over the personas by share (largest remainders). */
export function makeCustomers(personas, needs, count, seed = 1) {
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
  const customers = [];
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

const onBudget = (need, brand, customer) =>
  need.kind === 'price' && brand.price != null && customer.budget != null;

/** Met (1), not met (0), half met, or null: the answer doesn't say. */
function needMet(need, brand, customer) {
  if (onBudget(need, brand, customer)) {
    if (brand.price <= customer.budget) return 1;
    return brand.price <= customer.budget * BUDGET_STRETCH ? 0.5 : 0;
  }
  const fact = brand.facts[need.id];
  return fact == null ? null : Number(fact);
}

function scoreBrand(customer, brand, needs, k, round) {
  const draw = random((customer.seed ^ hash(brand.id)) + round * 7919);
  const noticed = draw();
  const taste = clamp(draw(), 1e-6, 1 - 1e-6);
  const opinion = k.tell[brand.tell];
  const silent = Math.min(0.75, k.unknown + k.halo * opinion * opinion);
  const chance =
    brand.from <= customer.readDepth
      ? 1
      : clamp(1 - (brand.from - customer.readDepth) * k.noticeFall, k.noticeFloor, 1);
  const byNeed = {};
  let fit = 0;
  for (const need of needs) {
    const met = needMet(need, brand, customer);
    byNeed[need.id] = {
      value: met ?? silent,
      unknown: met == null,
      // Too dear for this customer: the answer itself says nothing bad of the price.
      over: met < 1 && onBudget(need, brand, customer),
    };
    fit += customer.priorities[need.id] * byNeed[need.id].value;
  }
  const must = customer.mustHave ? byNeed[customer.mustHave] : undefined;
  return {
    brandId: brand.id,
    own: Boolean(brand.own),
    tell: brand.tell,
    seen: noticed < chance,
    ruledOut: Boolean(must && !must.unknown && must.value === 0),
    needs: byNeed,
    fit,
    total:
      100 * ((1 - customer.aiTrust) * fit + customer.aiTrust * opinion) +
      k.taste * (-Math.log(-Math.log(taste)) - 0.577),
  };
}

/** The brands still in the running for a customer, best first. */
export const inPlay = (scores) =>
  scores
    .filter((s) => s.seen && !s.ruledOut)
    .sort((a, b) => b.total - a.total || (a.brandId < b.brandId ? -1 : 1));

/** One customer, one answer. */
export function decide(customer, answer, needs, k = COEFFICIENTS, round = 0, answerIndex = 0) {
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

/**
 * Every customer reads one of the answers, in turn, so a day's odd answer
 * weighs no more than its share. The same seed gives the same customers, each
 * at the same answer: a before and after differ by the answers alone.
 */
export function simulate(
  { answers, needs, personas, customers, seed = 1 },
  k = COEFFICIENTS,
  round = 0,
) {
  if (!answers.length || !needs.length) return [];
  return makeCustomers(personas, needs, customers, seed).map((customer) => {
    const index = customer.index % answers.length;
    return decide(customer, answers[index], needs, k, round, index);
  });
}

/** Percent of the customers by outcome; all 0 without customers. */
export function outcomeShares(decisions) {
  const shares = Object.fromEntries(OUTCOMES.map((o) => [o, 0]));
  for (const d of decisions) shares[d.outcome] += 100 / decisions.length;
  return shares;
}

/**
 * The brands one customer ends up with: the one they chose (BOFU), their
 * shortlist (MOFU) or those they remember (TOFU).
 */
export function keptBrands(decision, stage, k = COEFFICIENTS) {
  const { customer, outcome, brandId, scores } = decision;
  if (stage === 'bofu') {
    return (outcome === 'own' || outcome === 'rival') && brandId ? [brandId] : [];
  }
  const floor = customer.threshold + k.thresholdBase - (stage === 'mofu' ? k.nearly : k.remembered);
  const near = inPlay(scores).filter((s) => s.total >= floor);
  return (stage === 'mofu' ? near.slice(0, SHORTLIST_SIZE) : near).map((s) => s.brandId);
}

/**
 * Percent of the customers per brand (keptBrands). Past BOFU a customer can
 * keep several brands, so the shares can add up to more than 100.
 */
export function brandShares(decisions, stage, k = COEFFICIENTS) {
  const shares = {};
  for (const d of decisions) {
    for (const id of keptBrands(d, stage, k))
      shares[id] = (shares[id] ?? 0) + 100 / decisions.length;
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
export function shareRange(input, stage, brandId, base = COEFFICIENTS) {
  const share = (decisions, k) => brandShares(decisions, stage, k)[brandId] ?? 0;
  const result = simulate(input, base);
  if (!result.length) return null;
  const now = share(result, base);
  const runs = [];
  for (let i = 0; i < RANGE_RUNS; i += 1) {
    const draw = random(100 + i);
    const k = {
      ...base,
      unknown: 0.18 + 0.24 * draw(),
      tell: { ...base.tell, mentioned: 0.18 + 0.27 * draw() },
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
