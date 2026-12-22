'use server';

import { dbClient } from '@/lib/supabase/scoped';
import { expandDateToEndOfDay } from '@/lib/dates';
import { summarizeSurvey, type SurveySummary } from '@/lib/traffic-survey';
import type { TrafficDateWindow } from '@/lib/actions/traffic';

/**
 * AI Traffic › the thank-you survey's answers in the page's range (00613):
 * counted per answer by brand_survey_answers, which reads with the member's
 * own access to the brand. A read only: nothing to guard. The page asks
 * through /api/traffic/read (lib/traffic-reads.ts), as for its other reads.
 */
export async function getTrafficSurvey(
  brandId: string,
  window: TrafficDateWindow | undefined,
): Promise<SurveySummary> {
  const supabase = await dbClient();
  const { data, error } = await supabase.rpc('brand_survey_answers', {
    p_brand_id: brandId,
    p_from: window?.dateFrom || null,
    p_to: expandDateToEndOfDay(window?.dateTo) ?? null,
  });
  if (error) throw new Error(error.message);
  return summarizeSurvey(data ?? []);
}
