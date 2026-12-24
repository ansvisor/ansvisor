'use server';

/**
 * The brand's open actions counted by the KPI each serves, for Visibility's
 * metric cards ("N open actions → View"; lib/insights-kpi-actions.ts). A
 * file of its own, so the Overview doesn't load the Action Center's actions.
 */

import { createClient } from '@/lib/supabase/server';
import { OPEN_ACTION_STATUSES, type ActionStatus } from '@/lib/action-center/registry';
import { countOpenActionsByKpi, type OpenActionCounts } from '@/lib/insights-kpi-actions';

/**
 * Only the two columns it counts; read as the person (RLS), so a brand they
 * can't open reads nothing.
 */
export async function getOpenActionCountsByKpi(brandId: string): Promise<OpenActionCounts> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('actions')
    .select('status, kpi_keys')
    .eq('brand_id', brandId)
    .in('status', OPEN_ACTION_STATUSES as ActionStatus[])
    .limit(5000);
  if (error) throw new Error(error.message);
  return countOpenActionsByKpi(
    (data ?? []) as { status: ActionStatus; kpi_keys: string[] | null }[],
  );
}
