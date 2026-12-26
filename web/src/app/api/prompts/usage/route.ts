import { effectiveMaxDailyRuns } from '@/lib/daily-runs';
import { weeklyTrackingAllowed } from '@/lib/weekly-tracking';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { ORG_PLAN_COLUMNS, usagePlanFromOrgRow } from '@/lib/guards/plan-guard';
import { fetchPromptUsageRow, slotMeters, toPromptUsageSummary } from '@/lib/prompt-usage-summary';
import { getOrgSlotUsage } from '@/lib/prompt-locations';

/**
 * GET /api/prompts/usage?brandId=…
 *
 * The Tracked Prompts usage cards (PROMPT-012): the brand's active and paused
 * prompts, the account's active prompts, brands and active prompt locations,
 * and the plan's limit. A route rather than a server action, so the page can
 * fire it alongside its table load: Next.js runs a client's server actions
 * one at a time, and this request must never hold the table up.
 *
 * Not cached: the counters are rebuilt on every prompt write, and the cards
 * refresh right after the user's own changes.
 */
// Any 8-4-4-4-12 hex id, like the MCP server's relaxedUuid: zod 4's uuid()
// rejects ids without a version digit, such as the seeded demo brands'.
const query = z.object({
  brandId: z
    .string()
    .regex(/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/),
});

export async function GET(req: Request) {
  const parsed = query.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) {
    return NextResponse.json({ error: 'brandId must be a brand id' }, { status: 400 });
  }
  const { brandId } = parsed.data;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    // The brand with its organization's plan columns, and the counts, in one
    // round trip. RLS: only a brand of the caller's own organization comes
    // back, and the RPC returns no row for any other.
    const [{ data: brand, error: brandError }, row, { data: runsRow }] = await Promise.all([
      supabase
        .from('brands')
        .select(`organization_id, organizations(${ORG_PLAN_COLUMNS})`)
        .eq('id', brandId)
        .maybeSingle(),
      fetchPromptUsageRow(supabase, brandId),
      // Runs per day (00638) and weekly tracking (00659): what Ansvisor staff
      // set for the organization.
      supabase
        .from('brands')
        .select('pitch_expires_at, organizations(max_daily_runs, weekly_tracking)')
        .eq('id', brandId)
        .maybeSingle(),
    ]);
    if (brandError) throw new Error(brandError.message);
    if (!brand || !row) return NextResponse.json({ error: 'Brand not found' }, { status: 404 });

    // An organization whose plan ended counts against the plan it was on.
    const { plan, ended } = usagePlanFromOrgRow(brand.organizations);
    // Slots per platform (00564), on a plan that has them; the meters are
    // extra, so a failed read leaves them out rather than the cards.
    let slots;
    if (plan.slots && !ended) {
      try {
        slots = slotMeters(plan.slots, await getOrgSlotUsage(supabase, brand.organization_id));
      } catch (err) {
        console.error('[prompts/usage] Slot usage not read:', err);
      }
    }
    // Runs per day (00638): what staff allowed, on a plan that has it. Weekly
    // (00659): the plan's, or staff's own choice.
    const staffSet = runsRow as {
      pitch_expires_at?: string | null;
      organizations?: { max_daily_runs?: unknown; weekly_tracking?: unknown } | null;
    } | null;
    // A pitch tracks once a day, never weekly (the 00677 guard).
    const pitch = !!staffSet?.pitch_expires_at;
    const maxDailyRuns = pitch
      ? 1
      : effectiveMaxDailyRuns(plan.id, staffSet?.organizations?.max_daily_runs);
    const weeklyTracking =
      !pitch && weeklyTrackingAllowed(plan, staffSet?.organizations?.weekly_tracking);
    return NextResponse.json(
      toPromptUsageSummary(row, plan, new Date(), { ended, slots, maxDailyRuns, weeklyTracking }),
      {
        headers: { 'Cache-Control': 'private, no-store' },
      },
    );
  } catch (err) {
    console.error('[prompts/usage]', err);
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
