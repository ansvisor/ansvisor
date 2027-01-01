/**
 * Customer simulation's results as the screens show them. Everything is
 * worked out on the server (server/src/lib/simulation); here rows are only
 * grouped and averaged.
 */

import type { BasisById } from './basis';
import type { WhatIfId, WhatIfSide } from './what-if';

export type ResultStage = 'tofu' | 'mofu' | 'bofu';
/** Closest to a purchase first: the stage a person opens on. */
export const RESULT_STAGES: ResultStage[] = ['bofu', 'mofu', 'tofu'];

export interface ResultRow {
  id: string;
  /** One prompt in one country (unit.ts). */
  promptKey: string;
  /** Null for a prompt deleted since. */
  promptId: string | null;
  /** The country its answers are from; '' for none. */
  region: string;
  text: string;
  topic: { id: string; name: string } | null;
  /** The same to show: none where there is no other country to tell it from. */
  regions: string[];
  tags: string[];
  platform: string;
  stage: ResultStage;
  /** Percent of the customers. */
  share: number;
  low: number | null;
  high: number | null;
  rival: { name: string; share: number } | null;
  /** The most common one. */
  reason: WordedReason | null;
  page: OwnPage;
  /** The country's currency, where some prices in the answers aren't clearly in it; else null. */
  otherMoney: string | null;
}

/** A reason with its need already in words. */
export type WordedReason = SimulationReason & { need?: string };

/** How opening an own page went when the simulation ran; none where it wasn't tried. */
export type PageState = 'read' | 'gone' | 'unread';

/** It says it has it, says it doesn't, doesn't speak of it, or it can't be told. */
export type PageSays = 'yes' | 'no' | 'missing' | 'unsure';
export interface PageFact {
  need: string;
  says: PageSays;
  /** The page's own words. */
  quote?: string;
}

/** The brand's own page in a prompt's answers on one platform, and what they say of the brand. */
export interface OwnPage {
  /** Those the answers cite, the most cited first. */
  pages: { url: string; answers: number; state?: PageState; facts?: PageFact[] }[];
  answers: number;
  /** Answers naming the brand, and how they speak of it. */
  named: number;
  tell: Tell | null;
  said: string[];
  unmet: string[];
  unsaid: string[];
  /** The share if the answers said it has all of these and recommended it; a price left out. */
  best: number;
}

/** A stage in one country in counts, over all its prompts and platforms. */
export interface StageSummary {
  stage: ResultStage;
  region: string;
  agents: number;
  prompts: number;
  platforms: number;
  /** Made: a prompt a platform didn't answer has none. */
  decisions: number;
  /** Those that went to the brand, and the different agents who made them. */
  own: number;
  ownAgents: number;
  rival: { name: string; times: number } | null;
  /** The competitors that came out most, and how often the rest of them did. */
  rivals: { name: string; times: number }[];
  others: number;
  /** Decisions that went to no brand; null past BOFU, where one agent can keep several. */
  nobody: number | null;
  /** Decisions without the brand, and the most common reasons for them. */
  missed: number;
  reasons: (WordedReason & { count: number })[];
}

/** A topic's average at one stage; `topicId` is null for the prompts without one. */
export interface TopicSummary {
  stage: ResultStage;
  region: string;
  topicId: string | null;
  /** The own brand first, then the strongest. */
  brands: { id: string; name: string; own: boolean; share: number }[];
  /** Agents who didn't end up with the brand, and the reasons for most of them. */
  missed: number;
  reasons: (WordedReason & { count: number })[];
}

export interface PersonaSummary {
  id: string;
  name: string;
  stage: ResultStage;
  region: string;
  /** The brand's share by platform. */
  platforms: Record<string, number | null>;
  /** What stopped them where an answer named the brand. */
  reason: WordedReason | null;
}

