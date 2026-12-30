'use server';

import { revalidatePath } from 'next/cache';
import { noteSuggestions } from '@/lib/activity-log/suggestions';
import { createClient } from '@/lib/supabase/server';
import { API_BASE_URL } from '@/config/api';
import { assertWritable } from '@/lib/subscription-guard';
import { isManager } from '@/lib/session-role';
import { TOPIC_NAME_CHARS } from '@/lib/topic-names';
import { TOPIC_PROMPTS, nameKey } from '@/lib/action-center/topic-card';
import type { TopicPromptCount } from '@/lib/ai-brand-setup';
import { createTopic } from '@/lib/actions/topic';
import type { PickedPromptEngines } from '@/lib/prompt-engines';
import { addTopicPrompts } from '@/lib/actions/prompt';

/**
 * "Discover new areas" on Prompts › Suggestions (topic suggestions mockup,
 * 2026-12-11), as the signed-in person (RLS). "Get prompt ideas" writes a
 * topic idea's five prompts and saves nothing; "Add topic and N prompts"
 * then adds the topic and the prompts ticked together, or neither: a topic
 * whose prompts couldn't be added is taken back, so no empty topic is left.
 * Admins and managers; errors come back as values.
 */

type Client = Awaited<ReturnType<typeof createClient>>;

/** A prompt's text as two are compared: case and spacing aside. */
const textKey = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();

/** The idea, open and of this brand; null when it was added, dismissed or isn't the brand's. */
async function openIdea(
  supabase: Client,
  brandId: string,
  suggestionId: string,
): Promise<{ id: string; name: string } | null> {
  const { data, error } = await supabase
    .from('topic_suggestions')
    .select('id, name')
    .eq('id', suggestionId)
    .eq('brand_id', brandId)
    .eq('status', 'new')
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const name = String(data.name ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, TOPIC_NAME_CHARS)
    .trim();
  return name ? { id: data.id as string, name } : null;
}

/** A prompt the card offers: its text, and whether it's a buying question (a store's). */
export interface IdeaPrompt {
  text: string;
  buying: boolean;
}

export type IdeaPromptsResult =
  | { ok: true; prompts: IdeaPrompt[] }
  | { ok: false; error: 'forbidden' | 'gone' | 'failed' };

/**
 * "Get prompt ideas": the per-topic generator (POST /api/prompts/from-topics,
 * setup's and "By topic"'s) writes five for the idea's name, on the
 * person's click, or the 10 or 25 they pick then (owner, 2026-12-22); an online store's buying questions are marked. Prompts
 * the brand tracks already are left out. Nothing is saved.
 */
export async function writeIdeaPrompts(
  brandId: string,
  suggestionId: string,
  count: TopicPromptCount = TOPIC_PROMPTS,
): Promise<IdeaPromptsResult> {
  try {
    await assertWritable({ brandId });
    const supabase = await createClient();
    if (!(await isManager(supabase))) return { ok: false, error: 'forbidden' };
    const idea = await openIdea(supabase, brandId, suggestionId);
    if (!idea) return { ok: false, error: 'gone' };
    const [brand, tracked, session] = await Promise.all([
      supabase
        .from('brands')
        .select('name, industry, description, language, site_type')
        .eq('id', brandId)
        .maybeSingle(),
      supabase
        .from('prompts')
        .select('text, prompt_sets!inner(brand_id)')
        .eq('prompt_sets.brand_id', brandId)
        .limit(1000),
      supabase.auth.getSession(),
    ]);
    const token = session.data.session?.access_token;
    if (!brand.data || !token) return { ok: false, error: 'failed' };
    const res = await fetch(`${API_BASE_URL}/api/prompts/from-topics`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        brandName: String(brand.data.name).slice(0, 200),
        industry: ((brand.data.industry as string | null) ?? '').slice(0, 200),
        description: ((brand.data.description as string | null) ?? '').slice(0, 2000),
        topics: [idea.name],
        count,
        language: (brand.data.language as string | null) ?? 'en',
        ...(brand.data.site_type === 'ecommerce' && { siteType: 'ecommerce' }),
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) return { ok: false, error: res.status === 403 ? 'forbidden' : 'failed' };
    const body = (await res.json()) as {
      topicPrompts?: { prompts?: unknown[]; buying?: unknown[] }[];
    };
    const written = body.topicPrompts?.[0];
    const buying = new Set(Array.isArray(written?.buying) ? written.buying : []);
    const have = new Set((tracked.data ?? []).map((row) => textKey(row.text as string)));
    const seen = new Set<string>();
    const prompts = (written?.prompts ?? []).flatMap((text, i): IdeaPrompt[] => {
      if (typeof text !== 'string') return [];
      const clean = text.replace(/\s+/g, ' ').trim();
      const key = textKey(clean);
      if (!clean || have.has(key) || seen.has(key)) return [];
      seen.add(key);
      return [{ text: clean, buying: buying.has(i) }];
    });
    return { ok: true, prompts: prompts.slice(0, count) };
  } catch (err) {
    console.error('[discover] could not write prompts for the topic idea:', err);
    return { ok: false, error: 'failed' };
  }
}

