import type { FunnelStage } from '@/lib/funnel-stages';
import type { AnswerPath } from './answer-path';
import type { PromptBasis } from './basis';
import type { Customer, CustomerGroups } from './customers';
import type { HistoryAsk, HistoryPage } from './history';
import { STAGE_OF, STEPS, type Journey, type JourneyQuestion } from './journey';
import {
  average,
  triedIn,
  type CustomerPath,
  type Outcome,
  type PersonaSummary,
  type PredictionDetail,
  type ReasonKey,
  type ResultRow,
  type SimulationReason,
  type SimulationResults,
  type StageSummary,
  type TopicSummary,
  type TriedPrompt,
} from './results';
import type { SimulationPrompt, SimulationSetup } from './setup';
import { pathSuggestions, type PathSuggestions, type SuggestionAsk } from './suggestions';
import { unitId } from './unit';
import type { WhatIf, WhatIfChoice, WhatIfId } from './what-if';

/**
 * What early access looks through (owner, 2027-01-02): every screen as it is
 * once it is open, filled with an example. None of it is measured, and the
 * page says so. Each result is added up from its 100 agents' own decisions, so
 * the summary, the tables and the details say the same numbers. The same at
 * every read: nothing is random, stored, or asked of a model.
 */

/** The example's own brand, and the competitors in its answers. */
export const SAMPLE_BRAND = 'Nike';
const RIVALS = ['Adidas', 'ASICS', 'Brooks', 'HOKA'] as const;
const PAGE = 'https://www.nike.com/running';
const REGION = 'US';
export const SAMPLE_PLATFORMS = ['chatgpt-web', 'gemini-web', 'google-aimode'];
const AGENTS = 100;
const ANSWERS = 7;
const DAY_MS = 86_400_000;

export const SAMPLE_TOPICS = ['daily', 'trail', 'race'] as const;
type TopicKey = (typeof SAMPLE_TOPICS)[number];
/** The prompts: the topic, the step, and how often an answer names the brand. */
export const SAMPLE_PROMPTS = {
  beginners: ['daily', 'choose', 0.75],
  wide: ['daily', 'choose', 0.3],
  waterproof: ['trail', 'choose', 0.15],
  marathon: ['race', 'choose', 0.85],
  fast: ['race', 'choose', 0.6],
  cushion: ['daily', 'compare', 0.6],
  gravel: ['trail', 'compare', 0.3],
  plates: ['race', 'compare', 0.9],
  replace: ['daily', 'learn', 0.45],
  drop: ['trail', 'learn', 0.3],
} as const satisfies Record<string, readonly [TopicKey, FunnelStage, number]>;
type PromptKey = keyof typeof SAMPLE_PROMPTS;
const PROMPT_KEYS = Object.keys(SAMPLE_PROMPTS) as PromptKey[];
/** Tracked and not simulated yet: what the set-up opens with. */
export const SAMPLE_WAITING = {
  flat: 'daily',
  winter: 'trail',
  heavy: 'daily',
} as const satisfies Record<string, TopicKey>;
/** What people ask next that nobody tracks yet, by step. */
export const SAMPLE_QUESTIONS = {
  size: 'learn',
  comfortable: 'compare',
  budget: 'choose',
  tryOn: 'choose',
} as const satisfies Record<string, FunnelStage>;
export const SAMPLE_SEARCHES = ['review', 'sizes', 'compared'] as const;
export const SAMPLE_NEEDS = ['comfort', 'price', 'durable', 'weight', 'grip'] as const;
type NeedKey = (typeof SAMPLE_NEEDS)[number];
/** The personas: of 100 agents, and what matters to them, the most first. */
export const SAMPLE_PERSONAS = {
  starter: [35, ['comfort', 'price', 'durable'], 'reads', 'high', 'easily'],
  racer: [25, ['weight', 'comfort', 'durable'], 'studies', 'medium', 'normally'],
  trail: [20, ['grip', 'durable', 'comfort'], 'reads', 'medium', 'hardly'],
  saver: [20, ['price', 'durable', 'comfort'], 'skims', 'low', 'hardly'],
} as const satisfies Record<
  string,
  readonly [
    number,
    readonly NeedKey[],
    Customer['reads'],
    Customer['trusts'],
    Customer['convinced'],
  ]
