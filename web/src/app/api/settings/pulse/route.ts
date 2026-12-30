import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { writeRefusal } from '@/lib/subscription-guard';
import { parseRecipients } from '@/lib/pulse-recipients';
import { clientSendingOffered } from '@/lib/agency-plans';
import { isCloud } from '@/config/plans';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { allowedBrands, hasBrandAccess, readBrandAccess } from '@/lib/brand-access';

/**
 * GET / PUT /api/settings/pulse
 *
 * Daily Pulse delivery preferences (#540), per brand, and whether the AI
 * Traffic weekly digest (AT-013) goes to the same recipients.
 *
 * Auth model (same bar as the webhook config RLS):
 * - GET: any signed-in org member sees the frequency/recipients of each
 *   brand they may use (BRAND-ACCESS: All brands, or the ones shared with them).
 * - PUT: admins and managers change them, on a brand they may use. A new
 *   address needs an agency plan (clientSendingOffered); without one, those
 *   saved before can only be taken off.
 */

const FREQUENCIES = ['daily', 'weekly', 'notable', 'off'] as const;
type Frequency = (typeof FREQUENCIES)[number];

async function getCallerAndOrg() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'Unauthorized' as const };

  const { data: profile } = await supabase
    .from('profiles')
    .select('id, role, organization_id')
    .eq('id', user.id)
    .single();

  if (!profile?.organization_id) return { error: 'No organization' as const };

  return {
    user,
    profile: profile as { id: string; role: string; organization_id: string },
  };
}

export async function GET() {
  const ctx = await getCallerAndOrg();
  if ('error' in ctx) {
    return NextResponse.json(
      { error: ctx.error },
      { status: ctx.error === 'Unauthorized' ? 401 : 400 },
    );
  }

  const [{ data: orgBrands, error }, access] = await Promise.all([
    supabaseAdmin
      .from('brands')
      .select('id, name')
      .eq('organization_id', ctx.profile.organization_id)
      .eq('is_active', true)
      .order('created_at', { ascending: true }),
    readBrandAccess(ctx.user.id, ctx.profile.organization_id),
  ]);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  const brands = allowedBrands(access, orgBrands ?? []);

  const brandIds = brands.map((b) => b.id);
  const { data: settings } = brandIds.length
    ? await supabaseAdmin
        .from('pulse_settings')
        .select('brand_id, frequency, recipients, traffic_digest, monthly_summary')
        .in('brand_id', brandIds)
    : { data: [] };

  const settingsByBrand = new Map((settings ?? []).map((s) => [s.brand_id, s]));

  return NextResponse.json({
    brands: brands.map((brand) => {
      const s = settingsByBrand.get(brand.id);
      return {
        brandId: brand.id,
        brandName: brand.name,
        frequency: s?.frequency ?? 'notable',
        recipients: s?.recipients ?? [],
        // On unless turned off (00187).
        trafficDigest: s?.traffic_digest ?? true,
        // Off until ticked (00648).
        monthlySummary: s?.monthly_summary ?? false,
      };
    }),
  });
}

export async function PUT(request: Request) {
  const ctx = await getCallerAndOrg();
  if ('error' in ctx) {
    return NextResponse.json(
      { error: ctx.error },
      { status: ctx.error === 'Unauthorized' ? 401 : 400 },
    );
  }
  if (ctx.profile.role !== 'admin' && ctx.profile.role !== 'manager') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  const refused = await writeRefusal();
  if (refused) return refused;

  let body: {
    brandId?: string;
    frequency?: string;
    recipients?: unknown;
    trafficDigest?: unknown;
    monthlySummary?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const { brandId, frequency } = body;
  if (!brandId || !frequency || !FREQUENCIES.includes(frequency as Frequency)) {
    return NextResponse.json(
      { error: 'brandId and a valid frequency are required' },
      { status: 400 },
    );
  }

  const { valid, invalid } = parseRecipients(Array.isArray(body.recipients) ? body.recipients : []);
  if (invalid.length) {
    return NextResponse.json({ error: 'Invalid recipient email', invalid }, { status: 400 });
  }
  const recipients = valid.slice(0, 50);
  if (body.trafficDigest !== undefined && typeof body.trafficDigest !== 'boolean') {
    return NextResponse.json({ error: 'trafficDigest must be true or false' }, { status: 400 });
  }
  if (body.monthlySummary !== undefined && typeof body.monthlySummary !== 'boolean') {
    return NextResponse.json({ error: 'monthlySummary must be true or false' }, { status: 400 });
  }

  // The brand must belong to the caller's org, and be one they may use.
  const [{ data: brand }, access] = await Promise.all([
    supabaseAdmin.from('brands').select('id, organization_id').eq('id', brandId).single(),
    readBrandAccess(ctx.user.id, ctx.profile.organization_id),
  ]);
  if (
    !brand ||
    brand.organization_id !== ctx.profile.organization_id ||
    !hasBrandAccess(access, brand.id)
  ) {
    return NextResponse.json({ error: 'Brand not found' }, { status: 404 });
  }

  if (recipients.length) {
    const { data: saved, error: savedError } = await supabaseAdmin
      .from('pulse_settings')
      .select('recipients')
      .in('brand_id', [brandId]);
    if (savedError) return NextResponse.json({ error: savedError.message }, { status: 500 });
    const kept = new Set<string>(saved?.[0]?.recipients ?? []);
    if (recipients.some((address) => !kept.has(address))) {
      const { contractPlan } = await getOrgPlan(ctx.profile.organization_id);
      if (!clientSendingOffered({ isCloud: isCloud(), contractPlan })) {
        return NextResponse.json({ error: 'agency_plan_required' }, { status: 403 });
      }
    }
  }

  const { error } = await supabaseAdmin.from('pulse_settings').upsert(
    {
      brand_id: brandId,
      frequency,
      recipients: recipients.length ? recipients : null,
      // Left as it is when the caller doesn't say.
      ...(typeof body.trafficDigest === 'boolean' ? { traffic_digest: body.trafficDigest } : {}),
      ...(typeof body.monthlySummary === 'boolean' ? { monthly_summary: body.monthlySummary } : {}),
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'brand_id' },
  );
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
