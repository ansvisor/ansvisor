import { isCloud, type Plan } from '@/config/plans';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { getPitchUsage, type ServerSupabase } from '@/lib/pitch-usage';
import {
  pitchDomain,
  pitchDomainCooldownStart,
  pitchExpiresAt,
  pitchLimitsOf,
  pitchRefusal,
  type PitchRefusal,
} from '@/lib/pitch-projects';

/**
 * Starting a pitch project (00677): the checks createBrand runs first and the
 * marking after its insert, with the service role (brand_pitches and
 * brands.pitch_expires_at are the server's). Plain module, server side only.
 */

/**
 * Whether the workspace started a pitch for this website (pitchDomain) in
 * the last 90 days: it can't pitch it again before then, converted or not.
 */
export async function pitchedRecently(
  organizationId: string,
  domain: string,
  now = new Date(),
): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from('brand_pitches')
    .select('id')
    .eq('organization_id', organizationId)
    .eq('domain', domain)
    .gte('started_at', pitchDomainCooldownStart(now).toISOString())
    .limit(1);
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}

/** Why a pitch couldn't start, as createBrand returns it (the screens show their own copy). */
export type PitchStartReason = PitchRefusal | 'pitched_recently' | 'no_website';

export const PITCH_REFUSAL_TEXT: Readonly<Record<PitchStartReason, string>> = Object.freeze({
  not_offered: "Your plan doesn't include pitch projects.",
  running_full: 'All of your pitch projects are running. Convert one or let it end first.',
  month_full: "You've started all of this month's pitch projects.",
  pitched_recently: 'This website had a pitch project in the last 90 days.',
  no_website: 'Add the prospect’s website to start a pitch project.',
});

/**
 * Whether a pitch for this brand may start: the plan offers pitches and has
 * one free now and this month, the website is given, and it wasn't pitched
 * in the workspace in the last 90 days. With the website as the rule
 * compares it.
 */
export async function pitchStartRefusal(
  supabase: Pick<ServerSupabase, 'rpc'>,
  plan: Plan,
  input: { organizationId: string; domains: { domain: string; isPrimary: boolean }[] },
): Promise<{ reason: PitchStartReason | null; domain: string | null }> {
  if (!isCloud()) return { reason: 'not_offered', domain: null };
  const limits = pitchLimitsOf(plan);
  if (limits.atOnce <= 0 || limits.perMonth <= 0) return { reason: 'not_offered', domain: null };
  const website = (input.domains.find((d) => d.isPrimary) ?? input.domains[0])?.domain ?? '';
  const domain = pitchDomain(website);
  if (!domain) return { reason: 'no_website', domain: null };
  const refusal = pitchRefusal(limits, await getPitchUsage(supabase, input.organizationId));
  if (refusal) return { reason: refusal, domain };
  if (await pitchedRecently(input.organizationId, domain)) {
    return { reason: 'pitched_recently', domain };
  }
  return { reason: null, domain };
}

/**
 * Mark a brand just inserted as a pitch: its end on the brand and its row in
 * brand_pitches, with the service role (only the server sets them), keyed by
 * the brand AND its organization. If either fails the brand is deleted, so
 * no half-made pitch is left counting against the plan.
 */
export async function startPitch(
  supabase: Pick<ServerSupabase, 'auth'>,
  pitch: { brandId: string; organizationId: string; name: string; domain: string },
  now = new Date(),
): Promise<string> {
  const expiresAt = pitchExpiresAt(now).toISOString();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const marked = await supabaseAdmin
    .from('brands')
    .update({ pitch_expires_at: expiresAt })
    .eq('id', pitch.brandId)
    .eq('organization_id', pitch.organizationId)
    .select('id');
  const logged =
    !marked.error && (marked.data ?? []).length === 1
      ? await supabaseAdmin.from('brand_pitches').insert({
          organization_id: pitch.organizationId,
          brand_id: pitch.brandId,
          brand_name: pitch.name.slice(0, 200),
          domain: pitch.domain,
          created_by: user?.id ?? null,
          started_at: now.toISOString(),
          expires_at: expiresAt,
        })
      : null;
  if (marked.error || (marked.data ?? []).length !== 1 || !logged || logged.error) {
    await supabaseAdmin
      .from('brands')
      .delete()
      .eq('id', pitch.brandId)
      .eq('organization_id', pitch.organizationId);
    throw new Error(
      marked.error?.message ?? logged?.error?.message ?? "Couldn't start the pitch project.",
    );
  }
  return expiresAt;
}
