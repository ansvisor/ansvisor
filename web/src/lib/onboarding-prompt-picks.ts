import { FUNNEL_STAGES, type FunnelStage } from '@/lib/funnel-stages';
import type { PromptOrigin } from '@/lib/prompt-origin';

/** How many of the suggested prompts the onboarding prompts step ticks at first. */
export const DEFAULT_PICKED_PROMPTS = 25;

export interface PromptPick {
  text: string;
  picked: boolean;
  /** The funnel stage it was written for; none for a prompt typed in. */
  stage?: FunnelStage | null;
  /** It came from another tool's file (#3841), with the file's tags and countries. */
  fromFile?: boolean;
  /** The person typed it on the step. */
  typed?: boolean;
  /** It came from another brand's setup (#4239), and what it said before its name was replaced. */
  copied?: boolean;
  was?: string;
  platforms?: string[];
  models?: string[];
  tags?: string[];
  regions?: string[];
}

/** Where a prompt of the step comes from, kept with it when it is saved (00751). */
export function pickOrigin(pick: PromptPick, topic: string): PromptOrigin {
  if (pick.fromFile) return { source: 'import' };
  return pick.typed ? { source: 'manual' } : { source: 'setup', ...(topic && { detail: topic }) };
}

export interface TopicPromptPicks {
  topic: string;
  prompts: PromptPick[];
}

/** A topic's prompts as written (generatePromptsFromTopics), none ticked yet. */
export interface WrittenTopicPrompts {
  topic: string;
  prompts: string[];
  stages?: (FunnelStage | null)[];
}

/**
 * A topic's prompts, stage by stage in turn (Learn, Compare, Choose, then
 * again), each stage's in their order: the first three are one of each, so
 * the prompts ticked first cover every stage. Without stages, as written.
 */
export function mixedByStage(
  prompts: string[],
  stages?: (FunnelStage | null)[],
): { text: string; stage: FunnelStage | null }[] {
  const items = prompts.map((text, i) => ({ text, stage: stages?.[i] ?? null }));
  if (!stages) return items;
  const queues = [...FUNNEL_STAGES, null].map((stage) =>
    items.filter((item) => item.stage === stage),
  );
  const mixed: typeof items = [];
  for (let rank = 0; mixed.length < items.length; rank++) {
    for (const queue of queues) if (rank < queue.length) mixed.push(queue[rank]);
  }
  return mixed;
}

/**
 * The prompts step's checklist from the generated groups: `count` prompts
 * ticked, a topic at a time (each topic's first prompt, then each one's
 * second, and so on), so every topic starts with some and the person
 * unticks the rest of what they don't want. Written for funnel stages
 * (owner, 11 Dec 2026), each topic's prompts are mixed by stage first
 * (mixedByStage), so those ticked cover Learn, Compare and Choose.
 */
export function withDefaultPicks(
  groups: WrittenTopicPrompts[],
  count: number = DEFAULT_PICKED_PROMPTS,
): TopicPromptPicks[] {
  const ticked = groups.map(() => 0);
  let left = count;
  for (let rank = 0; left > 0; rank++) {
    let more = false;
    groups.forEach((group, i) => {
      if (left > 0 && rank < group.prompts.length) {
        ticked[i]++;
        left--;
        more = true;
      }
    });
    if (!more) break;
  }
  return groups.map((group, i) => ({
    topic: group.topic,
    prompts: mixedByStage(group.prompts, group.stages).map(({ text, stage }, rank) => ({
      text,
      picked: rank < ticked[i],
      ...(stage ? { stage } : {}),
    })),
  }));
}

/**
 * Prompts the brand may still track on the organization's plan: its cap less
 * what the organization's other brands use. Null when unknown (not read yet,
 * or the read failed) or unlimited (-1).
 */
export function promptRoom(
  capacity: { maxPrompts: number; used: number } | null | undefined,
): number | null {
  if (!capacity || capacity.maxPrompts === -1) return null;
  return Math.max(0, capacity.maxPrompts - capacity.used);
}

/**
 * How many prompts the step ticks at first: 25 (four or five for each of the
 * six suggested topics; owner, 2026-12-30), or the plan's room when it has less, so nothing starts
 * out waiting for a spot.
 */
export function defaultPickCount(room: number | null): number {
  return room === null ? DEFAULT_PICKED_PROMPTS : Math.min(DEFAULT_PICKED_PROMPTS, room);
}

/** The ticked prompts: the ones the step saves, and counts toward the plan. */
export function pickedCount(groups: TopicPromptPicks[]): number {
  return groups.reduce((sum, group) => sum + group.prompts.filter((p) => p.picked).length, 0);
}

/** How many topics are ticked by hand in setup; another tool's file or brand may bring more. */
export const SETUP_TOPICS_MAX = 10;

/**
 * A typed topic, ticked on the step's list. One already listed, in whatever
 * case, is ticked instead of added twice. With no room left nothing changes.
 */
export function addTopicChoice(
  listed: string[],
  selected: ReadonlySet<string>,
  typed: string,
  max: number = SETUP_TOPICS_MAX,
): { listed: string[]; selected: Set<string> } {
  const name = typed.trim();
  const same = listed.find((topic) => topic.toLowerCase() === name.toLowerCase());
  const next = new Set(selected);
  if (!name || (selected.size >= max && !(same && selected.has(same)))) {
    return { listed, selected: next };
  }
  next.add(same ?? name);
  return { listed: same ? listed : [...listed, name], selected: next };
}

/**
 * Whether the topics are the ones saved already, in any order: Back on
 * Topics, then Continue, saves them again only when they changed. Null:
 * none saved yet, or a save that failed half-way.
 */
