import type { FunnelStage } from '@/lib/funnel-stages';
import type { SimulationAllowance } from '@/lib/simulation/allowance';
import type { DemandLevel } from '@/lib/prompt-demand';
import { askedFirst, type PromptBasis } from '@/lib/simulation/basis';
import type { SimulationReader } from '@/lib/simulation/reader';

/** The set-up screen's data and choices: what it offers, and what is picked. */

export type Standing = 'missed' | 'named' | 'nobody';

/** A tracked prompt in one of its countries (unit.ts): each is picked, and counted, on its own. */
export interface SimulationPrompt {
  id: string;
  promptId: string;
  /** '' for a prompt tracked in no country. */
  region: string;
  /** The one of its countries that is picked without asking. */
  main: boolean;
  text: string;
  topic: { id: string; name: string } | null;
  stage: FunnelStage;
  tags: string[];
  /** By platform with answers in the last days. */
  standing: Record<string, Standing>;
  /** When a finished run last had it; null before the first. */
  done: string | null;
  /** As Tracked Prompts shows it; none when it isn't known. */
  demand?: DemandLevel;
  /** What says people ask it; none when it couldn't be read. */
  basis?: PromptBasis;
}

/** A kind of customer the brand has: agents are made from it. */
export interface SimulationPersona {
  /** Its own among all the brand's personas. */
  key: string;
  name: string;
  description: string;
  /** The one topic it reads for; null for every topic without its own. */
  topic: { id: string; name: string } | null;
}

export interface SimulationChoice {
  platforms: string[];
  customers: number;
  /** Their ids: a prompt in a country. */
  prompts: string[];
  /** Keys of the personas left out: one added later reads. */
  personasOff: string[];
}

export interface SimulationSetup {
  /** Prompts one brand can choose. */
  limit: number;
  /** The brand's own country; null when it isn't known. */
  country?: string | null;
  platforms: string[];
  prompts: SimulationPrompt[];
  /** What was chosen before; null before the first time. */
  chosen: SimulationChoice | null;
  /** Every topic's; none before the first run. */
  personas: SimulationPersona[];
  /** This month's prompts; null on a server without an allowance. */
  allowance?: SimulationAllowance | null;
  /** Whose AI model reads; null where there is only Ansvisor's. */
  reader?: SimulationReader | null;
}

/** The most prompts to pick: a simulation's, or what is left of the month. */
export const roomOf = ({ limit, allowance }: SimulationSetup) =>
  allowance?.left ? Math.min(limit, allowance.left) : limit;

/** Whether that number is what is left of the month. */
export const isMonthly = ({ limit, allowance }: SimulationSetup) =>
  Boolean(allowance?.left && allowance.left <= limit);

/** Whether customers were invented already: there are some to change. */
export const hasCustomers = (setup: SimulationSetup) => setup.personas.length > 0;

export type RunStatus = 'waiting' | 'running' | 'done' | 'failed';

