'use server';

import { z } from 'zod';
import { parseChosenFirst, type ChosenFirst, type ChosenFirstArgs } from '@/lib/chosen-first';
import { STAGE_INTENTS } from '@/lib/funnel-stages';
import { dbClient } from '@/lib/supabase/scoped';

/**
 * Chosen first (#3835) on Overview's You vs. rivals: who AI names first in
 * the answers to the brand's Choose prompts, over the page's window, model,
 * region and topic. Not its funnel stage: the metric is about Choose alone.
 * A read through the member's session; the function checks whose brand this
 * is (can_access_brand), so it takes no subscription check, as the other
 * Insights reads.
 */

const day = z.iso.date();
const args = z.object({
  dayFrom: day.optional(),
  dayTo: day.optional(),
  model: z.string().min(1).max(1000).optional(),
  region: z.string().min(1).max(64).optional(),
  topicId: z.guid().optional(),
});

export async function getChosenFirst(
  brandId: string,
  opts: ChosenFirstArgs = {},
): Promise<ChosenFirst> {
  const parsed = args.safeParse(opts);
  if (!z.guid().safeParse(brandId).success || !parsed.success) throw new Error('invalid');
  const { dayFrom, dayTo, model, region, topicId } = parsed.data;
  const models = model
    ?.split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  const supabase = await dbClient();
  const { data, error } = await supabase.rpc('insights_chosen_first_daily', {
    p_brand_id: brandId,
    p_intents: [...STAGE_INTENTS.choose],
    p_day_from: dayFrom,
    p_day_to: dayTo,
    p_models: models?.length ? models : undefined,
    p_region: region,
    p_topic_id: topicId,
  });
  if (error) throw new Error(error.message);
  const chosen = parseChosenFirst(data);
  if (!chosen) throw new Error('chosen first is not available');
  return chosen;
}
