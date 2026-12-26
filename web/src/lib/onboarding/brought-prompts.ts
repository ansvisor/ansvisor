import { promptKey } from '@/lib/prompt-import';
import type { PromptPick, TopicPromptPicks } from '@/lib/onboarding-prompt-picks';

/** A prompt from another tool's file, as Bulk import hands it to setup (#3841). */
export interface BroughtPrompt {
  text: string;
  topic: string | null;
  tags: string[];
  regions: string[];
}

const nameKey = (name: string) => name.trim().toLowerCase();

/**
 * Prompts from another tool's file on setup's Prompts step: ticked, under the
 * file's topics (one the step has already, whatever its case, takes them),
 * those with none under `fallbackTopic`. What the step had stays. `topics`:
 * the file's, in its order, to tick on the Topics step.
 */
export function bringPrompts(
  groups: TopicPromptPicks[],
  brought: readonly BroughtPrompt[],
  knownTopics: readonly string[],
  fallbackTopic: string,
): { groups: TopicPromptPicks[]; topics: string[] } {
  const names = new Map(
    [...knownTopics, ...groups.map((g) => g.topic)].map((n) => [nameKey(n), n]),
  );
  const next = groups.map((g) => ({ ...g, prompts: [...g.prompts] }));
  const listed = new Set(groups.flatMap((g) => g.prompts.map((p) => promptKey(p.text))));
  const topics: string[] = [];
  for (const prompt of brought) {
    if (listed.has(promptKey(prompt.text))) continue;
    listed.add(promptKey(prompt.text));
    const asked = prompt.topic?.trim() || fallbackTopic;
    const topic = names.get(nameKey(asked)) ?? asked;
    names.set(nameKey(topic), topic);
    if (!topics.includes(topic)) topics.push(topic);
    let group = next.find((g) => g.topic === topic);
    if (!group) next.push((group = { topic, prompts: [] }));
    group.prompts.push({
      text: prompt.text,
      picked: true,
      fromFile: true,
      ...(prompt.tags.length > 0 ? { tags: prompt.tags } : {}),
      ...(prompt.regions.length > 0 ? { regions: prompt.regions } : {}),
    });
  }
  return { groups: next, topics };
}

/** Prompts that will wait for a spot: each takes one location per country, in the order saved. */
export function waitingPicks(groups: readonly TopicPromptPicks[], room: number | null): number {
  if (room === null) return 0;
  const picked: PromptPick[] = groups.flatMap((g) => g.prompts.filter((p) => p.picked));
  let used = 0;
  const first = picked.findIndex((p) => (used += Math.max(1, p.regions?.length ?? 0)) > room);
  return first === -1 ? 0 : picked.length - first;
}
