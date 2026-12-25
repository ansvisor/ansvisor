import { assertWritable } from '@/lib/subscription-guard';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { getBrandContext } from '@/lib/prompt-writes';
import { brandPromptRoom, type ServerSupabase } from '@/lib/pitch-usage';

/**
 * Whether the brand's Suggestions list is locked past its first rows
 * (#3810), read on the server with the person's session: the plan's prompt
 * limit, when every prompt it allows is tracked, and the brand's competitor
 * names for the card's "names a rival" figure. Null — nothing locked — on a
 * plan without a limit or with room left, in a read-only workspace (its own
 * upgrade popup covers it), on the demo brand, or when anything can't be read:
 * the list then shows as before.
 */
export async function readLockedPreviewState(
  supabase: ServerSupabase,
  brandId: string,
): Promise<{ maxPrompts: number; competitorNames: string[] } | null> {
  try {
    // Read-only, the demo brand or a stopped brand: never locked here.
    await assertWritable({ brandId });
    const { organizationId } = await getBrandContext(supabase, brandId);
    const orgPlan = await getOrgPlan(organizationId);
    const { plan, usage } = await brandPromptRoom(supabase, orgPlan, organizationId, brandId);
    const maxPrompts = plan.limits?.maxPrompts;
    if (typeof maxPrompts !== 'number' || maxPrompts <= 0) return null;
    if ((usage.total ?? 0) < maxPrompts) return null;
    const { data, error } = await supabase
      .from('competitors')
      .select('name')
      .eq('brand_id', brandId);
    if (error) return { maxPrompts, competitorNames: [] };
    const competitorNames = ((data ?? []) as { name: string | null }[])
      .map((c) => c.name ?? '')
      .filter((name) => name.trim().length > 0);
    return { maxPrompts, competitorNames };
  } catch {
    return null;
  }
}