export type AddIdeaResult =
  | { ok: true; topic: { id: string; name: string }; added: number; waiting: number }
  | { ok: false; error: 'forbidden' | 'gone' | 'none' | 'failed'; message?: string };

/**
 * "Add topic and N prompts": the idea's topic, unless the brand has an
 * active one by that name, then the prompts ticked under it (Chat's
 * add_prompts path: tracked while the plan has spots, waiting past them).
 * When none of them is saved, a topic made here is taken back. The idea is
 * then marked added with its topic.
 */
export async function addIdeaWithPrompts(
  brandId: string,
  suggestionId: string,
  texts: string[],
  engines?: PickedPromptEngines,
): Promise<AddIdeaResult> {
  try {
    await assertWritable({ brandId });
    const seen = new Set<string>();
    const list = (Array.isArray(texts) ? texts : [])
      .filter((text): text is string => typeof text === 'string')
      .map((text) => text.replace(/\s+/g, ' ').trim())
      .filter((text) => {
        const key = textKey(text);
        if (!text || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, TOPIC_PROMPTS * 2);
    if (list.length === 0) return { ok: false, error: 'none' };
    const supabase = await createClient();
    if (!(await isManager(supabase))) return { ok: false, error: 'forbidden' };
    const idea = await openIdea(supabase, brandId, suggestionId);
    if (!idea) return { ok: false, error: 'gone' };

    const { data: topics, error } = await supabase
      .from('topics')
      .select('id, name')
      .eq('brand_id', brandId)
      .eq('is_active', true);
    if (error) throw new Error(error.message);
    const existing = (topics ?? []).find((t) => nameKey(t.name as string) === nameKey(idea.name));
    const topic = existing
      ? { id: existing.id as string, name: existing.name as string }
      : await createTopic(brandId, idea.name);
    const madeHere = !existing;

    const result = await addTopicPrompts(brandId, topic.id, list, engines, {
      source: 'topic',
    });
    const saved = result.ok ? result.added.length + (result.waiting?.length ?? 0) : 0;
    if (!result.ok || saved === 0) {
      // Both or neither: no empty topic is left behind.
      if (madeHere) {
        const { error: undoError } = await supabase
          .from('topics')
          .delete()
          .eq('id', topic.id)
          .eq('brand_id', brandId);
        if (undoError) console.error('[discover] an empty topic was not taken back:', undoError);
      }
      if (!result.ok) {
        return {
          ok: false,
          error: result.reason === 'forbidden_role' ? 'forbidden' : 'failed',
          message: result.message,
        };
      }
      return { ok: false, error: 'none' };
    }

    await markIdeaAdded(supabase, idea.id, topic.id);
    noteSuggestions(supabase, { kind: 'topic', decision: 'accepted', brandId, count: 1 });
    revalidatePath('/dashboard/prompts');
    revalidatePath('/dashboard/prompts/topics');
    return {
      ok: true,
      topic: { id: topic.id, name: topic.name },
      added: result.added.length,
      waiting: result.waiting?.length ?? 0,
    };
  } catch (err) {
    console.error('[discover] could not add the topic idea with its prompts:', err);
    return { ok: false, error: 'failed' };
  }
}

/** Marks the idea added with its topic, on the API; a failure is logged, not returned. */
async function markIdeaAdded(supabase: Client, ideaId: string, topicId: string): Promise<void> {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) return;
    const res = await fetch(
      `${API_BASE_URL}/api/topics/suggestions/${encodeURIComponent(ideaId)}/accept`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ topicId }),
      },
    );
    if (!res.ok) console.error('[discover] the topic idea was not marked added:', res.status);
  } catch (err) {
    console.error('[discover] the topic idea was not marked added:', err);
  }
}