>;
type PersonaKey = keyof typeof SAMPLE_PERSONAS;
const PERSONA_KEYS = Object.keys(SAMPLE_PERSONAS) as PersonaKey[];

/** Its words in the reader's language (messages: simulation.sample). */
export interface SampleWords {
  topic: (key: TopicKey) => string;
  prompt: (key: PromptKey) => string;
  waiting: (key: keyof typeof SAMPLE_WAITING) => string;
  question: (key: keyof typeof SAMPLE_QUESTIONS) => string;
  search: (key: (typeof SAMPLE_SEARCHES)[number]) => string;
  need: (key: NeedKey) => string;
  persona: (key: PersonaKey) => string;
  about: (key: PersonaKey) => string;
}

/** The same numbers for the same words (mulberry32 on a hash of them). */
function numbersOf(seed: string): () => number {
  let a = 2166136261;
  for (const c of seed) a = Math.imul(a ^ c.charCodeAt(0), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const unit = (key: string) => unitId(key, REGION);
const idOf = (key: string, platform: string) => `${key}.${platform}`;
const day = (now: number, back: number) => new Date(now - back * DAY_MS).toISOString();
const topicOf = (key: PromptKey, w: SampleWords) => {
  const id = SAMPLE_PROMPTS[key][0];
  return { id, name: w.topic(id) };
};
const PRICES: Record<string, number> = { Adidas: 130, ASICS: 145, Brooks: 140, HOKA: 155 };
const OWN_PRICE = 125;

function needsOf(w: SampleWords) {
  return SAMPLE_NEEDS.map((id) => ({
    id,
    label: w.need(id),
    kind: id === 'price' ? ('price' as const) : null,
    currency: id === 'price' ? 'USD' : null,
    period: id === 'price' ? ('once' as const) : null,
  }));
}

/** The persona of each agent, in the personas' shares. */
const AGENT_PERSONAS = PERSONA_KEYS.flatMap((key, i) =>
  Array.from({ length: SAMPLE_PERSONAS[key][0] }, () => i),
);

/** Of its seven answers, how many name the brand: fewer on Gemini, and off the road none in AI Mode. */
function namedOn(key: PromptKey, platform: string): number {
  const [topic, , share] = SAMPLE_PROMPTS[key];
  const at = SAMPLE_PLATFORMS.indexOf(platform);
  return topic === 'trail' && at === 2 ? 0 : Math.max(0, Math.round(share * ANSWERS) - (at % 2));
}

/** One prompt on one platform: seven answers, and what 100 agents decide on them. */
function predict(key: PromptKey, platform: string, w: SampleWords, now: number): PredictionDetail {
  const [, step, often] = SAMPLE_PROMPTS[key];
  const named = namedOn(key, platform);
  // Where few answers name it, it comes after the others.
  const last = often < 0.5;
  const stage = STAGE_OF[step];
  const next = numbersOf(idOf(key, platform));
  const needs = needsOf(w);
  // What the answers say of the brand is the same all through: one or two things are left out.
  const left = new Set<string>([
    SAMPLE_NEEDS[Math.floor(next() * 2) * 2],
    SAMPLE_NEEDS[3 + Math.floor(next() * 2)],
  ]);

  const answers = Array.from({ length: ANSWERS }, (_, i) => {
    const rivals = [...RIVALS].sort(() => next() - 0.5).slice(0, 3);
    const names = i < named ? [SAMPLE_BRAND, ...rivals] : [...rivals];
    // The brand isn't always the first one named.
    if (names[0] === SAMPLE_BRAND && (last || next() > 0.45)) names.splice(2, 0, names.shift()!);
    return {
      id: `${idOf(key, platform)}.${i}`,
      answeredAt: day(now, 7 - i),
      brands: names.map((name, place) => {
        const own = name === SAMPLE_BRAND;
        return {
          id: own ? 'own' : name,
          name,
          own,
          tell:
            place === 0
              ? ('best' as const)
              : place === 1
                ? ('recommended' as const)
                : ('mentioned' as const),
          price: own ? OWN_PRICE : PRICES[name],
          needs: Object.fromEntries(
            SAMPLE_NEEDS.filter((id) => id !== 'price').map((id) => [
              id,
              own ? (left.has(id) ? null : true) : next() > 0.25 ? true : null,
            ]),
          ) as Record<string, boolean | null>,
        };
      }),
    };
  });

  const customers = AGENT_PERSONAS.map((persona): CustomerPath => {
    const [, matters, reads] = SAMPLE_PERSONAS[PERSONA_KEYS[persona]];
    const at = Math.floor(next() * ANSWERS);
    const seen = answers[at].brands.slice(0, reads === 'skims' ? 2 : 4);
    const scored = seen
      .map((b, place) => ({
        id: b.id,
        score:
          (b.own ? 1.5 : 0) +
          3 -
          place * 0.8 +
          matters.filter((id) => b.needs[id]).length * 0.9 +
          next() * 2.6,
      }))
      .sort((a, b) => b.score - a.score);
    const ranked = scored.map((b) => b.id);
    const keeps = stage === 'bofu' ? 1 : stage === 'mofu' ? 2 : 1;
    const undecided = next() < (stage === 'bofu' ? 0.16 : 0.08);
    const kept = undecided ? [] : ranked.slice(0, keeps);
    const own = kept.includes('own');
    const missing = matters.find((id) => left.has(id));
    const reason = (): SimulationReason => {
      if (!answers[at].brands.some((b) => b.own)) return { key: 'absent' };
      if (!ranked.includes('own')) return { key: 'unseen' };
      if (missing) return { key: 'unsaid', needId: missing };
      return { key: next() > 0.3 ? 'opinion' : 'taste' };
    };
    const outcome: Outcome = own
      ? 'own'
      : kept.length
        ? 'rival'
        : (['asked', 'kept_looking', 'nobody'] as const)[Math.floor(next() * 3)];
    return {
      persona,
      answer: at,
      budget: 90 + Math.round(next() * 12) * 10,
      ranked,
      unseen: answers[at].brands.filter((b) => !seen.includes(b)).map((b) => b.id),
      ruledOut: [],
      outcome,
      kept,
      reason: own ? null : reason(),
      next:
        outcome === 'asked'
          ? { kind: 'ask', needId: matters[0] }
          : kept.length
            ? { kind: next() > 0.5 ? 'click' : 'search' }
            : null,
    };
  });

  const shareOf = (id: string) => customers.filter((c) => c.kept.includes(id)).length;
  const share = shareOf('own');
  const outcomes = Object.fromEntries(
    (['own', 'rival', 'asked', 'kept_looking', 'nobody'] as const).map((id) => [
      id,
      customers.filter((c) => c.outcome === id).length,
    ]),
  ) as Record<Outcome, number>;
  const reasons = countReasons(customers.flatMap((c) => c.reason ?? []));
  const labels = (ids: readonly string[]) =>
    needs.filter((n) => ids.includes(n.id)).map((n) => n.label);
  const unsaid = labels([...left]);
  return {
    id: idOf(key, platform),
    text: w.prompt(key),
    platform,
    stage,
    customers: AGENTS,
    share,
    low: Math.max(0, share - 6),
    high: Math.min(100, share + 7),
    outcomes,
    answers: ANSWERS,
    needs,
    brands: ['own', ...RIVALS]
      .map((id) => {
        const own = id === 'own';
        const of = answers.flatMap((a) =>
          a.brands.flatMap((b, place) => (b.id === id ? [{ ...b, place: place + 1 }] : [])),
        );
        return {
          id,
          name: own ? SAMPLE_BRAND : id,
          own,
          share: shareOf(id),
          facts: of.length
            ? {
                answers: of.length,
                tell: of[0].tell,
                place: Math.round(average(of.map((b) => b.place))!),
                price: of[0].price,
                otherMoney: false,
                link: own,
                needs: of[0].needs,
              }
            : null,
        };
      })
      .sort((a, b) => b.share - a.share),
    why: { missed: AGENTS - share, reasons },
    page: {
      pages: named
        ? [
            {
              url: `${PAGE}/${SAMPLE_PROMPTS[key][0]}`,
              answers: Math.max(1, named - 1),
              state: 'read',
              facts: unsaid.map((need, i) => ({ need, says: i ? 'yes' : 'missing' })),
            },
          ]
        : [],
      answers: ANSWERS,
      named: named,
      tell: !named
        ? null
        : last
          ? 'mentioned'
          : answers.find((a) => a.brands[0].own)
            ? 'best'
            : 'recommended',
      said: labels(SAMPLE_NEEDS.filter((id) => !left.has(id))),
      unmet: [],
      unsaid,
      best: Math.min(86, share + 18 + Math.round((AGENTS - share) * 0.28)),
    },
    tries: [],
    people: {
      personas: PERSONA_KEYS.map((id) => {
        const [, matters, reads, trusts, convinced] = SAMPLE_PERSONAS[id];
        return {
          name: w.persona(id),
          description: w.about(id),
          reads,
          trusts,
          convinced,
          must: null,
          matters: [...matters],
        };
      }),
      answers,
      customers,
    },
  };
}

function countReasons(all: SimulationReason[]): (SimulationReason & { count: number })[] {
  const found = new Map<string, SimulationReason & { count: number }>();
  for (const one of all) {
    const id = `${one.key}:${one.needId ?? ''}`;
    const had = found.get(id);
    if (had) had.count += 1;
    else found.set(id, { ...one, count: 1 });
  }
  return [...found.values()].sort((a, b) => b.count - a.count);
}

const worded = <T extends { key: ReasonKey; needId?: string }>(reason: T, w: SampleWords) => ({
  ...reason,
  ...(reason.needId && { need: w.need(reason.needId as NeedKey) }),
});

const predictAll = (w: SampleWords, now: number) =>
  PROMPT_KEYS.flatMap((key) =>
    SAMPLE_PLATFORMS.map((platform) => ({ key, one: predict(key, platform, w, now) })),
  );
type Predicted = ReturnType<typeof predictAll>;

function rowOf({ key, one }: Predicted[number], w: SampleWords): ResultRow {
  const rival = one.brands.find((b) => !b.own && b.share > 0);
  const [reason] = one.why!.reasons;
  return {
    id: one.id,
    promptKey: unit(key),
    promptId: key,
    region: REGION,
    text: one.text,
    topic: topicOf(key, w),
    regions: [],
    tags: [],
    platform: one.platform,
    stage: one.stage,
    share: one.share,
    low: one.low,
    high: one.high,
    rival: rival ? { name: rival.name, share: rival.share } : null,
    reason: reason ? worded({ key: reason.key, needId: reason.needId }, w) : null,
    page: one.page,
    otherMoney: null,
  };
}

/** Their reasons added up, the most common first. */
function reasonsOf(all: Predicted, w: SampleWords) {
  return countReasons(
    all.flatMap(({ one }) => one.people!.customers.flatMap((c) => c.reason ?? [])),
  )
    .slice(0, 5)
    .map((r) => worded(r, w));
}

const STAGES = [...STEPS].reverse().map((step) => STAGE_OF[step]);

export function sampleResults(w: SampleWords, now: number): SimulationResults {
  const all = predictAll(w, now);
  const stages = STAGES.map((stage): StageSummary => {
    const of = all.filter(({ one }) => one.stage === stage);
    const paths = of.flatMap(({ one }) => one.people!.customers);
    const times = (id: string) => paths.filter((c) => c.kept.includes(id)).length;
    const rivals = RIVALS.map((name) => ({ name, times: times(name) })).sort(
      (a, b) => b.times - a.times,
    );
    const own = times('own');
    return {
      stage,
      region: REGION,
      agents: AGENTS,
      prompts: of.length / SAMPLE_PLATFORMS.length,
      platforms: SAMPLE_PLATFORMS.length,
      decisions: paths.length,
      own,
      ownAgents: AGENT_PERSONAS.filter((_, i) =>
        of.some(({ one }) => one.people!.customers[i].kept.includes('own')),
      ).length,
      rival: rivals[0],
      rivals: rivals.slice(0, 3),
      others: rivals.slice(3).reduce((sum, r) => sum + r.times, 0),
      nobody: stage === 'bofu' ? paths.filter((c) => !c.kept.length).length : null,
      missed: paths.length - own,
      reasons: reasonsOf(of, w),
    };
  });
  const topics = STAGES.flatMap((stage) =>
    SAMPLE_TOPICS.flatMap((topicId): TopicSummary[] => {
      const of = all.filter(
        ({ key, one }) => one.stage === stage && SAMPLE_PROMPTS[key][0] === topicId,
      );
      if (!of.length) return [];
      const shareOf = (id: string) =>
        average(of.map(({ one }) => one.brands.find((b) => b.id === id)!.share))!;
      return [
        {
          stage,
          region: REGION,
          topicId,
          brands: [
            { id: 'own', name: SAMPLE_BRAND, own: true, share: shareOf('own') },
            ...RIVALS.map((name) => ({ id: name, name, own: false, share: shareOf(name) })).sort(
              (a, b) => b.share - a.share,
            ),
          ],
          missed: of.reduce((sum, { one }) => sum + one.why!.missed, 0),
          reasons: reasonsOf(of, w),
        },
      ];
    }),
  );
  const personas = STAGES.flatMap((stage) =>
    PERSONA_KEYS.map((id, at): PersonaSummary => {
      const of = all.filter(({ one }) => one.stage === stage);
      const mine = (one: PredictionDetail) => one.people!.customers.filter((c) => c.persona === at);
      const reason = countReasons(
        of.flatMap(({ one }) =>
          mine(one).flatMap((c) => (c.reason && c.reason.key !== 'absent' ? [c.reason] : [])),
        ),
      )[0];
      return {
        id,
        name: w.persona(id),
        stage,
        region: REGION,
        platforms: Object.fromEntries(
          SAMPLE_PLATFORMS.map((platform) => [
            platform,
            average(
              of
                .filter(({ one }) => one.platform === platform)
                .map(
                  ({ one }) =>
                    (100 * mine(one).filter((c) => c.kept.includes('own')).length) /
                    mine(one).length,
                ),
            ),
          ]),
        ),
        reason: reason ? worded({ key: reason.key, needId: reason.needId }, w) : null,
      };
    }),
  );
  return {
    run: {
      id: 'sample',
      fromDay: day(now, 7).slice(0, 10),
      toDay: day(now, 1).slice(0, 10),
      finishedAt: day(now, 1),
      customers: AGENTS,
      before: null,
    },
    rows: all.map((p) => rowOf(p, w)),
    stages,
    topics,
    personas,
    bases: sampleBases(),
  };
}

/** What says the prompts are asked: their Demand and where they came from. */
export function sampleBases(): Record<string, PromptBasis> {
  return Object.fromEntries(
    PROMPT_KEYS.map((key, i): [string, PromptBasis] => [
      key,
      {
        asked: i % 4 !== 3,
        source: i % 2 ? 'gsc' : 'keyword_import',
        demand: { level: i % 3 === 2 ? 'medium' : 'high', bars: i % 3 === 2 ? 3 : 5 },
      },
    ]),
  );
}

export function samplePrediction(id: string, w: SampleWords, now: number): PredictionDetail | null {
  const [key, ...rest] = id.split('.');
  const platform = rest.join('.');
  return key in SAMPLE_PROMPTS && SAMPLE_PLATFORMS.includes(platform)
    ? predict(key as PromptKey, platform, w, now)
    : null;
}

/** Changes add up to what the answers could win at best. */
export function sampleWhatIf(
  id: string,
  { on, price }: WhatIfChoice,
  w: SampleWords,
  now: number,
): WhatIf | null {
  const one = samplePrediction(id, w, now);
  if (!one) return null;
  const room = one.page.best - one.share;
  const unsaid = one.needs.filter((n) => one.page.unsaid.includes(n.label));
  const weights: [WhatIfId, number][] = [
    ...(one.page.named < ANSWERS ? [['name', 0.3] as [WhatIfId, number]] : []),
    ['recommend', 0.35],
    ['first', 0.25],
    ...unsaid.map((n, i): [WhatIfId, number] => [`need:${n.id}`, i ? 0.12 : 0.22]),
  ];
  const all = weights.reduce((sum, [, x]) => sum + x, 0);
  const gains = new Map(weights.map(([key, x]) => [key, Math.round((room * x) / all)]));
  const cheaper =
    price === null ? 0 : Math.round(Math.max(-12, Math.min(9, (OWN_PRICE - price) / 5)));
  const gain = on.reduce((sum, key) => sum + (gains.get(key) ?? 0), 0) + cheaper;
  const side = (share: number): WhatIf['before'] => {
    const won = share - one.share;
    return {
      share,
      low: Math.max(0, share - 6),
      high: Math.min(100, share + 7),
      outcomes: { ...one.outcomes, own: one.outcomes.own + won, rival: one.outcomes.rival - won },
    };
  };
  const changed = on.length > 0 || price !== null;
  const after = Math.max(0, Math.min(one.share + one.outcomes.rival, one.share + gain));
  const [first, second] = [...gains].sort((a, b) => b[1] - a[1]);
  return {
    before: side(one.share),
    after: changed ? side(after) : null,
    options: [...gains].map(([key, effect]) => ({ id: key, on: on.includes(key), effect })),
    priceEffect: price === null ? null : cheaper,
    pair: { on: [first[0], second[0]], share: one.share + first[1] + second[1] },
  };
}

export const sampleTried = (w: SampleWords, now: number): TriedPrompt[] =>
  triedIn(sampleResults(w, now).rows);

export function sampleHistory(
  { search, topic }: HistoryAsk,
  w: SampleWords,
  now: number,
): HistoryPage {
  const { rows, bases } = sampleResults(w, now);
  const words = search.trim().toLocaleLowerCase();
  const found = PROMPT_KEYS.map((key, i) => ({
    key,
    dates: [1, 8, 15].slice(0, 1 + (i % 3)).map((back) => day(now, back)),
    results: rows.filter((r) => r.promptId === key),
  })).filter(
    ({ results: [r] }) =>
      (!topic || r.topic?.id === topic) && (!words || r.text.toLocaleLowerCase().includes(words)),
  );
  return {
    total: found.length,
    topics: SAMPLE_TOPICS.map((id) => ({ id, name: w.topic(id) })),
    rows: found.map(({ key, dates, results }) => ({
      promptId: key,
      again: unit(key),
      times: dates.length,
      dates,
      results,
    })),
    next: null,
    bases,
  };
}

export function sampleSetup(w: SampleWords, now: number): SimulationSetup {
  const bases = sampleBases();
  const row = (
    key: string,
    text: string,
    topic: SimulationPrompt['topic'],
    stage: FunnelStage,
    named: number,
    done: string | null,
    basis: PromptBasis,
  ): SimulationPrompt => ({
    id: unit(key),
    promptId: key,
    region: REGION,
    main: true,
    text,
    topic,
    stage,
    tags: [],
    standing: Object.fromEntries(
      [...SAMPLE_PLATFORMS, 'google-aio'].map((id, at) => [
        id,
        named > 0.4 + at * 0.1 ? 'named' : 'missed',
      ]),
    ),
    done,
    basis,
    demand: typeof basis.demand === 'object' ? basis.demand.level : undefined,
  });
  return {
    limit: 50,
    country: REGION,
    platforms: [...SAMPLE_PLATFORMS, 'google-aio'],
    prompts: [
      ...PROMPT_KEYS.map((key) => {
        const [, stage, named] = SAMPLE_PROMPTS[key];
        return row(key, w.prompt(key), topicOf(key, w), stage, named, day(now, 1), bases[key]);
      }),
      ...(Object.keys(SAMPLE_WAITING) as (keyof typeof SAMPLE_WAITING)[]).map((key) => {
        const id = SAMPLE_WAITING[key];
        return row(key, w.waiting(key), { id, name: w.topic(id) }, 'choose', 0.3, null, {
          asked: true,
          source: 'paa',
          demand: { level: 'high', bars: 5 },
        });
      }),
    ],
    chosen: null,
    personas: PERSONA_KEYS.map((key) => ({
      key,
      name: w.persona(key),
      description: w.about(key),
      topic: null,
    })),
    allowance: null,
    reader: null,
  };
}

export function sampleCustomers(w: SampleWords): CustomerGroups {
  return {
    limit: 8,
    groups: [
      {
        id: 'general',
        topic: null,
        needs: needsOf(w).map(({ id, label, kind, period }) => ({ id, label, kind, period })),
        currencies: ['USD'],
        personas: PERSONA_KEYS.map((key): Customer => {
          const [share, matters, reads, trusts, convinced] = SAMPLE_PERSONAS[key];
          const order = matters as readonly string[];
          return {
            id: key,
            name: w.persona(key),
            description: w.about(key),
            share,
            priorities: Object.fromEntries(
              SAMPLE_NEEDS.map((id) => [id, [9, 7, 5][order.indexOf(id)] ?? 2]),
            ),
            mustHave: null,
            spends: key === 'saver' ? 'little' : key === 'racer' ? 'more' : 'average',
            budgets: { USD: { starter: 130, racer: 220, trail: 160, saver: 100 }[key] },
            reads,
            trusts,
            convinced,
          };
        }),
        edited: false,
        version: 'sample',
      },
    ],
  };
}

export const sampleJourneyPrompts = (w: SampleWords) =>
  PROMPT_KEYS.map((key) => ({
    id: unit(key),
    promptId: key,
    region: REGION,
    text: w.prompt(key),
    topic: topicOf(key, w),
    regions: [] as string[],
  }));

/** How the brand stands in a tracked prompt's answers, as the results have it. */
function standingOf(key: PromptKey) {
  const platforms = SAMPLE_PLATFORMS.map((id) => {
    const present = namedOn(key, id);
    return { id, answers: ANSWERS, present, named: present };
  });
  const answers = ANSWERS * platforms.length;
  const rival: string = RIVALS[PROMPT_KEYS.indexOf(key) % RIVALS.length];
  return {
    platforms,
    standing: {
      answers,
      present: platforms.reduce((sum, p) => sum + p.present, 0),
      rival,
    },
  };
}

export function sampleJourney(id: string, w: SampleWords, now: number): Journey | null {
  const key = PROMPT_KEYS.find((one) => unit(one) === id);
  if (!key) return null;
  const { rows } = sampleResults(w, now);
  const result = (of: PromptKey): JourneyQuestion['result'] => {
    const mine = rows.filter((r) => r.promptId === of);
    const top = mine.reduce((best, r) =>
      (r.rival?.share ?? 0) > (best.rival?.share ?? 0) ? r : best,
    );
    return { stage: mine[0].stage, share: average(mine.map((r) => r.share))!, rival: top.rival };
  };
  const tracked = PROMPT_KEYS.filter((one) => one !== key).map((one, i): JourneyQuestion => {
    const { standing, platforms } = standingOf(one);
    return {
      text: w.prompt(one),
      sources: i % 2 ? ['google'] : ['chatgpt', 'google'],
      step: SAMPLE_PROMPTS[one][1],
      prompt: { id: one, active: true },
      standing,
      platforms,
      rivalAnswers: 12 + (i % 5),
      site: ['runnersworld.com', 'reddit.com', 'youtube.com'][i % 3],
      result: result(one),
    };
  });
  const untracked = (Object.keys(SAMPLE_QUESTIONS) as (keyof typeof SAMPLE_QUESTIONS)[]).map(
    (one): JourneyQuestion => ({
      text: w.question(one),
      sources: ['chatgpt'],
      step: SAMPLE_QUESTIONS[one],
      prompt: null,
      standing: null,
      platforms: [],
      rivalAnswers: 0,
      site: null,
      result: null,
    }),
  );
  // As many as a map holds, every step with some.
  const questions = STEPS.flatMap((step) => [
    ...tracked.filter((q) => q.step === step).slice(0, 2),
    ...untracked.filter((q) => q.step === step),
  ]);
  return {
    prompt: { id: key, text: w.prompt(key) },
    region: REGION,
    topic: topicOf(key, w),
    standing: standingOf(key).standing,
    questions,
    behind: { step: 'choose', rival: RIVALS[2] },
    tooFew: false,
    averages: STEPS.flatMap((step) => {
      const of = questions.flatMap((q) => (q.step === step && q.result ? [q.result] : []));
      return of.length
        ? [
            {
              stage: STAGE_OF[step],
              share: average(of.map((r) => r.share))!,
              rival: of[0].rival,
              questions: of.length,
            },
          ]
        : [];
    }),
  };
}

export function samplePath(id: string, w: SampleWords): AnswerPath | null {
  const key = PROMPT_KEYS.find((one) => one === id);
  if (!key) return null;
  const at = PROMPT_KEYS.indexOf(key);
  const topic = topicOf(key, w);
  const same = PROMPT_KEYS.filter((one) => SAMPLE_PROMPTS[one][0] === topic.id);
  const rival = (i: number): string => RIVALS[(at + i) % RIVALS.length];
  return {
    prompt: { id: key, text: w.prompt(key) },
    region: REGION,
    topic: { ...topic, prompts: same.length },
    questions: [
      ...same
        .filter((one) => one !== key)
        .slice(0, 2)
        .map((one) => ({
          text: w.prompt(one),
          sources: ['chatgpt' as const, 'google' as const],
          tracked: standingOf(one).standing,
        })),
      ...(Object.keys(SAMPLE_QUESTIONS) as (keyof typeof SAMPLE_QUESTIONS)[])
        .slice(0, 3)
        .map((one) => ({ text: w.question(one), sources: ['chatgpt' as const], tracked: null })),
    ],
    searches: SAMPLE_SEARCHES.map((one, i) => ({
      query: w.search(one),
      answers: 14 - i * 3,
      place: (['here', 'absent', 'elsewhere'] as const)[i],
      ...(i === 2 && { url: `${PAGE}/guide` }),
    })),
    checked: 120,
    known: 140,
    page: {
      url: `${PAGE}/${topic.id}`,
      title: topic.name,
      cited: SAMPLE_PROMPTS[key][2] > 0.4,
      checked: true,
    },
    links: [
      { reader: 'learning', url: `${PAGE}/guide`, title: w.question('size') },
      { reader: 'ready', url: `${PAGE}/${topic.id}`, title: topic.name },
    ],
    sources: [
      {
        site: 'runnersworld.com',
        kind: 'editorial',
        answers: 13 - (at % 3),
        named: 3,
        rival: rival(0),
      },
      { site: 'reddit.com', kind: 'forum', answers: 11 - (at % 4), named: 2, rival: rival(1) },
      { site: 'youtube.com', kind: 'social', answers: 8 - (at % 3), named: 1, rival: rival(2) },
    ],
    sourceShare: 62,
    move: (['page', 'article', 'sources'] as const)[at % 3],
  };
}

export const samplePathSuggestions = (asks: SuggestionAsk[], w: SampleWords): PathSuggestions =>
  pathSuggestions(
    asks.flatMap(({ key, promptId }) => {
      const path = samplePath(promptId, w);
      return path ? [{ key, path }] : [];
    }),
  );
