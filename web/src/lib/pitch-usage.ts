import type { createClient } from '@/lib/supabase/server';
import type { Plan } from '@/config/plans';
import { getOrgLocationUsage, type OrgLocationUsage } from '@/lib/prompt-locations';
import { pitchDeletesAt, pitchPromptPlan, type PitchUsage } from '@/lib/pitch-projects';

/**
 * Pitch projects (00677): the reads the brand and prompt actions share.
 * Plain module, read with the caller's client; starting a pitch, which needs
 * the service role, is in pitch-start.ts.
 */

export type ServerSupabase = Awaited<ReturnType<typeof createClient>>;

/**
 * The workspace's pitches running now and started this calendar month, from
 * org_pitch_usage: for its members (and the server), zeros for anyone else.
 */
export async function getPitchUsage(
  supabase: Pick<ServerSupabase, 'rpc'>,
  organizationId: string,
): Promise<PitchUsage> {
  const { data, error } = await supabase.rpc('org_pitch_usage', {
    p_organization_id: organizationId,
  });
  if (error) throw new Error(error.message);
  const row = data?.[0];
  return { running: row?.running ?? 0, startedThisMonth: row?.started_this_month ?? 0 };
}

/** The brand's pitch end (brands.pitch_expires_at), null on an ordinary brand. */
export async function brandPitchExpiresAt(
  supabase: Pick<ServerSupabase, 'from'>,
  brandId: string,
): Promise<string | null> {
  const { data, error } = await supabase
    .from('brands')
    .select('pitch_expires_at')
    .eq('id', brandId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.pitch_expires_at as string | null | undefined) ?? null;
}

/**
 * Active prompts a pitch brand tracks: each in one location once a day
 * (the 00677 guard), so its count is its prompt locations.
 */
export async function pitchActivePrompts(
  supabase: Pick<ServerSupabase, 'from'>,
  brandId: string,
): Promise<number> {
  const { count, error } = await supabase
    .from('prompts')
    .select('id, prompt_sets!inner(brand_id)', { count: 'exact', head: true })
    .eq('prompt_sets.brand_id', brandId)
    .eq('is_active', true);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/**
 * The plan and the usage a brand's prompt write is measured against. An
 * ordinary brand: the workspace's plan and its prompt locations across its
 * brands (getOrgLocationUsage), which leave every pitch out. A pitch: the
 * pitch's own allowance (pitchPromptPlan) and its own prompts, so it neither
 * takes the plan's room nor is refused for the plan being full.
 */
export async function brandPromptRoom(
  supabase: ServerSupabase,
  plan: Plan,
  organizationId: string,
  brandId: string,
): Promise<{ plan: Plan; usage: OrgLocationUsage; pitch: boolean }> {
  if (await brandPitchExpiresAt(supabase, brandId)) {
    const own = await pitchActivePrompts(supabase, brandId);
    return {
      plan: pitchPromptPlan(plan),
      usage: { total: own, byBrand: new Map([[brandId, own]]) },
      pitch: true,
    };
  }
  return { plan, usage: await getOrgLocationUsage(supabase, organizationId), pitch: false };
}

/**
 * A share link's end on a pitch project: no later than the day the pitch is
 * deleted (its links go with it), so the link says how long it really works.
 * An ordinary brand's link keeps the days picked.
 */
export async function pitchShareLinkExpiry(
  supabase: Pick<ServerSupabase, 'from'>,
  brandId: string,
  expiry: Date,
): Promise<Date> {
  const ends = await brandPitchExpiresAt(supabase, brandId);
  if (!ends) return expiry;
  const deletes = pitchDeletesAt(new Date(ends));
  return deletes < expiry ? deletes : expiry;
}
