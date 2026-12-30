import type { FunnelStage } from '@/lib/funnel-stages';

/**
 * A new brand's first prompts (owner, 2026-12-30): 50, the 25 setup starts
 * with and as many more from its first list, counted on Prompt Suggestions
 * while they are picked, with one button that picks the rest. On a plan that
 * tracks fewer, the plan's own number; with no limit (self-hosted), 50 is
 * only what we suggest. server/src/lib/first-picks.js asks them at once.
 */
export const FIRST_PROMPTS = 50;

/** How long after a brand is added its first prompts are counted. */
export const FIRST_PROMPTS_DAYS = 14;

export function firstPromptsGoal(maxPrompts: number | null): number {
  return maxPrompts === null || maxPrompts < 0
    ? FIRST_PROMPTS
    : Math.min(FIRST_PROMPTS, maxPrompts);
}

export function isNewBrand(createdAt: string | undefined, now: number): boolean {
  const at = createdAt ? Date.parse(createdAt) : NaN;
  return Number.isFinite(at) && now - at < FIRST_PROMPTS_DAYS * 24 * 60 * 60 * 1000;
}

/** Of every five picked: two near a purchase, two comparing, one learning. */
const MIX: readonly FunnelStage[] = ['choose', 'compare', 'choose', 'compare', 'learn'];

interface Pickable {
  id: string;
  funnelStage?: FunnelStage | null;
  topicId?: string | null;
  topicName?: string | null;
}

/**
 * `count` suggestions in the best mix: the stages in MIX's order, and in
 * each the topic picked least so far, so no topic takes them all. The
 * list's own order decides between equals. One without a stage goes last.
 */
export function pickTheRest<T extends Pickable>(list: readonly T[], count: number): T[] {
  const left = [...list];
  const picked: T[] = [];
  const perTopic = new Map<string, number>();
  const topicOf = (s: Pickable) => s.topicId ?? s.topicName ?? '';
  for (let turn = 0; picked.length < count && left.length > 0; turn += 1) {
    const stage = MIX[turn % MIX.length];
    const ofStage = left.filter((s) => s.funnelStage === stage);
    const staged = left.filter((s) => s.funnelStage);
    const from = ofStage.length > 0 ? ofStage : staged.length > 0 ? staged : left;
    let best = from[0];
    for (const s of from) {
      if ((perTopic.get(topicOf(s)) ?? 0) < (perTopic.get(topicOf(best)) ?? 0)) best = s;
    }
    picked.push(best);
    left.splice(left.indexOf(best), 1);
    perTopic.set(topicOf(best), (perTopic.get(topicOf(best)) ?? 0) + 1);
  }
  return picked;
}

/** Nothing more came for this long after every first prompt was answered: its slower platforms are in too. */
export const FIRST_ANSWERS_QUIET_MS = 90_000;
/** Nothing more came for this long: a prompt AI didn't answer isn't waited for. */
export const FIRST_ANSWERS_GIVE_UP_MS = 10 * 60_000;

/** How far AI is with a brand's first prompts. */
export interface FirstAnswers {
  /** The first prompts tracked, at most FIRST_PROMPTS. */
  prompts: number;
  /** Those with an answer. */
  answered: number;
  /** Their results are in: there is something to see on Tracked. */
  ready: boolean;
}

export function firstAnswersOf(
  promptIds: readonly string[],
  answers: readonly { prompt_id: string | null; created_at: string }[],
  now: number,
): FirstAnswers {
  const ids = new Set(promptIds);
  const answered = new Set<string>();
  let newest = 0;
  for (const { prompt_id, created_at } of answers) {
    if (!prompt_id || !ids.has(prompt_id)) continue;
    answered.add(prompt_id);
    newest = Math.max(newest, Date.parse(created_at) || 0);
  }
  const quiet = now - newest;
  return {
    prompts: ids.size,
    answered: answered.size,
    ready:
      answered.size > 0 &&
      quiet >= (answered.size === ids.size ? FIRST_ANSWERS_QUIET_MS : FIRST_ANSWERS_GIVE_UP_MS),
  };
}