export interface SimulationResults {
  /** What says each prompt is really asked, added to what the API gives; none when it couldn't be read. */
  bases?: BasisById;
  run: {
    id: string;
    fromDay: string;
    toDay: string;
    finishedAt: string;
    customers: number;
    /** When the run before it finished; null for the first. */
    before?: string | null;
    /** Asked for and without a result, so not counted: usually there were no answers. */
    empty?: { text: string; regions: string[] }[];
  } | null;
  rows: ResultRow[];
  stages: StageSummary[];
  topics: TopicSummary[];
  personas: PersonaSummary[];
}

/** One country's part of the results: another's answers are never averaged with them. */
export function inCountry(results: SimulationResults, region: string): SimulationResults {
  const here = <T extends { region: string }>(list: T[]) => list.filter((r) => r.region === region);
  return {
    run: results.run,
    rows: here(results.rows),
    stages: here(results.stages),
    topics: here(results.topics),
    personas: here(results.personas),
  };
}

/** The four ways to look at the results. */
export const RESULT_VIEWS = ['prompts', 'topics', 'personas', 'pages'] as const;
export type ResultView = (typeof RESULT_VIEWS)[number];

/** The latest run's results, each against the prompt's own last one before (server lib/simulation/compare.js). */
export interface Comparison {
  runId: string;
  /**
   * By the latest run's results; null for one that can't be compared. A change
   * of 0 could be chance, unless it is the `same` to the last digit.
   * `finishedAt`: when the run it is compared with finished.
   */
  results: Record<
    string,
    { was: number; change: number; same: boolean; finishedAt: string } | null
  >;
  /**
   * Those not compared because of it: the AI platforms read in one run alone,
   * where a persona's budget comes from the prices of the platforms read.
   */
  platforms: Record<string, string[]>;
  /** Those not compared because another AI model read the answers then. */
  models?: string[];
}

/** Where the results stand: kept while another tab is open. */
export interface ResultPlace {
  view: ResultView;
  /** The country; null for the one with the most results. */
  region: string | null;
  /** Null: the stage closest to a purchase that has results. */
  stage: ResultStage | null;
  /** The topic opened, '' for the prompts without one. */
  topic: string | null;
  /** The result opened, over the topic it was opened from. */
  open: string | null;
  /** The prompt whose way into the answers is shown, over what it was opened from. */
  path: string | null;
  /** The whole list of the view, on a page of its own. */
  all: boolean;
  sort: PromptSort;
  /** Null: in detail while the prompts are few. */
  layout: PromptLayout | null;
}
export type PromptLayout = 'table' | 'detailed';
export const FIRST_PLACE: ResultPlace = {
  view: 'prompts',
  region: null,
  stage: null,
  topic: null,
  open: null,
  path: null,
  all: false,
  sort: 'weakest',
  layout: null,
};

export interface ResultNeed {
  id: string;
  label: string;
  kind: 'price' | null;
  currency: string | null;
  period: 'month' | 'year' | 'once' | null;
}

export type Tell = 'best' | 'recommended' | 'reserved' | 'mentioned' | 'against';

export interface ResultBrand {
  id: string;
  name: string;
  own: boolean;
  share: number;
  /** What the answers say of it; null where none names it. */
  facts: {
    answers: number;
    tell: Tell;
    place: number;
    price: number | null;
    /** It has a price, but none clearly in the country's currency. */
    otherMoney: boolean;
    link: boolean;
    needs: Record<string, boolean | null>;
  } | null;
}

/** One main reason a customer didn't end up with the brand. */
export interface SimulationReason {
  key: ReasonKey;
  needId?: string;
}

export type ReasonKey =
  | 'absent'
  | 'unseen'
  | 'must'
  | 'opinion'
  | 'unsaid'
  | 'unmet'
  | 'over'
  | 'taste';

export type Outcome = 'own' | 'rival' | 'asked' | 'kept_looking' | 'nobody';
export const OUTCOMES: Outcome[] = ['own', 'rival', 'asked', 'kept_looking', 'nobody'];