export function sameTopics(saved: readonly string[] | null, topics: readonly string[]): boolean {
  return saved !== null && saved.length === topics.length && topics.every((t) => saved.includes(t));
}

/**
 * The topics selected with no prompts on the prompts step yet: the only ones
 * Continue on Topics writes prompts for (owner, 12 Dec 2026), so going back
 * spends no second AI generation on the list made already. A topic whose
 * prompts couldn't be written has an empty group, so it is asked again.
 */
export function topicsWithoutPrompts(groups: TopicPromptPicks[], topics: string[]): string[] {
  return topics.filter((topic) => !groups.some((g) => g.topic === topic && g.prompts.length > 0));
}

/**
 * The prompts step's groups for the topics selected, in their order (owner,
 * 12 Dec 2026): a topic with prompts on the step keeps its group as it is,
 * ticks and prompts typed in with it; the others take theirs from `written`
 * (by name, else in turn, for a name the model changed), or an empty one when
 * none was written (the writing failed). Groups of topics no longer selected
 * go. The new groups are ticked as at first: their share of the first ticks
 * spread over every topic, but no more than the plan's `room` (promptRoom)
 * leaves after the prompts ticked already, so none start out waiting for a
 * spot. With nothing on the step yet, withDefaultPicks(written,
 * defaultPickCount(room)).
 */
export function keepTopicPrompts(
  groups: TopicPromptPicks[],
  topics: string[],
  written: WrittenTopicPrompts[] = [],
  room: number | null = null,
): TopicPromptPicks[] {
  const toWrite = topicsWithoutPrompts(groups, topics);
  // Written under another name than asked: taken in turn, any left after the rest.
  const renamed = written.filter((g) => !toWrite.includes(g.topic));
  const slots: ({ kept: TopicPromptPicks } | { added: WrittenTopicPrompts })[] = topics.map(
    (topic) => {
      const kept = groups.find((g) => g.topic === topic && g.prompts.length > 0);
      if (kept) return { kept };
      const added = written.find((g) => g.topic === topic) ?? renamed.shift();
      return { added: added ?? { topic, prompts: [] } };
    },
  );
  slots.push(...renamed.map((added) => ({ added })));

  const kept = slots.flatMap((slot) => ('kept' in slot ? [slot.kept] : []));
  const added = slots.flatMap((slot) => ('added' in slot ? [slot.added] : []));
  const share = pickedCount(
    withDefaultPicks(
      slots.map((slot) =>
        'kept' in slot
          ? { topic: slot.kept.topic, prompts: slot.kept.prompts.map((p) => p.text) }
          : slot.added,
      ),
      defaultPickCount(room),
    ).filter((_, i) => 'added' in slots[i]),
  );
  const count = room === null ? share : Math.min(share, Math.max(0, room - pickedCount(kept)));
  const ticked = withDefaultPicks(added, count);
  let next = 0;
  return slots.map((slot) => ('kept' in slot ? slot.kept : ticked[next++]));
}

/**
 * Select all: every prompt ticked, or as many as `limit` (the plan's room,
 * promptRoom) allows. The ticked ones stay, and more are ticked a topic at a
 * time, each topic's next prompt in turn, like the first ticks; only the
 * topic at `topicIndex` when one is given. `limit` null: unknown or
 * unlimited, so every prompt.
 */
export function pickAll(
  groups: TopicPromptPicks[],
  limit: number | null,
  topicIndex?: number,
): TopicPromptPicks[] {
  let toTick = limit === null ? Infinity : limit - pickedCount(groups);
  const ticked = groups.map((group) => group.prompts.map((p) => p.picked));
  const longest = Math.max(0, ...groups.map((group) => group.prompts.length));
  for (let rank = 0; rank < longest && toTick > 0; rank++) {
    ticked.forEach((picks, i) => {
      if (topicIndex !== undefined && i !== topicIndex) return;
      if (toTick > 0 && rank < picks.length && !picks[rank]) {
        picks[rank] = true;
        toTick--;
      }
    });
  }
  return groups.map((group, i) => ({
    topic: group.topic,
    prompts: group.prompts.map((p, rank) => ({ ...p, picked: ticked[i][rank] })),
  }));
}

/** Clear: no prompt ticked, or none of the topic's at `topicIndex`. */
export function clearPicks(groups: TopicPromptPicks[], topicIndex?: number): TopicPromptPicks[] {
  return groups.map((group, i) =>
    topicIndex !== undefined && i !== topicIndex
      ? group
      : {
          topic: group.topic,
          prompts: group.prompts.map((p) => ({ ...p, picked: false })),
        },
  );
}

/**
 * Whether Select all would tick anything: a prompt not ticked yet (in the
 * topic at `topicIndex` when one is given), and room on the plan for it.
 */
export function canPickMore(
  groups: TopicPromptPicks[],
  limit: number | null,
  topicIndex?: number,
): boolean {
  if (limit !== null && pickedCount(groups) >= limit) return false;
  return groups.some(
    (group, i) =>
      (topicIndex === undefined || i === topicIndex) && group.prompts.some((p) => !p.picked),
  );
}

/**
 * The topic tips' values: the plan's prompt cap when it is known and has
 * one, so a 25-prompt trial isn't told about 50.
 */
export function tipLimit(capacity: { maxPrompts: number; used: number } | null | undefined): {
  limit: 'known' | 'none';
  prompts: number;
} {
  if (!capacity || capacity.maxPrompts === -1) return { limit: 'none', prompts: 0 };
  return { limit: 'known', prompts: capacity.maxPrompts };
}
