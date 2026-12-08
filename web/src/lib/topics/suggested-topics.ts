import type { createClient } from '@/lib/supabase/server';

/**
 * The topic a prompt suggestion names, made only when someone acts on it. A
 * list of suggestions names topics without making them (the API's refresh),
 * so suggestions dismissed or cleared leave no empty topic behind: the topic
 * is made when a prompt is added from one of its suggestions, or when its
 * Insights opportunity is sent to the Action Center. Kept apart from the
 * server actions that share it, whose files export server actions only.
 */

type ServerClient = Awaited<ReturnType<typeof createClient>>;

interface TopicRef {
  id: string;
  name: string;
}

/** The brand's active topics, by name (case and spacing aside) and by id. */
export interface BrandTopics {
  byName: Map<string, TopicRef>;
  byId: Map<string, TopicRef>;
}

/** What of a suggestion row says which topic it is under. */
export interface SuggestionTopicRow {
  topic_id?: unknown;
  topic_name: unknown;
}

const topicKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');

/** A topic made for a suggestion is named at most this long, as a refresh writes them. */
const SUGGESTED_TOPIC_CHARS = 60;

/** Suggestions read to put under a topic made for them: more than a brand has waiting. */
const SUGGESTIONS_READ = 1000;

const nameOf = (row: SuggestionTopicRow) =>
  typeof row.topic_name === 'string' ? row.topic_name.trim().slice(0, SUGGESTED_TOPIC_CHARS) : '';

function remember(topics: BrandTopics, topic: TopicRef) {
  topics.byId.set(topic.id, topic);
  const key = topicKey(topic.name);
  if (!topics.byName.has(key)) topics.byName.set(key, topic);
}

/** The brand's active topics; null when they can't be read. */
export async function readBrandTopics(
  supabase: ServerClient,
  brandId: string,
): Promise<BrandTopics | null> {
  const { data, error } = await supabase
    .from('topics')
    .select('id, name')
    .eq('brand_id', brandId)
    .eq('is_active', true);
  if (error) return null;
  const topics: BrandTopics = { byName: new Map(), byId: new Map() };
  for (const t of data ?? []) remember(topics, { id: t.id as string, name: t.name as string });
  return topics;
}

export interface SuggestionTopic {
  /** The topic's name, to save the prompt under (addPromptToSet finds topics by name). */
  category: string | undefined;
  /** The topic, found or made; null when the suggestion names none or none was made. */
  topicId: string | null;
  /** The topic made here, to take back when what it was made for fails. */
  madeTopicId: string | null;
}

/**
 * The topic a suggestion's prompt goes under: the one it is linked to, else
 * the brand's topic of its name, in the brand's spelling, else one made now.
 * A brand with no topic, or whose topics couldn't be read, gets none made:
 * addPromptToSet then refuses it with no_topics, or finds the topic itself.
 */
export async function topicForSuggestion(
  supabase: ServerClient,
  brandId: string,
  row: SuggestionTopicRow,
  topics: BrandTopics | null,
): Promise<SuggestionTopic> {
  const named = nameOf(row);
  const linked = typeof row.topic_id === 'string' ? topics?.byId.get(row.topic_id) : undefined;
  if (linked) return { category: linked.name, topicId: linked.id, madeTopicId: null };
  if (!named || !topics || topics.byId.size === 0) {
    return { category: named || undefined, topicId: null, madeTopicId: null };
  }
  const existing = topics.byName.get(topicKey(named));
  if (existing) return { category: existing.name, topicId: existing.id, madeTopicId: null };
  const { data: made } = await supabase
    .from('topics')
    .insert({ brand_id: brandId, name: named, is_active: true })
    .select('id, name')
    .single();
  if (!made) return { category: named, topicId: null, madeTopicId: null };
  const topic = { id: made.id as string, name: made.name as string };
  remember(topics, topic);
  return { category: topic.name, topicId: topic.id, madeTopicId: topic.id };
}

/**
 * Puts the brand's suggestions that name `topic` but aren't linked to it
 * under it, waiting ones and added ones: Insights groups them by their topic,
 * and its Send action counts those of the topic. A failure is logged only.
 */
export async function linkSuggestionsToTopic(
  supabase: ServerClient,
  brandId: string,
  topic: TopicRef,
): Promise<void> {
  const { data, error } = await supabase
    .from('prompt_suggestions')
    .select('id, topic_name')
    .eq('brand_id', brandId)
    .is('topic_id', null)
    .in('status', ['new', 'added'])
    .limit(SUGGESTIONS_READ);
  if (error) {
    console.error('[suggested-topics] suggestions not read:', error.message);
    return;
  }
  const key = topicKey(topic.name);
  const ids = (data ?? [])
    .filter((row) => {
      const named = nameOf(row);
      return named !== '' && topicKey(named) === key;
    })
    .map((row) => row.id as string);
  if (ids.length === 0) return;
  const { error: linkError } = await supabase
    .from('prompt_suggestions')
    .update({ topic_id: topic.id })
    .in('id', ids);
  if (linkError) console.error('[suggested-topics] suggestions not linked:', linkError.message);
}

/**
 * The topic of an Insights opportunity's suggestions, for its Send action:
 * the topic they are under, else the brand's of their name, else one made
 * now, as adding one of them would; they are put under it, since the Action
 * Center counts the topic's own. Null when none of them is still waiting or
 * added, or they name no topic.
 */
export async function topicOfSuggestions(
  supabase: ServerClient,
  brandId: string,
  suggestionIds: string[],
): Promise<{ topicId: string; madeTopicId: string | null } | null> {
  const { data: rows, error } = await supabase
    .from('prompt_suggestions')
    .select('topic_id, topic_name')
    .eq('brand_id', brandId)
    .in('id', suggestionIds)
    .in('status', ['new', 'added']);
  if (error || !rows?.length) return null;
  const row = rows.find((r) => typeof r.topic_id === 'string') ?? rows.find((r) => nameOf(r));
  if (!row) return null;
  const topics = await readBrandTopics(supabase, brandId);
  const { category, topicId, madeTopicId } = await topicForSuggestion(
    supabase,
    brandId,
    row,
    topics,
  );
  if (!topicId || !category) return null;
  if (rows.some((r) => r.topic_id !== topicId)) {
    await linkSuggestionsToTopic(supabase, brandId, { id: topicId, name: category });
  }
  return { topicId, madeTopicId };
}
