import {
  chosenFirstCount,
  chosenFirstRate,
  parseChosenFirst,
  type ChosenFirst,
} from '@/lib/chosen-first';
import { utcDay } from '@/lib/dates';
import { STAGE_INTENTS } from '@/lib/funnel-stages';
import { LOW_SAMPLE_ANSWERS } from '@/lib/insights-summary';
import { supabaseAdmin } from '@/lib/supabase/admin';

/**
 * Chosen first (#3835) in the competitor comparison of the Public API, the
 * MCP Server and Chat: the figures of the Overview's tab. The caller has
 * checked that the brand is the key's (getCompetitorComparisonFor); the read
 * runs with the service role.
 */

export interface ChosenFirstOutput {
  /** AI answers to the brand's active Choose (BOFU) prompts: the shared denominator. */
  answers: number;
  /** Choose prompts with an answer in the window. */
  prompts: number;
  /** Under 20 answers: the counts are given, the rates are null. */
  low_sample: boolean;
  brand: { first_answers: number; rate_pct: number | null };
  competitors: Array<{
    competitor_id: string;
    name: string;
    first_answers: number;
    rate_pct: number | null;
  }>;
  /** Answers that put neither the brand nor a tracked competitor first. */
  none_first_answers: number;
  /** Prompts where one competitor is first in more answers than the brand. */
  prompts_rival_first: number;
  by_platform: Array<{
    platform: string;
    answers: number;
    low_sample: boolean;
    brand_rate_pct: number | null;
    competitors: Array<{ competitor_id: string; rate_pct: number | null }>;
  }>;
}

/** The read's figures as the API gives them, for the competitors the comparison lists. */
export function chosenFirstOutput(
  data: ChosenFirst,
  competitors: readonly { competitor_id: string; name: string }[],
): ChosenFirstOutput {
  const brandFirsts = chosenFirstCount(data, null);
  return {
    answers: data.answers,
    prompts: data.prompts,
    low_sample: data.answers < LOW_SAMPLE_ANSWERS,
    brand: { first_answers: brandFirsts, rate_pct: chosenFirstRate(brandFirsts, data.answers) },
    competitors: competitors.map((c) => {
      const firsts = chosenFirstCount(data, c.competitor_id);
      return {
        competitor_id: c.competitor_id,
        name: c.name,
        first_answers: firsts,
        rate_pct: chosenFirstRate(firsts, data.answers),
      };
    }),
    none_first_answers: data.none,
    prompts_rival_first: data.behindTotal,
    by_platform: data.platforms.map((p) => ({
      platform: p.name,
      answers: p.answers,
      low_sample: p.answers < LOW_SAMPLE_ANSWERS,
      brand_rate_pct: chosenFirstRate(p.brand, p.answers),
      competitors: competitors.map((c) => ({
        competitor_id: c.competitor_id,
        rate_pct: chosenFirstRate(p.rivals[c.competitor_id] ?? 0, p.answers),
      })),
    })),
  };
}

/**
 * The read for a brand the caller has checked, over whole UTC days. Null when
 * it can't be read (a database without 00708, or a failed read), so the rest
 * of the comparison still answers.
 */
export async function readChosenFirst(params: {
  brandId: string;
  dateFrom?: string;
  dateTo?: string;
  models: string[] | null;
  region?: string;
  topicId?: string;
}): Promise<ChosenFirst | null> {
  const { data, error } = await supabaseAdmin.rpc('insights_chosen_first_daily', {
    p_brand_id: params.brandId,
    p_intents: [...STAGE_INTENTS.choose],
    p_day_from: utcDay(params.dateFrom),
    p_day_to: utcDay(params.dateTo),
    p_models: params.models ?? undefined,
    p_region: params.region,
    p_topic_id: params.topicId,
    // The counts only: the API lists no prompts here.
    p_prompt_limit: 0,
  });
  if (error) {
    if (error.code !== 'PGRST202') console.error('[chosen-first] read failed:', error.message);
    return null;
  }
  return parseChosenFirst(data);
}
