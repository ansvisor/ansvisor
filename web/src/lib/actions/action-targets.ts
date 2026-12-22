'use server';

import { createClient } from '@/lib/supabase/server';
import {
  MAX_TARGET_PROMPTS,
  buildActionTargets,
  isTopicTargetPayload,
  keptPromptIds,
  targetTopics,
  targetWindow,
  type ActionTargets,
  type TargetAnswerRow,
  type TargetPrompt,
} from '@/lib/action-center/topic-targets';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Answers read per request, and in all: 50 prompts × 7 days × a few platforms fit. */
const ANSWER_PAGE = 1000;
const MAX_ANSWERS = 6000;

/**
 * A topic action's targets for its drawer (AC maturity plan, PR 1): its
 * topics' prompts, what their answers over the last 7 days say per platform,
 * the sites cited in the brand's place and the pages linked to them; see
 * topic-targets.ts. Null for an action that isn't about topics, or none of
 * the brand's.
 *
 * Reads only, as the signed-in person (row-level security). The action is
 * read by its id within the brand, and its prompts are read back as the
 * brand's own, so ids from its payload never reach another brand's rows.
 */
export async function getActionTargets(
  brandId: string,
  actionId: string,
): Promise<ActionTargets | null> {
  if (!UUID.test(brandId) || !UUID.test(actionId)) return null;
  const supabase = await createClient();
  const { data: action, error: actionError } = await supabase
    .from('actions')
    .select('payload')
    .eq('brand_id', brandId)
    .eq('id', actionId)
    .maybeSingle();
  if (actionError) throw new Error(actionError.message);
  const payload = ((action as { payload?: Record<string, unknown> } | null)?.payload ??
    null) as Record<string, unknown> | null;
  if (!payload || !isTopicTargetPayload(payload)) return null;

  // The prompts it kept as it opened, else its topics' prompts now (an action
  // opened before it kept them), the brand's own only.
  const kept = keptPromptIds(payload);
  const topics = targetTopics(payload);
  if (kept.length === 0 && topics.length === 0) return null;
  let promptQuery = supabase
    .from('prompts')
    .select('id, text, topic_id, prompt_sets!inner(brand_id)')
    .eq('prompt_sets.brand_id', brandId);
  promptQuery = kept.length
    ? promptQuery.in('id', kept)
    : promptQuery
        .in(
          'topic_id',
          topics.map((topic) => topic.id),
        )
        .order('is_active', { ascending: false })
        .order('created_at', { ascending: true })
        .limit(MAX_TARGET_PROMPTS);
  const { data: promptRows, error: promptError } = await promptQuery;
  if (promptError) throw new Error(promptError.message);
  const prompts: TargetPrompt[] = (
    (promptRows ?? []) as { id: string; text: string | null; topic_id: string | null }[]
  ).map((row) => ({ id: row.id, text: row.text ?? '', topicId: row.topic_id }));
  if (prompts.length === 0) return null;
  // As it kept them; a topic's prompts in the order read.
  if (kept.length) {
    const rank = new Map(kept.map((id, i) => [id, i]));
    prompts.sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
  }
  const promptIds = prompts.map((prompt) => prompt.id);
  const topicIds = [
    ...new Set(prompts.flatMap((prompt) => (prompt.topicId ? [prompt.topicId] : []))),
  ];

  const window = targetWindow(new Date());
  const readAnswers = async (): Promise<TargetAnswerRow[]> => {
    const rows: TargetAnswerRow[] = [];
    for (let from = 0; from < MAX_ANSWERS; from += ANSWER_PAGE) {
      const { data, error } = await supabase
        .from('prompt_results')
        .select('prompt_id, platform, created_at, mention_count, citation_count, citations')
        .eq('brand_id', brandId)
        .in('prompt_id', promptIds)
        .gte('created_at', window.since)
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, from + ANSWER_PAGE - 1);
      if (error) throw new Error(error.message);
      const page = (data ?? []) as TargetAnswerRow[];
      rows.push(...page);
      if (page.length < ANSWER_PAGE) break;
    }
    return rows;
  };

  const [rows, linksRes, topicsRes] = await Promise.all([
    readAnswers(),
    supabase.from('prompt_target_urls').select('prompt_id, url').in('prompt_id', promptIds),
    topicIds.length
      ? supabase.from('topics').select('id, name').eq('brand_id', brandId).in('id', topicIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (linksRes.error) throw new Error(linksRes.error.message);
  if (topicsRes.error) throw new Error(topicsRes.error.message);

  return buildActionTargets({
    window,
    prompts,
    topicNames: new Map(
      ((topicsRes.data ?? []) as { id: string; name: string | null }[]).flatMap((row) =>
        row.name ? [[row.id, row.name] as const] : [],
      ),
    ),
    topics,
    rows,
    links: (linksRes.data ?? []) as { prompt_id: string; url: string }[],
    pages: Array.isArray(payload.pages)
      ? payload.pages.filter((url): url is string => typeof url === 'string')
      : [],
  });
}
