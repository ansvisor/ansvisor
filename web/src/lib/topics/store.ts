import type { dbClient } from '@/lib/supabase/scoped';
import type { Topic } from '@/types';
import { TOPIC_NAME_CHARS, topicNameFits } from '@/lib/topic-names';

/**
 * Adding and renaming one of a brand's topics, as Chat's add_topic and
 * rename_topic (CHAT-20 §9 row 25) and the MCP tools of the same names do
 * them. Written with the client it is given: the person's own (row-level
 * security decides, lib/actions/topic) or the service role once the caller's
 * role and brand are checked (lib/mcp/tracking-writes). Plain server module,
 * so nothing here is a Server Action of its own.
 */

export type Client = Awaited<ReturnType<typeof dbClient>>;

export type BrandTopicResult =
  | { ok: true; topic: Topic }
  | {
      ok: false;
      reason: 'forbidden_role' | 'not_found' | 'duplicate' | 'invalid' | 'failed';
      message: string;
    };

export function mapTopicRow(row: Record<string, unknown>): Topic {
  return {
    id: row.id as string,
    brandId: row.brand_id as string,
    name: row.name as string,
    isActive: row.is_active as boolean,
    createdAt: row.created_at as string,
  };
}

/** A topic name as two are compared: case and spacing aside (the natural key, CHAT-20 §11c). */
const topicKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** A name a topic may take: 1 to TOPIC_NAME_CHARS characters, trimmed; else the refusal. */
function topicNameOf(name: string): { name: string } | BrandTopicResult {
  const trimmed = name.trim().replace(/\s+/g, ' ');
  return trimmed && topicNameFits(trimmed)
    ? { name: trimmed }
    : {
        ok: false,
        reason: 'invalid',
        message: `Topic names are 1 to ${TOPIC_NAME_CHARS} characters.`,
      };
}

/** The brand's active topic by that name, but `except`; null when it has none. */
export async function sameNamedTopic(
  supabase: Client,
  brandId: string,
  name: string,
  except?: string,
): Promise<{ id: string; name: string } | null> {
  const { data, error } = await supabase
    .from('topics')
    .select('id, name')
    .eq('brand_id', brandId)
    .eq('is_active', true);
  if (error) throw new Error(error.message);
  const same = (data ?? []).find(
    (row) => row.id !== except && topicKey(row.name as string) === topicKey(name),
  );
  return same ? { id: same.id as string, name: same.name as string } : null;
}

const failed = (err: unknown): BrandTopicResult => ({
  ok: false,
  reason: 'failed',
  message: err instanceof Error ? err.message : String(err),
});

/** One of the brand's active topics by its id, with its brand; null for any other. */
export async function readActiveTopic(
  supabase: Client,
  topicId: string,
): Promise<{ id: string; brand_id: string; name: string } | null> {
  const { data, error } = await supabase
    .from('topics')
    .select('id, brand_id, name')
    .eq('id', topicId)
    .eq('is_active', true)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? { id: data.id, brand_id: data.brand_id, name: data.name } : null;
}

/** Add a topic to a brand unless it has an active one by that name, case and spacing aside. */
export async function addTopicWith(
  supabase: Client,
  brandId: string,
  name: string,
): Promise<BrandTopicResult> {
  const named = topicNameOf(name);
  if (!('name' in named)) return named;
  try {
    const same = await sameNamedTopic(supabase, brandId, named.name);
    if (same) {
      return {
        ok: false,
        reason: 'duplicate',
        message: `The brand already has the topic “${same.name}”.`,
      };
    }
    const { data, error } = await supabase
      .from('topics')
      .insert({ brand_id: brandId, name: named.name })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { ok: true, topic: mapTopicRow(data as Record<string, unknown>) };
  } catch (err) {
    return failed(err);
  }
}

/**
 * Rename one of a brand's active topics (`topicId`); a name another of the
 * brand's active topics has is refused, as is its own name.
 */
export async function renameTopicWith(
  supabase: Client,
  topicId: string,
  name: string,
): Promise<BrandTopicResult> {
  const named = topicNameOf(name);
  if (!('name' in named)) return named;
  try {
    const topic = await readActiveTopic(supabase, topicId);
    if (!topic) {
      return { ok: false, reason: 'not_found', message: "That topic isn't one of this brand's." };
    }
    if (topic.name === named.name) {
      return {
        ok: false,
        reason: 'invalid',
        message: `The topic is already called “${named.name}”.`,
      };
    }
    const same = await sameNamedTopic(supabase, topic.brand_id, named.name, topicId);
    if (same) {
      return {
        ok: false,
        reason: 'duplicate',
        message: `The brand already has the topic “${same.name}”.`,
      };
    }
    const { data, error } = await supabase
      .from('topics')
      .update({ name: named.name })
      .eq('id', topicId)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { ok: true, topic: mapTopicRow(data as Record<string, unknown>) };
  } catch (err) {
    return failed(err);
  }
}