export interface SavedTry {
  id: string;
  on: WhatIfId[];
  price: number | null;
  after: WhatIfSide;
}

export interface PredictionDetail {
  id: string;
  text: string;
  platform: string;
  stage: ResultStage;
  customers: number;
  share: number;
  low: number | null;
  high: number | null;
  outcomes: Record<Outcome, number>;
  answers: number;
  needs: ResultNeed[];
  brands: ResultBrand[];
  /** Null for a run of older rules. */
  why: { missed: number; reasons: (SimulationReason & { count: number })[] } | null;
  page: OwnPage;
  /** The "what if" tries saved for it, the oldest first. */
  tries: SavedTry[];
  /** Each customer's path; null for a run of older rules. */
  people: SimulationPeople | null;
}

/** What one customer read, compared, decided and does next. */
export interface CustomerPath {
  /** Its place in `personas` and in `answers`. */
  persona: number;
  answer: number;
  budget: number | null;
  /** Brand ids: compared, best first; not read as far as; and ruled out by a must-have. */
  ranked: string[];
  unseen: string[];
  ruledOut: string[];
  outcome: Outcome;
  /** The brands it ends up with, by the stage's measure. */
  kept: string[];
  /** Why not the own brand; null when it is among them. */
  reason: SimulationReason | null;
  next: { kind: 'click' | 'search' } | { kind: 'ask'; needId?: string } | null;
}

export interface SimulationPeople {
  personas: {
    name: string;
    description: string;
    reads: 'skims' | 'reads' | 'studies';
    trusts: 'low' | 'medium' | 'high';
    convinced: 'easily' | 'normally' | 'hardly';
    must: string | null;
    /** Need ids, the most important first. */
    matters: string[];
  }[];
  answers: {
    id: string;
    answeredAt: string;
    /** In the answer's own order. */
    brands: {
      id: string;
      name: string;
      own: boolean;
      tell: Tell;
      price: number | null;
      needs: Record<string, boolean | null>;
    }[];
  }[];
  customers: CustomerPath[];
}

/** Where the customers of a stage ended up: what they did (BOFU), or whom they kept. */
export type PeopleGroup = Outcome | 'kept' | 'others' | 'none';

export function groupOf(customer: CustomerPath, stage: ResultStage): PeopleGroup {
  if (stage === 'bofu') return customer.outcome;
  if (!customer.kept.length) return 'none';
  return customer.reason ? 'others' : 'kept';
}

/** The customers' places in the list by where they ended up, the own brand's first. */
export function groupPeople(customers: readonly CustomerPath[], stage: ResultStage) {
  const keys: PeopleGroup[] = stage === 'bofu' ? OUTCOMES : ['kept', 'others', 'none'];
  return keys
    .map((key) => ({
      key,
      at: customers.flatMap((c, i) => (groupOf(c, stage) === key ? [i] : [])),
    }))
    .filter((group) => group.at.length > 0);
}

export interface QuestionResult {
  key: string;
  promptId: string | null;
  region: string;
  text: string;
  topic: ResultRow['topic'];
  regions: string[];
  tags: string[];
  byPlatform: Map<string, ResultRow>;
  /** The competitor with the highest share on any one platform. */
  rival: { name: string; share: number; platform: string } | null;
}

export interface TopicResult {
  topic: { id: string; name: string } | null;
  questions: QuestionResult[];
}

export const average = (list: number[]) =>
  list.length ? list.reduce((sum, n) => sum + n, 0) / list.length : null;

/** The mean share of the questions with an answer there; null without any. */
export const platformAverage = (questions: QuestionResult[], platform: string) =>
  average(questions.flatMap((q) => q.byPlatform.get(platform)?.share ?? []));

