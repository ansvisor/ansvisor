'use server';

import { z } from 'zod';
import { CITIES } from '@/config/cities';
import { dbClient } from '@/lib/supabase/scoped';
import { cityCode } from '@/lib/region';
import { PLATFORM_MODELS } from '@/lib/tracking-countries';
import { parseRunProgress, RUN_ROWS_MAX, runWeekday, type RunProgress } from '@/lib/run-progress';

/** A run row without a stamp older than this is a crashed run (getTrackingWindow's rule). */
const RUN_MAX_MS = 2 * 3600_000;

const ids = z.array(z.guid()).max(RUN_ROWS_MAX);

/**
 * How far the brand's running full run is, or null when none goes on. A read
 * through the member's session: RLS on the runs, prompts and answers decides
 * whose brand this is, so it takes no subscription check.
 */
export async function getRunProgress(
  brandId: string,
  promptIds: string[] = [],
): Promise<RunProgress | null> {
  const rows = ids.safeParse(promptIds);
  if (!z.guid().safeParse(brandId).success || !rows.success) throw new Error('invalid');
  const supabase = await dbClient();
  const { data: runs, error: runError } = await supabase
    .from('tracking_runs')
    .select('started_at')
    .eq('brand_id', brandId)
    .is('completed_at', null)
    .gte('started_at', new Date(Date.now() - RUN_MAX_MS).toISOString())
    .order('started_at', { ascending: false })
    .limit(1);
  if (runError) throw new Error(runError.message);
  const startedAt = runs?.[0]?.started_at as string | undefined;
  if (!startedAt) return null;

  const { data: brand } = await supabase
    .from('brands')
    .select('tracking_time_zone')
    .eq('id', brandId)
    .maybeSingle();
  const { data, error } = await supabase.rpc('tracking_run_progress', {
    p_brand_id: brandId,
    // A prompt answered earlier in the UTC day isn't asked again: it's in.
    p_since: `${new Date(startedAt).toISOString().slice(0, 10)}T00:00:00.000Z`,
    p_started_at: startedAt,
    p_weekday: runWeekday(startedAt, brand?.tracking_time_zone ?? null),
    p_prompt_ids: rows.data,
    p_platform_models: PLATFORM_MODELS,
    p_known_cities: CITIES.map((c) => cityCode(c.country, c.id)),
  });
  if (error) throw new Error(error.message);
  return parseRunProgress(data);
}
