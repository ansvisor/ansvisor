import type { BasisById } from './basis';
import type { Decides, Goal, Priority, READY_INFORM, TaskKind } from './agents';

/** What the AI agents' runs came to (server lib/simulation/agents/results.js). */

export type CompanyType =
  | 'own'
  | 'rival'
  | 'company'
  | 'guide'
  | 'video'
  | 'forum'
  | 'list'
  | 'other';

/** A task in the list of one run. */
export interface AgentTaskRow {
  id: string;
  /** Null for a task written by hand, or once its prompt is deleted. */
  promptId: string | null;
  kind: TaskKind;
  text: string;
  found: boolean;
  /** Why nothing was found to try. */
  reason: string | null;
  tries: number;
  /** Tries that chose the brand, or relied on its page the most. */
  chosen: number;
  /** For a question: answers with the brand's name in them. */
  named: number | null;
  /** The other one chosen the most. */
  rival: { name: string; type: CompanyType; chosen: number } | null;
}

export interface AgentRunRow {
  id: string;
  finished_at: string;
  tasks_total: number;
}

export interface AgentResults {
  /** The latest first. */
  runs: AgentRunRow[];
  /** The one `tasks` are of. */
  run: AgentRunRow;
  tasks: AgentTaskRow[];
  /** What the tracked prompts behind the tasks are based on. */
  bases?: BasisById;
  /** The target pages two or more of the tasks share, the one of most tasks first. */
  pages?: { url: string; tasks: number }[];
  /** The actions made of suggestions so far, by `actionKey`. */
  made?: Record<string, string>;
}

/** A change that several tasks of one page share (server agents/page-results.js). */
export interface PageChange {
  change: ChangeKey;
  /** What its words depend on; null where they don't. */
  kind: TaskKind | null;
  book: boolean;
  place: string | null;
  state: AgentCompany['state'];
  /** The page it is made on; null where a new one is written. */
  url: string | null;
  /** The search to be found for. */
  query: string | null;
  tasks: number;
  promptIds: string[];
  effect: ChangeEffect;
  /** Its page isn't the one looked at: the agents opened another of the brand's. */
  elsewhere: boolean;
}

/** One page over the latest result of each of its prompts. */
export interface AgentPageResult {
  url: string;
  tasks: (AgentTaskRow & { runId: string })[];
  /** Those with a result that end in a choice: the average is of them. */
  buying: number;
  /** Times chosen of 100; null without any. */
  average: number | null;
  /** The one that beat the brand in most of them. */
  winner: { name: string; tasks: number } | null;
  /** The average now and with every suggestion done; null with a result of older rules. */
  rise: { from: number; to: number } | null;
  changes: PageChange[];
  /** What the agents look at and the page doesn't say, though writing it alone brings nothing. */
  missing: Omit<PageChange, 'effect'>[];
  bases?: BasisById;
}

/** What a page says; null or absent: not found there. */
export interface AgentFacts {
  fits?: boolean | 'partly' | null;
  price?: number | null;
  speed?: number | null;
  place?: boolean | null;
  features?: number | null;
  rating?: number | null;
  returns?: { free?: boolean; days?: number } | null;
  short?: true | null;
  steps?: true | null;
  expert?: true | null;
  visual?: true | null;
  name?: 'part' | 'aside' | 'absent';
  wishes?: Record<string, boolean | null>;
}
export type FactKey = Exclude<keyof AgentFacts, 'wishes'>;

export interface AgentCompany {
  id: string;
  own: boolean;
  name: string;
  type: CompanyType;
  url: string | null;
  /** It was in a search result. */
  seen: boolean;
  /** Why its page couldn't be opened; null for one that was. */
  state: 'closed' | 'gone' | 'unread' | null;
  facts: AgentFacts;
}

/** A behaviour as it was when the run started. */
export interface RunBehaviour {
  id: string;
  /** Null for a ready-made one. */
  name: string | null;
  priorities: (Priority | (typeof READY_INFORM)[number])[];
  decides: Decides;
  wish: string | null;
}

/** The steps of a try, in order. */
export const AGENT_STEPS = ['search', 'page', 'conditions', 'choice'] as const;
export type AgentStep = (typeof AGENT_STEPS)[number];

interface StepSums {
  tries: number;
  /** By company: its tries that got through each step. */
  reached: Record<string, number[]>;
  loss: { step: AgentStep; lost: number } | null;
}

export interface AgentOutcome {
  tries: number;
  chosen: Record<string, number>;
  nobody: number;
  /** Of all tries under '*', and of each behaviour's under its id. */
  steps: Record<string, StepSums>;
  /** For a question: how each source shows in the answers. */
  names: Record<string, { recommended: number; named: number; link: number }> | null;
}

