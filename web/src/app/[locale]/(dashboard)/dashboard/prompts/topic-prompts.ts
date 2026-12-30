import type { TopicPromptCount, TopicTotalGroup } from '@/lib/ai-brand-setup';
import type { FunnelStage } from '@/lib/funnel-stages';
import { cleanPromptText } from '@/lib/prompt-text';

/** The prompts a new topic may come with (Discover New Areas), as the API takes them. */
export const TOPIC_PROMPT_COUNTS: readonly TopicPromptCount[] = [5, 10, 25];

/** One prompt written for a topic, as Generate by topic lists it for review. */
export interface TopicPromptItem {
  /** Unique within a round of generation, so a new round starts every row afresh. */
  key: string;
  topicId: string;
  /** The topic's name, as the brand keeps it: the prompt is saved under it. */
  topic: string;
  /** The text to save: as written, or as edited. */
  text: string;
  /** The text as written, to tell an edited one. */
  original: string;
  /** Ticked: Add selected saves it. Every row starts ticked. */
  on: boolean;
  /** The funnel stage it was written for, when one was asked; else null. */
  stage: FunnelStage | null;
}

/**
 * The API's groups as rows to review, under the topics they were asked for:
 * a group of another topic and an unusable text are left out.
 */
export function topicPromptItems(
  topics: readonly { id: string; name: string }[],
  groups: readonly TopicTotalGroup[],
  round = Date.now(),
): TopicPromptItem[] {
  const names = new Map(topics.map((topic) => [topic.id, topic.name]));
  return groups.flatMap((group) => {
    const topic = names.get(group.topicId);
    if (topic === undefined) return [];
    return group.prompts.flatMap((raw, i) => {
      const text = cleanPromptText(raw);
      if (text === null) return [];
      return [
        {
          key: `${round}:${group.topicId}:${i}`,
          topicId: group.topicId,
          topic,
          text,
          original: text,
          on: true,
          stage: group.stages[i] ?? null,
        },
      ];
    });
  });
}

/**
 * How a total falls over the topics picked, as the API shares it out
 * (shareTotal): the fewest and the most a topic gets; `min` 0 when there
 * are more topics than prompts.
 */
export function perTopicRange(total: number, topics: number): { min: number; max: number } {
  if (topics <= 0) return { min: 0, max: 0 };
  return { min: Math.floor(total / topics), max: Math.ceil(total / topics) };
}
