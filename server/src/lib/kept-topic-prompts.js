/**
 * The prompts By topic wrote that weren't ticked, kept as suggestions
 * (owner, 2026-12-14): Add selected adds the ticked ones, and the rest join
 * the Suggestions list instead of being lost, so they can still be added
 * later. Dismiss still drops them all.
 *
 * Written as the brand's own suggestions (source 'llm', each with the
 * funnel stage it was written for), under the topic it was written for when
 * that topic is the brand's. A prompt the brand tracks, or one suggested
 * already, is left out and counted.
 */

import { z } from 'zod';
import supabaseAdmin from '../config/supabase.js';
import { FUNNEL_STAGES } from './suggestion-funnel-stage.js';
import { promptRepeatKey, readTrackedPrompts } from './topic-prompts-scale.js';

/** Prompts one call keeps at most; the web sends more in parts. */
export const KEPT_PROMPTS_MAX = 200;

/** A prompt's longest text, as the web's PROMPT_TEXT_MAX. */
const PROMPT_TEXT_MAX = 500;

export const keepTopicPromptsBody = z.object({
  prompts: z
    .array(
      z.object({
        text: z.string().trim().min(1).max(PROMPT_TEXT_MAX),
        topicId: z.guid().optional(),
        topic: z.string().trim().min(1).max(200).optional(),
        stage: z.enum(FUNNEL_STAGES).nullish(),
      }),
    )
    .min(1)
    .max(KEPT_PROMPTS_MAX),
});

/**
 * Writes the rows as new suggestions. A text a refresh suggested meanwhile
 * (one undecided suggestion per text, idx_prompt_suggestions_brand_text_active)
 * is left out, so the rest still go in.
 */
export async function insertSuggestionRows(rows) {
  if (rows.length === 0) return [];
  const { data, error } = await supabaseAdmin.from('prompt_suggestions').insert(rows).select();
  if (!error) return data ?? [];
  if (error.code !== '23505') throw error;
  const inserted = [];
  for (const row of rows) {
    const one = await supabaseAdmin.from('prompt_suggestions').insert(row).select().maybeSingle();
    if (one.error && one.error.code !== '23505') throw one.error;
    if (one.data) inserted.push(one.data);
  }
  return inserted;
}

/**
 * The brand's topics among `ids`, by id: their names. The ids came with the
 * request, so the read is held to the brand and its organization: another's
 * topic reads as none.
 */
async function brandTopicNames(brandId, orgId, ids) {
  if (ids.length === 0) return new Map();
  const { data, error } = await supabaseAdmin
    .from('topics')
    .select('id, name, brands!inner(organization_id)')
    .eq('brand_id', brandId)
    .eq('brands.organization_id', orgId)
    .in('id', ids);
  if (error) throw error;
  return new Map((data ?? []).map((row) => [row.id, row.name]));
}

/** The texts of the brand's undecided suggestions, as their repeat keys. */
async function waitingSuggestionKeys(brandId) {
  const { data, error } = await supabaseAdmin
    .from('prompt_suggestions')
    .select('suggested_text')
    .eq('brand_id', brandId)
    .eq('status', 'new');
  if (error) throw error;
  return new Set((data ?? []).map((row) => promptRepeatKey(row.suggested_text)).filter(Boolean));
}

/**
 * Keeps the prompts as the brand's suggestions. The caller has checked the
 * person's access to the brand and their role.
 *
 * @param {string} brandId
 * @param {{ orgId: string, prompts: { text: string, topicId?: string, topic?: string, stage?: string | null }[] }} input
 * @returns {Promise<{ added: number, alreadyTracked: number, alreadySuggested: number, suggestions: object[] }>}
 */
export async function keepTopicPrompts(brandId, { orgId, prompts }) {
  const ids = [...new Set(prompts.map((p) => p.topicId).filter(Boolean))];
  const [topicNames, tracked, suggested] = await Promise.all([
    brandTopicNames(brandId, orgId, ids),
    readTrackedPrompts({ brandId, orgId, topics: [] }),
    waitingSuggestionKeys(brandId),
  ]);
  const trackedKeys = new Set(tracked.texts.map(promptRepeatKey).filter(Boolean));

  let alreadyTracked = 0;
  let alreadySuggested = 0;
  const rows = [];
  for (const prompt of prompts) {
    const key = promptRepeatKey(prompt.text);
    if (!key) continue;
    if (trackedKeys.has(key)) {
      alreadyTracked += 1;
      continue;
    }
    if (suggested.has(key)) {
      alreadySuggested += 1;
      continue;
    }
    suggested.add(key);
    const topicId = prompt.topicId && topicNames.has(prompt.topicId) ? prompt.topicId : null;
    rows.push({
      brand_id: brandId,
      suggested_text: prompt.text,
      topic_name: topicId ? topicNames.get(topicId) : (prompt.topic ?? null),
      topic_id: topicId,
      source: 'llm',
      status: 'new',
      ...(prompt.stage ? { funnel_stage: prompt.stage } : {}),
    });
  }

  const suggestions = await insertSuggestionRows(rows);
  return {
    added: suggestions.length,
    alreadyTracked,
    // Fewer written only when a refresh wrote one of the texts meanwhile.
    alreadySuggested: alreadySuggested + rows.length - suggestions.length,
    suggestions,
  };
}
