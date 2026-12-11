'use server';

import { createClient } from '@/lib/supabase/server';
import { hasFeature } from '@/config/plans';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { MANAGER_ROLES } from '@/lib/mcp/role-gate';
import { readUserBrandState } from '@/lib/actions/user-brand-state';
import { NEW_AREAS_CARD, isCardHidden } from '@/lib/user-brand-state';
import { accountOldEnough } from '@/lib/action-center/topic-card';
import { byIdeaStrength } from '@/lib/topic-ideas';

/** The brand's open topic ideas, as Today's next step names them. */
export interface TodayNewAreas {
  total: number;
  /** Of them, categories of the brand's catalog no topic covers. */
  catalog: number;
  /** The strongest two (the catalog's first), by name. */
  names: string[];
}

/**
 * "Next step: open a new area" on Action Center › Today in a brand's first
 * days (topic suggestions mockup, 2026-12-11), as the signed-in person
 * (RLS): its open topic ideas, for an admin or a manager, on a plan with
 * topic suggestions, never on the demo brand. From the workspace's 14th day
 * "New area to track" (today-topic.ts) takes over, so this stops there; and
 * after Not now. Reads only what is stored: no model call. Throws when no
 * one is signed in or the ideas can't be read; the step then stays away.
 */
export async function getTodayNewAreas(brandId: string): Promise<TodayNewAreas | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');
  const [profile, brand] = await Promise.all([
    supabase.from('profiles').select('role').eq('id', user.id).maybeSingle(),
    supabase.from('brands').select('organization_id, is_demo').eq('id', brandId).maybeSingle(),
  ]);
  if (!MANAGER_ROLES.some((role) => role === profile.data?.role)) return null;
  if (!brand.data || brand.data.is_demo) return null;
  const orgId = brand.data.organization_id as string;
  const now = new Date();
  const [plan, first, ideas, state] = await Promise.all([
    getOrgPlan(orgId),
    supabase
      .from('brands')
      .select('created_at')
      .eq('organization_id', orgId)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('topic_suggestions')
      .select('name, source')
      .eq('brand_id', brandId)
      .eq('status', 'new')
      .limit(50),
    readUserBrandState(brandId),
  ]);
  if (!hasFeature(plan, 'topic_suggestions')) return null;
  if (accountOldEnough((first.data?.created_at as string | undefined) ?? null, now)) return null;
  if (state && isCardHidden(state.hidden, NEW_AREAS_CARD, now)) return null;
  if (ideas.error) throw new Error(ideas.error.message);
  const rows = byIdeaStrength(
    (ideas.data ?? []).map((row) => ({ name: String(row.name), source: String(row.source) })),
  );
  if (rows.length === 0) return null;
  return {
    total: rows.length,
    catalog: rows.filter((row) => row.source === 'catalog').length,
    names: rows.slice(0, 2).map((row) => row.name),
  };
}
