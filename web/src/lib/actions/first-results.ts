'use server';

import { dbClient } from '@/lib/supabase/scoped';
import { FIRST_PROMPTS, firstAnswersOf, type FirstAnswers } from '@/lib/onboarding/first-prompts';
import {
  FIRST_DAYS_MS,
  FIRST_RESULTS_MAX_ANSWERS,
  firstAnswerOf,
  summarizeFirstResults,
  type FirstAnswer,
  type FirstAnswerRow,
  type FirstResults,
} from '@/lib/first-results';

/**
 * A brand's first results for Tracked Prompts (summarizeFirstResults), from
 * its answers of the last FIRST_DAYS_MS. Read as the caller, under row-level
 * security: a brand they can't see has no answers. Only asked for while the
 * brand is in its first days, when its answers are few; at most
 * FIRST_RESULTS_MAX_ANSWERS of them.
 */
export async function getFirstResults(brandId: string): Promise<FirstResults> {
  const supabase = await dbClient();
  const since = new Date(Date.now() - FIRST_DAYS_MS).toISOString();
  const { data, error } = await supabase
    .from('prompt_results')
    .select('prompt_id, mention_count, mention_position, competitor_mentions')
    .eq('brand_id', brandId)
    .neq('platform', 'chatgpt-shopping')
    .gte('created_at', since)
    .not('prompt_id', 'is', null)
    .order('created_at', { ascending: false })
    .limit(FIRST_RESULTS_MAX_ANSWERS);
  if (error) throw new Error(error.message);
  const answers: FirstAnswer[] = ((data ?? []) as FirstAnswerRow[]).map(firstAnswerOf);
  return summarizeFirstResults(answers);
}

/**
 * How far AI is with the brand's first prompts (its FIRST_PROMPTS oldest
 * active ones), for the count on Prompt Suggestions and the guide: Tracked
 * is offered once their results are in. Read as the caller, under
 * row-level security.
 */
export async function getFirstAnswers(brandId: string): Promise<FirstAnswers> {
  const supabase = await dbClient();
  const prompts = await supabase
    .from('prompts')
    .select('id, prompt_sets!inner(brand_id)')
    .eq('prompt_sets.brand_id', brandId)
    .eq('is_active', true)
    .order('created_at', { ascending: true })
    .limit(FIRST_PROMPTS);
  if (prompts.error) throw new Error(prompts.error.message);
  const ids = (prompts.data ?? []).map((row) => row.id as string);
  if (ids.length === 0) return firstAnswersOf([], [], Date.now());
  const answers = await supabase
    .from('prompt_results')
    .select('prompt_id, created_at')
    .eq('brand_id', brandId)
    .in('prompt_id', ids)
    .order('created_at', { ascending: false })
    .limit(FIRST_RESULTS_MAX_ANSWERS);
  if (answers.error) throw new Error(answers.error.message);
  return firstAnswersOf(ids, answers.data ?? [], Date.now());
}
