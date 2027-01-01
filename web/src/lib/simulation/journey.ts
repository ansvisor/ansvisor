import { FUNNEL_STAGES, type FunnelStage } from '@/lib/funnel-stages';
import {
  namesBrand,
  rivalsIn,
  standingLevel,
  standingOf,
  type QuestionSource,
  type Standing,
  type StandingLevel,
  type StoredAnswer,
} from './next-questions';
import { topSite } from './answer-path';
import type { ResultStage } from './results';

/**
 * The journey map: the questions people ask after a prompt, in three steps,
 * and how the brand stands in the answers to each. Works on stored answers and
 * results. Nothing carries a brand from one step to the next: nobody measured
 * that.
 */

/** Questions on one map (server lib/simulation/journey.js reads as many). */
export const JOURNEY_QUESTIONS = 12;
/** Fewer answers than this don't tell which step is behind. */
const LEAST_ANSWERS = 5;

export const STEPS = FUNNEL_STAGES;
export const STEP_OF: Record<ResultStage, FunnelStage> = {
  tofu: 'learn',
  mofu: 'compare',
  bofu: 'choose',
};
export const STAGE_OF: Record<FunnelStage, ResultStage> = {
  learn: 'tofu',
  compare: 'mofu',
  choose: 'bofu',
};

/** An average over the platforms simulated, in percent of the agents. */
export interface JourneyResult {
  stage: ResultStage;
  share: number;
  rival: { name: string; share: number } | null;
}

export interface JourneyQuestion {
  text: string;
  sources: QuestionSource[];
  step: FunnelStage;
  /** The tracked prompt that asks it; null when none does. */
  prompt: { id: string; active: boolean } | null;
  standing: Standing | null;
  /** By platform with answers; `named` without those that only cite the site. */
  platforms: { id: string; answers: number; present: number; named: number }[];
  /** Answers that name `standing.rival`. */
  rivalAnswers: number;
  /** The site most answers cite. */
  site: string | null;
  result: JourneyResult | null;
}

export interface Journey {
  prompt: { id: string; text: string };
  /** The country all its answers are from; '' for none. */
  region: string;
  topic: { id: string; name: string } | null;
  /** How the brand stands on the prompt itself. */
  standing: Standing;
  /** In the order of the steps. */
  questions: JourneyQuestion[];
  /** The step furthest behind the competitor it names most; null when none is, or it isn't known. */
  behind: { step: FunnelStage; rival: string } | null;
  /** Too few answers in every step to tell. */
  tooFew: boolean;
  averages: (JourneyResult & { questions: number })[];
}

/** What only the API knows of a map (server lib/simulation/journey.js). */
export interface JourneySide {
  /** One for each text. */
  steps: FunnelStage[];
  /** By the tracked prompt's id. */
  results: Record<string, JourneyResult>;
  averages: Journey['averages'];
}

/** The ask for it. */
export const journeyQuery = (texts: string[], promptIds: string[], region: string) =>
  new URLSearchParams([
    ['region', region],
    // They travel in the address: the start of a question tells its step.
    ...texts.map((text) => ['text', text.slice(0, 150)]),
    ...promptIds.map((id) => ['prompt', id]),
  ]);

export type QuestionState = StandingLevel | 'untracked' | 'tracked' | 'waiting' | 'paused';

export function stateOf({ prompt, standing }: JourneyQuestion): QuestionState {
  if (standing?.fresh) return standing.fresh;
  if (!prompt) return 'untracked';
  const level = standingLevel(standing);
  return level === 'unknown' && !prompt.active ? 'paused' : level;
}

/** Whether there are answers to read. */
export const isKnown = (q: JourneyQuestion) => Boolean(q.standing?.answers);

export const FILTERS = ['all', 'behind', 'untracked'] as const;
export type JourneyFilter = (typeof FILTERS)[number];
export function passes(question: JourneyQuestion, filter: JourneyFilter): boolean {
  if (filter === 'all') return true;
  const state = stateOf(question);
  return filter === 'behind' ? state === 'few' || state === 'absent' : state === 'untracked';
}

export function countOf(questions: readonly JourneyQuestion[]) {
  const count = { strong: 0, few: 0, absent: 0, unknown: 0 };
  for (const q of questions) {
    const state = stateOf(q);
    count[state === 'strong' || state === 'few' || state === 'absent' ? state : 'unknown'] += 1;
  }
  return count;
}

/** How a question stands on each platform with answers. */
export function platformsOf(answers: StoredAnswer[]): JourneyQuestion['platforms'] {
  const ids = [...new Set(answers.flatMap((a) => a.platform ?? []))];
  return ids.map((id) => {
    const of = answers.filter((a) => a.platform === id);
    const { present } = standingOf(of);
    return { id, answers: of.length, present, named: of.filter(namesBrand).length };
  });
}

export const questionOf = (
  base: Pick<JourneyQuestion, 'text' | 'sources' | 'step' | 'prompt' | 'result'>,
  answers: StoredAnswer[],
): JourneyQuestion => ({
  ...base,
  standing: base.prompt && standingOf(answers),
  platforms: platformsOf(answers),
  rivalAnswers: rivalsIn(answers)[0]?.answers ?? 0,
  site: topSite(answers),
});

/**
 * The step where a competitor is named most ahead of the brand, by the part
 * of its answers. Both are counted by name: which answers cite a competitor's
 * site isn't kept.
 */
export function furthestBehind(
  answersOf: Record<FunnelStage, StoredAnswer[]>,
): Pick<Journey, 'behind' | 'tooFew'> {
  const steps = STEPS.flatMap((step) => {
    const answers = answersOf[step];
    if (answers.length < LEAST_ANSWERS) return [];
    const [rival] = rivalsIn(answers);
    const own = answers.filter(namesBrand).length;
    return [{ step, rival: rival?.name, gap: ((rival?.answers ?? 0) - own) / answers.length }];
  });
  const [first] = steps.sort((a, b) => b.gap - a.gap);
  return {
    behind: first?.rival && first.gap > 0 ? { step: first.step, rival: first.rival } : null,
    tooFew: !steps.length,
  };
}