export interface AgentResult {
  id: string;
  runId: string;
  promptId: string | null;
  finishedAt: string;
  kind: TaskKind;
  task: {
    text: string;
    goal: Goal | null;
    budget: number | null;
    days: number | null;
    place: string | null;
    country: string | null;
    currency: string | null;
  };
  found: boolean;
  reason: string | null;
  /** The searches made. */
  queries: string[];
  companies: AgentCompany[];
  own: string | null;
  behaviours: RunBehaviour[];
  /** Null without tries. */
  outcome: AgentOutcome | null;
  /** By behaviour, the try that tells the most; null for a result of older rules. */
  examples: Record<string, AgentTry | null> | null;
  /** What the brand could change, the most effect first; null for a result of older rules. */
  changes: AgentChange[] | null;
  /** The brand's price where it is over the budget: to try, never to suggest. */
  overBudget: { price: number; budget: number } | null;
}

/** Those with words of their own, in the order they are shown after the brand. */
const SHOWN = 4;

/** The brand first, the others by this count, most first; without those at none. */
function ranked(companies: AgentCompany[], count: (c: AgentCompany) => number) {
  return [
    ...companies.filter((c) => c.own),
    ...companies.filter((c) => !c.own && count(c) > 0).sort((a, b) => count(b) - count(a)),
  ];
}

/** Whom the tries chose: the brand, the next few, the rest together, nobody. */
export function whoChosen({
  companies,
  outcome,
}: {
  companies: AgentCompany[];
  outcome: Pick<AgentOutcome, 'chosen' | 'nobody'> | null;
}) {
  const count = (c: AgentCompany) => outcome?.chosen[c.id] ?? 0;
  const [own, ...others] = ranked(companies, count);
  return {
    own: own ? count(own) : 0,
    others: others.slice(0, SHOWN).map((company) => ({ company, times: count(company) })),
    rest: others.slice(SHOWN).reduce((sum, c) => sum + count(c), 0),
    nobody: outcome?.nobody ?? 0,
  };
}

/** For a question: whose name the answers carry, the brand first. */
export function whoNamed({ companies, outcome }: AgentResult) {
  const names = outcome?.names;
  if (!names) return [];
  const of = (c: AgentCompany) => names[c.id] ?? { recommended: 0, named: 0, link: 0 };
  const inText = (c: AgentCompany) => of(c).recommended + of(c).named;
  // One used but never named counts too, behind every name.
  return ranked(companies, (c) => inText(c) + of(c).link / 1000)
    .slice(0, SHOWN + 1)
    .map((company) => ({ company, ...of(company), total: inText(company) }));
}

/** The brand's way through the tries: how many were left after each step, and lost at it. */
export function wayOf({ own, outcome }: AgentResult, behaviour = '*') {
  const sums = outcome?.steps[behaviour];
  const reached = (own && sums?.reached[own]) || [0, 0, 0, 0];
  return AGENT_STEPS.map((step, i) => ({
    step,
    left: reached[i],
    lost: (i ? reached[i - 1] : (sums?.tries ?? 0)) - reached[i],
  }));
}

/** What the task asked of every page, by the fact that settles it. */
export const askedOf = ({ kind, task }: AgentResult): FactKey[] =>
  kind === 'inform'
    ? ['fits']
    : [
        'fits',
        ...(task.budget ? (['price'] as const) : []),
        ...(task.days ? (['speed'] as const) : []),
        ...(task.place ? (['place'] as const) : []),
      ];

/** What the brand's opened page doesn't say of what was asked. */
export function silentOn(result: AgentResult): FactKey[] {
  const own = result.companies.find((c) => c.own);
  if (!own?.seen || own.state) return [];
  return askedOf(result).filter((key) => (own.facts[key] ?? null) === null);
}

/** What the brand's page says that the task doesn't allow: its price, its days, its place. */
export function unmetOf({ kind, task, companies }: AgentResult) {
  const own = companies.find((c) => c.own);
  if (!own || own.state || kind === 'inform') return [];
  const { price, speed, place } = own.facts;
  const { budget, days } = task;
  return [
    ...(budget && price != null && price > budget
      ? [{ fact: 'price' as const, has: price, most: budget }]
      : []),
    ...(days && speed != null && speed > days
      ? [{ fact: 'speed' as const, has: speed, most: days }]
      : []),
    ...(task.place && place === false ? [{ fact: 'place' as const, place: task.place }] : []),
  ];
}

/** What the pages are compared on. */
export const comparedOn = ({ kind, task }: AgentResult): FactKey[] =>
  kind === 'inform'
    ? ['fits', 'short', 'steps', 'expert', 'visual', 'name']
    : [
        'fits',
        'price',
        'speed',
        ...(task.place ? (['place'] as const) : []),
        'features',
        'rating',
        'returns',
      ];

/** The companies to compare: the brand, and those chosen most or else found. */
export function comparedWith({ companies, outcome }: AgentResult) {
  const reached = outcome?.steps['*'].reached ?? {};
  // Equal choices are settled by how often they were opened.
  return ranked(companies, (c) => (outcome?.chosen[c.id] ?? 0) + (reached[c.id]?.[1] ?? 0) / 1000)
    .filter((c) => c.own || !c.state)
    .slice(0, SHOWN + 1);
}

