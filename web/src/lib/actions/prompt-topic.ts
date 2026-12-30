'use server';

import { revalidatePath } from 'next/cache';
import { isManager } from '@/lib/session-role';
import { assertWritable } from '@/lib/subscription-guard';
import { createClient } from '@/lib/supabase/server';
import { addTopicWith, readActiveTopic, sameNamedTopic } from '@/lib/topics/store';

/** Where the prompts go: one of the brand's topics, or a new one by its name. */
export type TopicTarget = { topicId: string } | { name: string };

export type MovePromptsResult =
  | {
      /** Prompts whose topic changed. */
      updated: number;
      /** Prompts already in the topic. */
      unchanged: number;
      topic: { id: string; name: string };
    }
  | { error: string; code?: 'forbidden_role' | 'no_prompt' | 'not_found' | 'prompts_unavailable' };

/** Prompt ids a request names at once. */
const CHUNK = 100;

/**
 * Puts tracked prompts under another of the brand's topics, or a new one: the
 * bulk bar's Topic and a row's Change topic. Admins and Managers. Only the
 * brand's own prompts and active topics count, whatever ids are sent. A new
 * name the brand has already (case and spacing aside) is that topic. Their
 * tracking and results stay as they are. A refusal comes back as a value (#427).
 */
export async function movePromptsToTopic(
  brandId: string,
  promptIds: string[],
  target: TopicTarget,
): Promise<MovePromptsResult> {
  await assertWritable({ brandId });
  const supabase = await createClient();
  if (!(await isManager(supabase))) {
    return {
      error: "Only an admin or a manager can change a prompt's topic.",
      code: 'forbidden_role',
    };
  }

  const ids = [...new Set(promptIds)].filter(Boolean);
  if (ids.length === 0) return { error: 'Select at least one prompt.', code: 'no_prompt' };

  // The prompts first: none left means no new topic is made for nothing.
  const own: { id: string; topicId: string | null }[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const { data, error } = await supabase
      .from('prompts')
      .select('id, topic_id, prompt_sets!inner(brand_id)')
      .eq('prompt_sets.brand_id', brandId)
      .in('id', ids.slice(i, i + CHUNK));
    if (error) return { error: error.message };
    for (const row of data ?? []) own.push({ id: row.id, topicId: row.topic_id });
  }
  if (own.length === 0) {
    return { error: 'None of the selected prompts are available.', code: 'prompts_unavailable' };
  }

  let topic: { id: string; name: string };
  if ('topicId' in target) {
    const found = await readActiveTopic(supabase, target.topicId);
    if (!found || found.brand_id !== brandId) {
      return { error: "That topic isn't one of this brand's.", code: 'not_found' };
    }
    topic = { id: found.id, name: found.name };
  } else {
    const same = await sameNamedTopic(supabase, brandId, target.name);
    if (same) topic = same;
    else {
      const added = await addTopicWith(supabase, brandId, target.name);
      if (!added.ok) return { error: added.message };
      topic = { id: added.topic.id, name: added.topic.name };
    }
  }

  const moving = own.filter((p) => p.topicId !== topic.id).map((p) => p.id);
  let updated = 0;
  for (let i = 0; i < moving.length; i += CHUNK) {
    // The topic's name is kept on the prompt too, as an edit keeps it.
    const { data, error } = await supabase
      .from('prompts')
      .update({ topic_id: topic.id, category: topic.name })
      .in('id', moving.slice(i, i + CHUNK))
      .select('id');
    if (error) return { error: error.message };
    updated += data?.length ?? 0;
  }

  if (updated > 0) revalidatePath('/dashboard/brands');
  return { updated, unchanged: own.length - moving.length, topic };
}
