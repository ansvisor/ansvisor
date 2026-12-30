'use server';

import { dbClient } from '@/lib/supabase/scoped';
import { FIRST_PROMPTS, firstAnswersOf, type FirstAnswers } from '@/lib/onboarding/first-prompts';
import {
  FIRST_DAYS_MS,
  FIRST_RESULTS_MAX_ANSWERS,
  FIRST_RESULTS_PAGE,
  NOT_AN_ANSWER,
  firstAnswerOf,
  latestAnswers,
  summarizeFirstResults,
  type FirstAnswerRow,
  type FirstPrompt,
  type FirstResults,
} from '@/lib/first-results';

/**
 * A brand's first results for Tracked Prompts (summarizeFirstResults), from
 * its answers of the last FIRST_DAYS_MS. Read as the caller, under row-level
 * security: a brand they can't see has no answers. Only asked for while the
 * brand is in its first days. A brand that starts with over a thousand
 * prompts has thousands of answers by then: they are counted by the database
 * and read a page at a time, so the line never stops at the read's row cap.
 * Its active prompts are read too, for how many answers they are due.
 */
export async function getFirstResults(brandId: string): Promise<FirstResults> {
  const supabase = await dbClient();
  const since = new Date(Date.now() - FIRST_DAYS_MS).toISOString();
  // Answers that arrive meanwhile wait for the next read, so the pages don't shift.
  const until = new Date().toISOString();
  const promptPage = async (from: number, counted: boolean) => {
    const { data, error, count } = await supabase
      .from('prompts')
      .select(
        'id, platforms, regions, prompt_sets!inner(brand_id)',
        counted ? { count: 'exact' } : undefined,
      )
      .eq('prompt_sets.brand_id', brandId)
      .eq('is_active', true)
      .order('id')
      .range(from, from + FIRST_RESULTS_PAGE - 1);
    if (error) throw new Error(error.message);
    return { rows: (data ?? []) as FirstPrompt[], count: count ?? 0 };
  };
  const answerPage = async (from: number, counted: boolean) => {
    const { data, error, count } = await supabase
      .from('prompt_results')
      .select(
        'prompt_id, platform, region, mention_count, mention_position, competitor_mentions',
        counted ? { count: 'exact' } : undefined,
      )
      .eq('brand_id', brandId)
      .neq('platform', NOT_AN_ANSWER)
      .gte('created_at', since)
      .lte('created_at', until)
      .not('prompt_id', 'is', null)
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, from + FIRST_RESULTS_PAGE - 1);
    if (error) throw new Error(error.message);
    return { rows: (data ?? []) as Row[], count: count ?? 0 };
  };
  const [prompts, answers] = await Promise.all([readPages(promptPage), readPages(answerPage)]);
  return summarizeFirstResults(latestAnswers(answers, prompts).map(firstAnswerOf), prompts);
}

type Row = FirstAnswerRow & { platform: string; region: string | null };

/** Every page of a read: the first with the count, then the rest together. */
async function readPages<R>(
  page: (from: number, counted: boolean) => Promise<{ rows: R[]; count: number }>,
): Promise<R[]> {
  const first = await page(0, true);
  const total = Math.min(first.count, FIRST_RESULTS_MAX_ANSWERS);
  const starts: number[] = [];
  for (let from = FIRST_RESULTS_PAGE; from < total; from += FIRST_RESULTS_PAGE) starts.push(from);
  const rest = await Promise.all(starts.map((from) => page(from, false)));
  return [first, ...rest].flatMap((read) => read.rows);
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
    .limit(FIRST_RESULTS_PAGE);
  if (answers.error) throw new Error(answers.error.message);
  return firstAnswersOf(ids, answers.data ?? [], Date.now());
}