/** Where the brand is chosen least first; those without a result last. */
export const weakestFirst = (tasks: readonly AgentTaskRow[]) =>
  [...tasks].sort(
    (a, b) =>
      Number(b.found) - Number(a.found) ||
      a.chosen - b.chosen ||
      (a.named ?? 0) - (b.named ?? 0) ||
      (b.rival?.chosen ?? 0) - (a.rival?.chosen ?? 0),
  );

/** Another is ahead of the brand in it. */
export const isLost = ({ found, rival, chosen }: AgentTaskRow) =>
  found && (rival?.chosen ?? 0) > chosen;

/** What can be changed on the brand's side: only what wasn't found there. */
export type ChangeKey = 'found' | 'open' | FactKey;
export type ChangeEffect = 'high' | 'some' | 'low';
/** The server's effects as the chips word them. */
export const EFFECTS = { high: 'high', some: 'medium', low: 'low' } as const;

export interface AgentChange {
  change: ChangeKey;
  /** How many more of the 100 tries it alone would bring. An estimate. */
  more: number;
  /** How many beside all the other changes: two may only help together. */
  together: number;
  effect: ChangeEffect;
}

/** The changes to suggest: one that brings nothing is none. */
export const suggestedOf = ({ changes }: Pick<AgentResult, 'changes'>) =>
  (changes ?? []).filter((c) => c.more > 0 || c.together > 0);

/**
 * What the agents look at and the page doesn't say, though writing it would
 * bring nothing in the tries: shown as missing, with no effect promised.
 */
export const missingOf = ({ changes }: Pick<AgentResult, 'changes'>) =>
  (changes ?? [])
    .filter((c) => c.more <= 0 && c.together <= 0)
    .filter(({ change }) => !['open', 'found', 'name'].includes(change));

/** The key an action made of a suggestion is known by: the same one isn't made twice. */
export function actionKey(suggestion: string) {
  const key = `simulation:${suggestion}`;
  if (key.length <= 180) return key;
  // A long address: its start, and a number that tells it from the others.
  let sum = 0;
  for (const letter of key) sum = (Math.imul(sum, 31) + letter.codePointAt(0)!) >>> 0;
  return `${key.slice(0, 160)}:${sum}`;
}

/** What a what-if can try: a change, or the price at the budget. */
export type TryKey = ChangeKey | 'budget';

interface WhatIfSums {
  chosen: number;
  /** For a question: answers with the brand's name in them. */
  named: number | null;
  /** By company. */
  sums: Record<string, number>;
  nobody: number;
}
export interface AgentWhatIf {
  /** The changes made; those not open are left out. */
  on: TryKey[];
  before: WhatIfSums;
  after: WhatIfSums;
}

/** For a question: the sites to be on, as the agents used them most. */
export const sitesToBeOn = ({ kind, companies, outcome }: AgentResult) =>
  kind === 'inform'
    ? companies
        .filter((c) => ['guide', 'video', 'forum', 'list'].includes(c.type))
        .map((company) => ({ company, times: outcome?.chosen[company.id] ?? 0 }))
        .filter((s) => s.times > 0)
        .sort((a, b) => b.times - a.times)
    : [];

/** One of the tries, step by step. Companies by their ids, as it came across them. */
export interface AgentTry {
  behaviour: string;
  found: string[];
  opened: string[];
  passed: string[];
  chosen: string | null;
  /** For a question: how each source of its answer shows in it. */
  names?: Record<string, 'recommended' | 'named' | 'link'>;
}

/** The map: at each step who was left, most first, and what the brand lost there. */
export function mapOf(result: AgentResult, behaviour = '*') {
  const { companies, outcome } = result;
  const sums = outcome?.steps[behaviour];
  const at = (c: AgentCompany, i: number) => sums?.reached[c.id]?.[i] ?? 0;
  // The same few at every step: those that got the furthest, a later step before an earlier.
  const far = (c: AgentCompany) =>
    AGENT_STEPS.reduce((sum, _, i) => sum + at(c, i) * 1000 ** (i - 3), 0);
  const shown = ranked(companies, far).slice(0, SHOWN + 1);
  const way = wayOf(result, behaviour);
  const most = Math.max(...way.map((s) => s.lost));
  const biggest = most > 0 ? way.find((s) => s.lost === most)!.step : null;
  return {
    tries: sums?.tries ?? 0,
    biggest: way.find((s) => s.step === biggest) ?? null,
    steps: way.map(({ step, left, lost }, i) => ({
      step,
      lost,
      left,
      /** The brand was still there when the step began. */
      came: (i ? way[i - 1].left : (sums?.tries ?? 0)) > 0,
      companies: shown
        .map((company) => ({ company, times: at(company, i) }))
        .sort((a, b) => b.times - a.times || Number(b.company.own) - Number(a.company.own)),
    })),
  };
}
