'use server';

import { z } from 'zod';
import { CITIES } from '@/config/cities';
import { dbClient } from '@/lib/supabase/scoped';
import { cityCode } from '@/lib/region';
import { PLATFORM_MODELS } from '@/lib/tracking-countries';
import { FUNNEL_STAGES, stageIntents } from '@/lib/funnel-stages';
import {
  parseDataHealth,
  parseRepeatGaps,
  REPEAT_GAP_MIN_DAYS,
  type DataHealth,
  type DataHealthArgs,
  type RepeatGaps,
} from '@/lib/data-health';

/**
 * Data health on Insights (00568): per AI platform, expected answers,
 * answers received, missing and the last answer, over the page's window,
 * region, topic and funnel stage. A read through the member's session: RLS on the prompts
 * and the rollup decides whose brand this is, as for the other Insights
 * reads, so it takes no subscription check.
 *
 * Expected leaves out what the tracking run never asks: an engine in a
 * country its provider list leaves out (the lists themselves are read in
 * SQL, from the same cloro_countries the run reads) and a city no city list
 * names. The function is handed the engine → provider list map and the known
 * city codes from the web's own copies, rather than a third copy in SQL.
 */

const day = z.iso.date();
const args = z.object({
  dayFrom: day.optional(),
  dayTo: day.optional(),
  completeTo: day.optional(),
  askedBefore: z.iso.datetime({ offset: true }).optional(),
  region: z.string().min(1).max(64).optional(),
  topicId: z.guid().optional(),
  stage: z.enum(FUNNEL_STAGES).optional(),
});

export async function getDataHealth(
  brandId: string,
  opts: DataHealthArgs = {},
): Promise<DataHealth> {
  const parsed = args.safeParse(opts);
  if (!z.guid().safeParse(brandId).success || !parsed.success) throw new Error('invalid');
  const { dayFrom, dayTo, completeTo, askedBefore, region, topicId, stage } = parsed.data;
  const supabase = await dbClient();
  const { data, error } = await supabase.rpc('brand_data_health', {
    p_brand_id: brandId,
    p_day_from: dayFrom,
    p_day_to: dayTo,
    p_region: region,
    p_topic_id: topicId,
    p_platform_models: PLATFORM_MODELS,
    p_known_cities: CITIES.map((c) => cityCode(c.country, c.id)),
    p_complete_to: completeTo,
    p_asked_before: askedBefore,
    p_intents: stageIntents(stage),
  });
  if (error) throw new Error(error.message);
  return parseDataHealth(data);
}

/**
 * The prompts a platform keeps leaving empty (00693): each prompt × platform
 * with no answer on 2 or more of the last 7 whole days, after the same-day
 * catch-up (00692), with why; and apart, the days a platform showed no
 * answer (Google's "no AI Overview"), a result. Follows the page's region,
 * topic and stage, never its date range. Read as getDataHealth is: RLS
 * decides the brand.
 */
export async function getRepeatGaps(
  brandId: string,
  opts: Pick<DataHealthArgs, 'region' | 'topicId' | 'stage'> = {},
): Promise<RepeatGaps> {
  const parsed = args.pick({ region: true, topicId: true, stage: true }).safeParse(opts);
  if (!z.guid().safeParse(brandId).success || !parsed.success) throw new Error('invalid');
  const { region, topicId, stage } = parsed.data;
  const supabase = await dbClient();
  const { data, error } = await supabase.rpc('brand_repeat_gaps', {
    p_brand_id: brandId,
    p_region: region,
    p_topic_id: topicId,
    p_platform_models: PLATFORM_MODELS,
    p_known_cities: CITIES.map((c) => cityCode(c.country, c.id)),
    p_intents: stageIntents(stage),
    p_days: 7,
    p_min_days: REPEAT_GAP_MIN_DAYS,
  });
  if (error) throw new Error(error.message);
  return parseRepeatGaps(data);
}
