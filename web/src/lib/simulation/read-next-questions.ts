import type { SupabaseClient } from '@supabase/supabase-js';
import {
  googleQuestions,
  nextQuestions,
  trackedAs,
  trackedSpellings,
  type NextQuestion,
  type StoredAnswer,
} from './next-questions';

/** Days a tracked question's answers are counted over. */
export const STANDING_DAYS = 7;
/** Answers read at once. */
const ANSWERS = 1000;

export const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

export const must = <T>({ data, error }: { data: T; error: { message: string } | null }) => {
  if (error) throw new Error(`next questions: ${error.message}`);
  return data;
};

export interface TrackedQuestion {
  id: string;
  text: string;
  is_active: boolean;
  funnel_stage: string | null;
}

/**
 * A prompt's next questions with the tracked prompts that ask them, for the
 * screens that show them. `client` is the person's, or one whose caller
 * checked the brand: every read here is limited to it as well.
 */
export async function readNextQuestions(
  client: SupabaseClient,
  brandId: string,
  prompt: { id: string; text: string },
  answers: StoredAnswer[],
  limit: number,
): Promise<{ questions: NextQuestion[]; tracked: Map<NextQuestion, TrackedQuestion> }> {
  const demand = await client
    .from('prompt_demand')
    .select('paa')
    .eq('brand_id', brandId)
    .eq('prompt_id', prompt.id)
    .maybeSingle();
  // Google's are an addition: without them ChatGPT's still show.
  if (demand.error) console.error('People also ask not read:', demand.error.message);
  const questions = nextQuestions(
    { answers, google: googleQuestions(demand.data?.paa) },
    prompt.text,
    limit,
  );
  const tracked = new Map<NextQuestion, TrackedQuestion>();
  if (questions.length) {
    const prompts = (must(
      await client
        .from('prompts')
        .select('id, text, is_active, funnel_stage, prompt_sets!inner(brand_id)')
        .eq('prompt_sets.brand_id', brandId)
        .in('text', trackedSpellings(questions)),
    ) ?? []) as unknown as TrackedQuestion[];
    // One that runs before one that is paused.
    prompts.sort((a, b) => Number(b.is_active) - Number(a.is_active));
    for (const question of questions) {
      const prompt = trackedAs(question, prompts);
      if (prompt) tracked.set(question, prompt);
    }
  }
  return { questions, tracked };
}

/** One country's answers, for `.or()`; '' for those of a prompt tracked in none. */
export const ofRegion = (region: string) =>
  region ? `region.eq."${region.replace(/["\\]/g, '')}"` : 'region.is.null,region.eq.';

/** These prompts' answers of the last days in one country, without shopping cards. */
export async function readStandings(
  client: SupabaseClient,
  brandId: string,
  promptIds: string[],
  region: string,
  columns = '',
): Promise<StoredAnswer[]> {
  if (!promptIds.length) return [];
  const all: StoredAnswer[] = [];
  for (let from = 0; ; from += ANSWERS) {
    const rows = (must(
      await client
        .from('prompt_results')
        .select(`prompt_id, platform, mention_count, citation_count, competitor_mentions${columns}`)
        .eq('brand_id', brandId)
        .in('prompt_id', promptIds)
        .neq('platform', 'chatgpt-shopping')
        .or(ofRegion(region))
        .gte('created_at', daysAgo(STANDING_DAYS))
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, from + ANSWERS - 1),
    ) ?? []) as unknown as StoredAnswer[];
    all.push(...rows);
    if (rows.length < ANSWERS) return all;
  }
}