export interface SimulationRun {
  id: string;
  status: RunStatus;
  /** Why it failed (server lib/simulation/run.js). */
  error: string | null;
  answersTotal: number;
  answersRead: number;
  /** It only waits for its turn (server lib/simulation/turns.js). */
  inLine?: boolean;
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

export const hasAnswers = (prompt: SimulationPrompt, platforms: readonly string[]) =>
  answered(prompt, platforms).length > 0;

/** The platforms with answers to any of these prompts: the others have nothing to read. */
export const readablePlatforms = (
  platforms: readonly string[],
  prompts: readonly SimulationPrompt[],
) => platforms.filter((id) => prompts.some((p) => p.standing[id]));

/** Whether a prompt can be picked: it has answers from some platform. */
export const canPick = (prompt: SimulationPrompt) => Object.keys(prompt.standing).length > 0;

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

/** Where the prompts to pick from come: whole topics, the tracked list, or a ready list. */
export type PromptSource = 'topic' | 'own' | 'missed' | 'suggested';

const STAGE_RANK: Record<FunnelStage, number> = { choose: 0, compare: 1, learn: 2 };

/**
 * The prompts of a source, those with a basis first and then the most telling: those of the topics picked,
 * those where a competitor is named and the brand isn't, or the few closest to
 * buying. The last two only list prompts with answers to read.
 */
export function sourcePrompts(
  source: Exclude<PromptSource, 'own'>,
  prompts: readonly SimulationPrompt[],
  platforms: readonly string[],
  topics: readonly string[] = [],
): SimulationPrompt[] {
  const stage = (a: SimulationPrompt, b: SimulationPrompt) =>
    STAGE_RANK[a.stage] - STAGE_RANK[b.stage];
  const missed = (a: SimulationPrompt, b: SimulationPrompt) =>
    missedOn(b, platforms) - missedOn(a, platforms);
  const demand = (a: SimulationPrompt, b: SimulationPrompt) =>
    Number(b.demand === 'high') - Number(a.demand === 'high');
  if (source === 'suggested') {
    const found = prompts
      .filter((p) => p.stage !== 'learn' && hasAnswers(p, platforms))
      .sort(
        (a, b) => askedFirst(a, b) || stage(a, b) || missed(a, b) || a.text.localeCompare(b.text),
      );
    const first = new Set([...new Set(found.map((p) => p.promptId))].slice(0, PICK_SIZE));
    return found.filter((p) => first.has(p.promptId));
  }
  return prompts
    .filter((p) =>
      source === 'missed'
        ? missedOn(p, platforms) > 0
        : p.topic !== null && topics.includes(p.topic.id),
    )
    .sort(
      (a, b) =>
        // One without answers has nothing to read.
        Number(hasAnswers(b, platforms)) - Number(hasAnswers(a, platforms)) ||
        askedFirst(a, b) ||
        missed(a, b) ||
        demand(a, b) ||
        stage(a, b) ||
        a.text.localeCompare(b.text),
    );
}

/**
 * What a source ticks: its first prompts with answers and no result yet, up to
 * the limit. Each in its main country alone: another one costs as much again,
 * so the person ticks it.
 */
export function pickFrom(
  listed: readonly SimulationPrompt[],
  platforms: readonly string[],
  limit: number,
): string[] {
  return listed
    .filter((p) => p.main && !p.done && hasAnswers(p, platforms))
    .slice(0, limit)
    .map((p) => p.id);
}

/**
 * What the set-up opens with: what was chosen and has no result yet, all of it
 * after a run that failed or the one prompt tried on an own AI key, and before the first choice the ones closest to
 * buying. Never one without answers: it would give nothing again.
 */
export function firstPick(
  { chosen, prompts, limit, reader }: SimulationSetup,
  platforms: readonly string[],
  again: boolean,
): string[] {
  if (!chosen?.prompts.length)
    return pickFrom(sourcePrompts('suggested', prompts, platforms), platforms, limit);
  const open = new Set(
    prompts.flatMap((p) =>
      (again || !p.done || p.id === reader?.last?.unit) && hasAnswers(p, platforms) ? [p.id] : [],
    ),
  );
  return chosen.prompts.filter((id) => open.has(id));
}

/** Each prompt of a list once: in its main country, else the first one listed. */
export function oncePerPrompt(listed: readonly SimulationPrompt[]): SimulationPrompt[] {
  const one = new Map<string, SimulationPrompt>();
  for (const p of listed) if (p.main || !one.has(p.promptId)) one.set(p.promptId, p);
  return [...one.values()];
}

/** The list with a prompt's countries together, the main one first. */
export function byPrompt(listed: readonly SimulationPrompt[]): SimulationPrompt[][] {
  const groups = new Map<string, SimulationPrompt[]>();
  for (const p of listed) groups.set(p.promptId, [...(groups.get(p.promptId) ?? []), p]);
  return [...groups.values()].map((of) => of.sort((a, b) => Number(b.main) - Number(a.main)));
}

/** Picks all of these with answers, each prompt once, up to the limit: those without a result yet first. */
export function fillWith(
  picked: ReadonlySet<string>,
  listed: readonly SimulationPrompt[],
  platforms: readonly string[],
  limit: number,
): Set<string> {
  const next = new Set(picked);
  const readable = oncePerPrompt(listed).filter((p) => hasAnswers(p, platforms));
  for (const { id } of readable.sort((a, b) => Number(!!a.done) - Number(!!b.done)))
    if (next.size < limit) next.add(id);
  return next;
}

/** Which prompts to list by whether they have a result. */
export const DONE_FILTERS = ['all', 'notDone', 'done'] as const;
export type DoneFilter = (typeof DONE_FILTERS)[number];
export const byDone = <P extends { done: string | null }>(
  prompts: readonly P[],
  filter: DoneFilter,
): P[] =>
  filter === 'all' ? [...prompts] : prompts.filter((p) => !!p.done === (filter === 'done'));

/**
 * The personas who read these prompts: a topic's own, and the general ones
 * for every topic without its own. All of them while no prompt is picked.
 */
export function readersOf(
  personas: readonly SimulationPersona[],
  picked: readonly SimulationPrompt[],
): SimulationPersona[] {
  if (!picked.length) return [...personas];
  const withOwn = new Set(personas.flatMap((p) => (p.topic ? [p.topic.id] : [])));
  const reading = new Set(
    picked.map((p) => (p.topic && withOwn.has(p.topic.id) ? p.topic.id : null)),
  );
  return personas.filter((p) => reading.has(p.topic?.id ?? null));
}

/** The first group of readers with nobody left in it: its topic, or null for the general one. */
export function emptyGroup(
  readers: readonly SimulationPersona[],
  off: ReadonlySet<string>,
): { topic: SimulationPersona['topic'] } | null {
  const left = new Set(readers.filter((p) => !off.has(p.key)).map((p) => p.topic?.id));
  const none = readers.find((p) => !left.has(p.topic?.id));
  return none ? { topic: none.topic } : null;
}

export interface PromptFilters {
  search: string;
  opportunity: '' | 'missed' | 'named';
  topic: string;
  stage: string;
  demand: string;
  /** `asked` has a basis, `guess` has none. */
  basis: '' | 'asked' | 'guess';
  region: string;
  tag: string;
}

export const NO_FILTERS: PromptFilters = {
  search: '',
  opportunity: '',
  topic: '',
  stage: '',
  demand: '',
  basis: '',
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
      (!filters.demand || p.demand === filters.demand) &&
      (!filters.basis || p.basis?.asked === (filters.basis === 'asked')) &&
      (!filters.region || p.region === filters.region) &&
      (!filters.tag || p.tags.includes(filters.tag)),
  );
}
