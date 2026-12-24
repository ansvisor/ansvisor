'use server';

import { dbClient } from '@/lib/supabase/scoped';
import {
  FIRST_DAYS_MS,
  FIRST_RESULTS_MAX_ANSWERS,
  summarizeFirstResults,
  type FirstAnswer,
  type FirstResults,
} from '@/lib/first-results';

type AnswerRow = {
  prompt_id: string | null;
  mention_count: number | null;
  mention_position: number | null;
  competitor_mentions: unknown;
};

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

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
  const answers: FirstAnswer[] = ((data ?? []) as AnswerRow[]).map((row) => ({
    promptId: row.prompt_id as string,
    brandPosition: num(row.mention_position),
    brandMentioned: (row.mention_count ?? 0) > 0,
    rivals: (Array.isArray(row.competitor_mentions) ? row.competitor_mentions : [])
      .filter((m): m is Record<string, unknown> => Boolean(m) && typeof m === 'object')
      .filter((m) => typeof m.competitor_id === 'string' && typeof m.name === 'string')
      .map((m) => ({
        id: m.competitor_id as string,
        name: m.name as string,
        position: num(m.mention_position),
        mentioned: (num(m.mention_count) ?? 0) > 0,
      })),
  }));
  return summarizeFirstResults(answers);
}
