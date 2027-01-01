import type { FunnelStage } from '@/lib/funnel-stages';
import { askedFirst, type PromptBasis } from '@/lib/simulation/basis';
import type { SimulationAllowance } from '@/lib/simulation/allowance';
import type { RunStatus } from '@/lib/simulation/setup';

/** The AI agents' set-up (server lib/simulation/agents): what it offers, and what is picked. */

/** 'choose' ends in a company chosen, 'inform' in an answer and its sources. */
export type TaskKind = 'choose' | 'inform';

export interface AgentPrompt {
  id: string;
  text: string;
  topic: { id: string; name: string } | null;
  stage: FunnelStage;
  /** A first guess, until it is worded as a task. */
  kind: TaskKind;
  /** When agents last did it with a result; null before the first. */
  done: string | null;
  /** What says people really ask it; none when that couldn't be read. */
  basis?: PromptBasis;
}

export const PRIORITIES = ['price', 'speed', 'features', 'rating', 'returns'] as const;
export type Priority = (typeof PRIORITIES)[number];
export const DECIDES = ['first', 'compare', 'strict'] as const;
export type Decides = (typeof DECIDES)[number];
/** What an own behaviour looks at, at most. */
export const MOST_PRIORITIES = 3;

/** The ready-made behaviours, as the server has them (agents/behaviours.js). */
export const READY_CHOOSE = [
  'cheapest',
  'fastest',
  'features',
  'trust',
  'balanced',
  'returns',
  'first',
  'strict',
] as const;
export const READY_INFORM = ['short', 'steps', 'expert', 'visual'] as const;

export interface OwnBehaviour {
  id: string;
  name: string;
  priorities: Priority[];
  decides: Decides;
  wish: string | null;
}
export type NewBehaviour = Omit<OwnBehaviour, 'id' | 'wish'> & { wish: string };

/** The behaviours that are on: ready-made ones by key, own ones by id. */
export interface ChosenBehaviours {
  choose: string[];
  inform: string[];
}

export interface AgentRun {
  id: string;
  status: RunStatus;
  error: string | null;
  tasks_total: number;
  tasks_done: number;
  /** It only waits for its turn. */
  in_line?: boolean;
  finished_at: string | null;
}

export interface AgentSetup {
  /** Tasks in one simulation. */
  limit: number;
  /** The brand's own first; empty when none is known. */
  countries: { code: string; currency: string | null }[];
  prompts: AgentPrompt[];
  behaviours: ChosenBehaviours & { own: OwnBehaviour[]; most: number };
  run: AgentRun | null;
  allowance: SimulationAllowance | null;
  /** Nothing starts before: too many tasks gave no result in 30 days. */
  pausedUntil: string | null;
}

/** A prompt worded as a task; in its own words where that failed. */
export interface WordedTask {
  promptId: string;
  kind: TaskKind;
  task: string;
  worded: boolean;
}

/** How far a task goes. Its last step is only named, never made. */
export const GOALS = ['find', 'buy', 'book', 'offer'] as const;
export type Goal = (typeof GOALS)[number];

export interface AgentTask {
  promptId: string | null;
  kind: TaskKind;
  text: string;
  goal?: Goal;
  budget?: number | null;
  days?: number | null;
  place?: string;
  country?: string;
}

export const MAX_TASK = 500;
/** Tries made of each task. */
export const TRIES = 100;

/** The most tasks to pick: one simulation's, or what is left. */
export const agentRoom = ({ limit, allowance }: Pick<AgentSetup, 'limit' | 'allowance'>) =>
  allowance?.left ? Math.min(limit, allowance.left) : limit;

export interface AgentFilters {
  search: string;
  topic: string;
  stage: string;
  basis: '' | 'asked' | 'guess';
}
export const NO_AGENT_FILTERS: AgentFilters = { search: '', topic: '', stage: '', basis: '' };

/** The prompts that fit the filters, those with a basis first. */
export function findPrompts(
  prompts: readonly AgentPrompt[],
  { search, topic, stage, basis }: AgentFilters,
): AgentPrompt[] {
  const words = search.trim().toLocaleLowerCase();
  return prompts
    .filter(
      (p) =>
        (!words || p.text.toLocaleLowerCase().includes(words)) &&
        (!topic || p.topic?.id === topic) &&
        (!stage || p.stage === stage) &&
        (!basis || p.basis?.asked === (basis === 'asked')),
    )
    .sort(askedFirst);
}

/** A number typed by a person; null for nothing, NaN for what is no number from above zero to a billion. */
export function typedNumber(text: string, { whole = false } = {}): number | null {
  const typed = text.trim();
  if (!typed) return null;
  const number = Number(typed);
  return number > 0 && number <= 1e9 && (!whole || Number.isInteger(number)) ? number : NaN;
}
