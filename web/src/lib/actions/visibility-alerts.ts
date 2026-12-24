'use server';

import { createClient } from '@/lib/supabase/server';
import { assertWritable } from '@/lib/subscription-guard';
import { parseThreshold, type VisibilityAlert } from '@/lib/visibility-alerts';

/**
 * Settings › Notifications, "Visibility score alerts" (00607): each brand's
 * alert line, read and saved as the signed-in person, so the table's
 * policies keep it to brands they can reach in their own workspace, and
 * writes to its Admins and Managers. No admin client.
 */

export interface VisibilityAlertsState {
  /** Admins and Managers set the lines; everyone else reads them. */
  canEdit: boolean;
  /** The brands the person can reach, active and not the demo, each with its line. */
  alerts: VisibilityAlert[];
}

type Client = Awaited<ReturnType<typeof createClient>>;

/** A database without 00607 yet: no lines to show. */
const MISSING_TABLE = new Set(['42P01', 'PGRST205']);

const EDITORS = new Set(['admin', 'manager']);

async function signedIn() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Unauthorized');
  const { data: profile, error } = await supabase
    .from('profiles')
    .select('role, organization_id')
    .eq('id', user.id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!profile?.organization_id) throw new Error('No organization');
  return { supabase, user, role: profile.role, organizationId: profile.organization_id };
}

interface AlertRow {
  brand_id: string;
  threshold: number;
  alerted_at: string | null;
  last_score: number | null;
  checked_at: string | null;
}

async function readRows(supabase: Client, brandIds: string[]): Promise<AlertRow[]> {
  if (brandIds.length === 0) return [];
  const { data, error } = await supabase
    .from('brand_visibility_alerts')
    .select('brand_id, threshold, alerted_at, last_score, checked_at')
    .in('brand_id', brandIds);
  if (error) {
    if (MISSING_TABLE.has(error.code)) return [];
    throw new Error(error.message);
  }
  return data ?? [];
}

function toAlert(brand: { id: string; name: string }, row: AlertRow | undefined): VisibilityAlert {
  return {
    brandId: brand.id,
    brandName: brand.name,
    threshold: row ? Number(row.threshold) : null,
    alertedAt: row?.alerted_at ?? null,
    lastScore:
      row?.last_score === null || row?.last_score === undefined ? null : Number(row.last_score),
    checkedAt: row?.checked_at ?? null,
  };
}

/** Every brand the person can reach, with its line (or none). Reading writes nothing. */
export async function getVisibilityAlerts(): Promise<VisibilityAlertsState> {
  const { supabase, role, organizationId } = await signedIn();
  const { data: brands, error } = await supabase
    .from('brands')
    .select('id, name')
    .eq('organization_id', organizationId)
    .eq('is_active', true)
    .eq('is_demo', false)
    .order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  const list = brands ?? [];
  const rows = await readRows(
    supabase,
    list.map((brand) => brand.id),
  );
  const byBrand = new Map(rows.map((row) => [row.brand_id, row]));
  return {
    canEdit: EDITORS.has(String(role)),
    alerts: list.map((brand) => toAlert(brand, byBrand.get(brand.id))),
  };
}

/**
 * Sets a brand's line (a whole number from 1 to 100), or removes it with
 * null. A new line is armed again: if the score is already below it, the
 * next daily check sends the e-mail. Saving the same line changes nothing.
 * Admins and Managers only, on a brand of their workspace they can reach.
 */
export async function saveVisibilityAlert({
  brandId,
  threshold,
}: {
  brandId: string;
  threshold: number | null;
}): Promise<VisibilityAlert> {
  await assertWritable({ brandId });
  const line = parseThreshold(threshold);
  if (line === undefined) throw new Error('Invalid threshold');
  const { supabase, user, role, organizationId } = await signedIn();
  if (!EDITORS.has(String(role))) throw new Error('Only Admins and Managers set alerts');

  const { data: brand, error: brandError } = await supabase
    .from('brands')
    .select('id, name')
    .eq('id', brandId)
    .eq('organization_id', organizationId)
    .eq('is_demo', false)
    .maybeSingle();
  if (brandError) throw new Error(brandError.message);
  if (!brand) throw new Error('Brand not found');

  const [current] = await readRows(supabase, [brand.id]);
  if (line === null) {
    if (current) {
      const { error } = await supabase
        .from('brand_visibility_alerts')
        .delete()
        .eq('brand_id', brand.id)
        .eq('organization_id', organizationId);
      if (error) throw new Error(error.message);
    }
    return toAlert(brand, undefined);
  }
  if (current && Number(current.threshold) === line) return toAlert(brand, current);

  const { data, error } = await supabase
    .from('brand_visibility_alerts')
    .upsert(
      {
        brand_id: brand.id,
        organization_id: organizationId,
        threshold: line,
        alerted_at: null,
        updated_by: user.id,
      },
      { onConflict: 'brand_id' },
    )
    .select('brand_id, threshold, alerted_at, last_score, checked_at')
    .single();
  if (error) throw new Error(error.message);
  return toAlert(brand, data);
}
