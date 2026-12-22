'use server';

import { createClient } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { parseDataStatus, type TodayDataStatus } from '@/lib/action-center/data-status';

/**
 * Today's data status for a brand (lib/action-center/data-status.ts): from
 * the last night the nightly run recorded. signal_runs is a server-only
 * table, so the brand is first read with the signed-in person's client
 * (RLS): one they can't see reads null.
 */
export async function getTodayDataStatus(brandId: string): Promise<TodayDataStatus | null> {
  const supabase = await createClient();
  const { data: brand, error: brandError } = await supabase
    .from('brands')
    .select('id')
    .eq('id', brandId)
    .maybeSingle();
  if (brandError) throw new Error(brandError.message);
  if (!brand) return null;

  const { data, error } = await supabaseAdmin
    .from('signal_runs')
    .select('detail')
    .eq('brand_id', brandId)
    .eq('outcome', 'recorded')
    .order('tracking_run_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return parseDataStatus(data?.detail ?? null);
}
