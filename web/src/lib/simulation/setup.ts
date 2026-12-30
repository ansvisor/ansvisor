import type { FunnelStage } from '@/lib/funnel-stages';

/** The set-up screen's data and choices: what it offers, and what is picked. */

export type Standing = 'missed' | 'named' | 'nobody';

export interface SimulationPrompt {
  id: string;
  text: string;
  topic: { id: string; name: string } | null;
  stage: FunnelStage;
  regions: string[];
  tags: string[];
  /** By platform with answers in the last days. */
  standing: Record<string, Standing>;
}

export interface SimulationChoice {
  platforms: string[];
  customers: number;
  prompts: string[];
}

export interface SimulationSetup {
  /** Prompts one brand can choose. */
  limit: number;
  platforms: string[];
  prompts: SimulationPrompt[];
  /** What was chosen before; null before the first time. */
  chosen: SimulationChoice | null;
  /** The brand's customers by name; none before the first run. */
  personas: string[];
  /** Topics with customers of their own. */
  ownTopics: string[];
}

/** Whether customers were invented already: there are some to change. */
export const hasCustomers = (setup: SimulationSetup) =>
  setup.personas.length > 0 || setup.ownTopics.length > 0;

export type RunStatus = 'waiting' | 'running' | 'done' | 'failed';

export interface SimulationRun {
  id: string;
  status: RunStatus;
  /** Why it failed (server lib/simulation/run.js). */
  error: string | null;
  answersTotal: number;
  answersRead: number;
  finishedAt: string | null;
}

export const isLive = (run: SimulationRun | null) =>
  run?.status === 'waiting' || run?.status === 'running';

/** How many customers read. */
export const CUSTOMERS = 100;
/** Shown but not open: the API refuses it. */
export const LOCKED_CUSTOMERS = 1000;

/** How many prompts a ready-made pick has: few enough to read through. */
const PICK_SIZE = 10;
const FIRST_PLATFORMS = ['chatgpt-web', 'gemini-web', 'google-aio', 'google-aimode'];
const DEFAULT_PLATFORMS = 3;

const rankOf = (id: string) => {
  const at = FIRST_PLATFORMS.indexOf(id);
  return at < 0 ? FIRST_PLATFORMS.length : at;
};

/** The platforms people use most first. */
export function orderPlatforms(platforms: readonly string[]): string[] {
  return [...platforms].sort((a, b) => rankOf(a) - rankOf(b) || a.localeCompare(b));
}

export function defaultPlatforms(platforms: readonly string[]): string[] {
  return orderPlatforms(platforms).slice(0, DEFAULT_PLATFORMS);
}

export type StandingLine =
  | { key: 'missedAll' | 'named' | 'namedSome' | 'nobody' | 'none' }
  | { key: 'missedSome'; count: number; total: number };

/** Of the platforms picked, those the prompt has answers from. */
const answered = (prompt: SimulationPrompt, platforms: readonly string[]) =>
  platforms.flatMap((id) => (prompt.standing[id] ? [prompt.standing[id]] : []));

export const missedOn = (prompt: SimulationPrompt, platforms: readonly string[]) =>
  answered(prompt, platforms).filter((s) => s === 'missed').length;

/** How the brand stands on a prompt, in one line. */
export function standingLine(prompt: SimulationPrompt, platforms: readonly string[]): StandingLine {
  const all = answered(prompt, platforms);
  const missed = all.filter((s) => s === 'missed').length;
  const named = all.filter((s) => s === 'named').length;
  if (!all.length) return { key: 'none' };
  if (missed === all.length) return { key: 'missedAll' };
  if (missed) return { key: 'missedSome', count: missed, total: all.length };
  if (named === all.length) return { key: 'named' };
  return { key: named ? 'namedSome' : 'nobody' };
}

export type PickMode = 'suggested' | 'missed' | 'own';

const STAGE_RANK: Record<FunnelStage, number> = { choose: 0, compare: 1, learn: 2 };

/**
 * A ready-made pick: the prompts closest to buying, or those where a
 * competitor is named and the brand isn't. Only prompts with answers to read.
 */
export function readyPick(
  mode: 'suggested' | 'missed',
  prompts: readonly SimulationPrompt[],
  platforms: readonly string[],
  limit = PICK_SIZE,
): string[] {
  return prompts
    .filter((p) =>
      mode === 'missed'
        ? missedOn(p, platforms) > 0
        : p.stage !== 'learn' && answered(p, platforms).length > 0,
    )
    .sort(
      (a, b) =>
        STAGE_RANK[a.stage] - STAGE_RANK[b.stage] ||
        missedOn(b, platforms) - missedOn(a, platforms) ||
        a.text.localeCompare(b.text),
    )
    .slice(0, Math.min(limit, PICK_SIZE))
    .map((p) => p.id);
}

export interface PromptFilters {
  search: string;
  opportunity: '' | 'missed' | 'named';
  topic: string;
  stage: string;
  region: string;
  tag: string;
}

export const NO_FILTERS: PromptFilters = {
  search: '',
  opportunity: '',
  topic: '',
  stage: '',
  region: '',
  tag: '',
};

export function filterPrompts(
  prompts: readonly SimulationPrompt[],
  filters: PromptFilters,
  platforms: readonly string[],
): SimulationPrompt[] {
  const words = filters.search.trim().toLocaleLowerCase();
  return prompts.filter(
    (p) =>
      (!words || p.text.toLocaleLowerCase().includes(words)) &&
      (!filters.opportunity || answered(p, platforms).includes(filters.opportunity)) &&
      (!filters.topic || p.topic?.id === filters.topic) &&
      (!filters.stage || p.stage === filters.stage) &&
      (!filters.region || p.regions.includes(filters.region)) &&
      (!filters.tag || p.tags.includes(filters.tag)),
  );
}