/** One stage's rows as questions under their topics, those without one last. */
export function groupResults(rows: ResultRow[]): TopicResult[] {
  const topics = new Map<string, TopicResult>();
  const questions = new Map<string, QuestionResult>();
  for (const row of rows) {
    let question = questions.get(row.promptKey);
    if (!question) {
      question = {
        key: row.promptKey,
        promptId: row.promptId,
        region: row.region,
        text: row.text,
        topic: row.topic,
        regions: row.regions,
        tags: row.tags,
        byPlatform: new Map(),
        rival: null,
      };
      questions.set(row.promptKey, question);
      const id = row.topic?.id ?? '';
      if (!topics.has(id)) topics.set(id, { topic: row.topic, questions: [] });
      topics.get(id)!.questions.push(question);
    }
    question.byPlatform.set(row.platform, row);
    if (row.rival && row.rival.share > (question.rival?.share ?? 0))
      question.rival = { ...row.rival, platform: row.platform };
  }
  return [...topics.values()].sort(
    (a, b) =>
      Number(!a.topic) - Number(!b.topic) ||
      (a.topic?.name ?? '').localeCompare(b.topic?.name ?? ''),
  );
}

export type PromptSort = 'weakest' | 'strongest' | 'name';

/** Anything with a name and shares in order, by the average of its shares. */
export function sortByShare<T>(
  list: readonly T[],
  by: PromptSort,
  nameOf: (one: T) => string,
  sharesOf: (one: T) => number[],
): T[] {
  const way = by === 'name' ? 0 : by === 'weakest' ? 1 : -1;
  return list
    .map((one) => ({ one, name: nameOf(one), mean: average(sharesOf(one)) ?? 0 }))
    .sort((a, b) => way * (a.mean - b.mean) || a.name.localeCompare(b.name))
    .map(({ one }) => one);
}

const promptShares = (q: QuestionResult) => [...q.byPlatform.values()].map((r) => r.share);

/** The prompts in order, by their average over the platforms. */
export const sortPrompts = (questions: QuestionResult[], by: PromptSort) =>
  sortByShare(questions, by, (q) => q.text, promptShares);

/** The topics in order, by their average over their prompts' platforms. */
export const sortTopics = (topics: TopicResult[], by: PromptSort) =>
  sortByShare(
    topics,
    by,
    (g) => g.topic?.name ?? '',
    (g) => g.questions.flatMap(promptShares),
  );

/** The personas in order, by their average over the platforms. */
export const sortPersonas = (personas: PersonaSummary[], by: PromptSort) =>
  sortByShare(
    personas,
    by,
    (p) => p.name,
    (p) => Object.values(p.platforms).filter((share) => share !== null),
  );

/** Each prompt once at its stage, in the order the results list them. */
export function promptsOf(rows: ResultRow[]): (QuestionResult & { stage: ResultStage })[] {
  return RESULT_STAGES.flatMap((stage) =>
    groupResults(rows.filter((r) => r.stage === stage)).flatMap((group) =>
      group.questions.map((q) => ({ ...q, stage })),
    ),
  );
}

/** A prompt to switch to: its result on each platform by the prediction's id. */
export interface TriedPrompt {
  key: string;
  promptId: string | null;
  region: string;
  text: string;
  topic: ResultRow['topic'];
  regions: string[];
  tags: string[];
  stage: ResultStage;
  platforms: Record<string, string>;
}

/** A run's prompts to switch between, by topic. */
export const triedIn = (rows: ResultRow[]): TriedPrompt[] =>
  promptsOf(rows).map(
    ({ key, promptId, region, text, topic, regions, tags, stage, byPlatform }) => ({
      key,
      promptId,
      region,
      text,
      topic,
      regions,
      tags,
      stage,
      platforms: Object.fromEntries([...byPlatform].map(([platform, { id }]) => [platform, id])),
    }),
  );

/** The result of the platform where being recommended would change the most. */
export const mostToGain = (rows: readonly ResultRow[]) =>
  [...rows].sort((a, b) => b.page.best - b.share - (a.page.best - a.share))[0];

/** An address without its scheme, as short as it can be read. */
export const shortUrl = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
