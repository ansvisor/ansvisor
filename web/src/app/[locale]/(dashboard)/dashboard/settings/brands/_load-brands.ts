import { createClient } from '@/lib/supabase/server';
import { getBrands } from '@/lib/actions/brand';
import { getActivePromptCount } from '@/lib/actions/prompt';
import { getPlan, isCloud } from '@/config/plans';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { countPlanBrands } from '@/lib/plan-brand-count';
import type { BrandsSectionData } from '@/components/settings/brands-section';

/**
 * Settings › Brands' list, read as the brands page read it (it moved here,
 * 2026-12-01): the brands the person can see, with each one's tracked
 * prompts, and the plan's room for another.
 */
export async function loadBrandsSection(): Promise<BrandsSectionData> {
  const supabase = await createClient();

  const { data: profile } = await supabase
    .from('profiles')
    .select('organization_id, role')
    .single();

  const orgId = profile?.organization_id as string | undefined;
  const canManage = profile?.role === 'admin' || profile?.role === 'manager';

  // getOrgPlan, not getPlan(org.plan): the limit shown here must be the one
  // createBrand enforces, Enterprise plan_overrides included. The count is the
  // organization's, not this list's: a person with Selected brands sees fewer
  // brands than the plan counts (00390).
  const [brands, plan, counted] = await Promise.all([
    orgId ? getBrands(orgId) : [],
    orgId ? getOrgPlan(orgId) : getPlan(null),
    orgId ? countPlanBrands(supabase, orgId) : 0,
  ]);

  // The demo brand (sample data) is none of the plan's brands: never counted,
  // and not listed while hidden.
  const listed = brands.filter((b) => !(b.isDemo && b.demoHiddenAt));
  const maxBrands = plan.limits.maxBrands;
  const canAddBrand = maxBrands === -1 || counted < maxBrands;

  // The prompts each brand tracks now (active ones, as Today and Visibility
  // count them), not every prompt added. A count that fails leaves its
  // brand's cell empty, not the list.
  const counts = await Promise.all(
    listed.map(async (b) => [b.id, await getActivePromptCount(b.id).catch(() => null)] as const),
  );
  const promptCounts: Record<string, number> = {};
  for (const [id, count] of counts) if (count !== null) promptCounts[id] = count;

  return {
    brands: listed,
    canManage,
    counted,
    maxBrands,
    canAddBrand,
    needsUpgrade: !canAddBrand && isCloud(),
    brandAddOn: plan.id === 'growth',
    promptCounts,
  };
}
