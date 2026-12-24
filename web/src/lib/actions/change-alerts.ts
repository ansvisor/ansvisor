'use server';

import { createClient } from '@/lib/supabase/server';
import { assertWritable } from '@/lib/subscription-guard';
import {
  rowFromSettings,
  settingsFromRow,
  validSettings,
  type BrandChangeAlerts,
  type ChangeAlertSettings,
} from '@/lib/change-alerts';

/**
 * Settings › Notifications, "Change alerts" (00691): each brand's settings,
 * read and saved as the signed-in person, so the table's policies keep them
 * to brands they can reach in their own workspace, and writes to its Admins
 * and Managers. No admin client.
 */

export interface ChangeAlertsState {
  /** Admins and Managers change the settings; everyone else reads them. */
  canEdit: boolean;
  /** The brands the person can reach, active and not the demo. */
  brands: BrandChangeAlerts[];
}

type Client = Awaited<ReturnType<typeof createClient>>;

/** A database without 00691 yet: every brand has the defaults, nothing found. */
const MISSING_TABLE = new Set(['42P01', 'PGRST205']);

const EDITORS = new Set(['admin', 'manager']);

const SETTINGS_COLUMNS =
  'brand_id, enabled, visibility_points, share_of_voice_points, negative_sentiment_points, position_places, citation_share_points, competitors, min_answers, last_checked_day';

const DAY_MS = 24 * 60 * 60 * 1000;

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

type SettingsRow = Parameters<typeof settingsFromRow>[0] & {
  brand_id: string;
  last_checked_day: string | null;
};

async function readSettings(supabase: Client, brandIds: string[]): Promise<SettingsRow[]> {
  if (brandIds.length === 0) return [];
  const { data, error } = await supabase
    .from('brand_change_alert_settings')
    .select(SETTINGS_COLUMNS)
    .in('brand_id', brandIds);
  if (error) {
    if (MISSING_TABLE.has(error.code)) return [];
    throw new Error(error.message);
  }
  return (data ?? []) as SettingsRow[];
}

/** Each brand's count of changes found in the last 7 days. */
async function recentCounts(supabase: Client, brandIds: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (brandIds.length === 0) return counts;
  const since = new Date(Date.now() - 6 * DAY_MS).toISOString().slice(0, 10);
  const { data, error } = await supabase
    .from('brand_change_alerts')
    .select('brand_id')
    .in('brand_id', brandIds)
    .gte('day', since);
  if (error) {
    if (MISSING_TABLE.has(error.code)) return counts;
    throw new Error(error.message);
  }
  for (const row of data ?? []) counts.set(row.brand_id, (counts.get(row.brand_id) ?? 0) + 1);
  return counts;
}

async function competitorCounts(
  supabase: Client,
  brandIds: string[],
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (brandIds.length === 0) return counts;
  const { data, error } = await supabase
    .from('competitors')
    .select('brand_id')
    .in('brand_id', brandIds);
  if (error) throw new Error(error.message);
  for (const row of data ?? []) {
    if (row.brand_id) counts.set(row.brand_id, (counts.get(row.brand_id) ?? 0) + 1);
  }
  return counts;
}

/** Every brand the person can reach, with its settings (or the defaults). Reading writes nothing. */
export async function getChangeAlerts(): Promise<ChangeAlertsState> {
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
  const ids = list.map((brand) => brand.id);
  const [rows, recent, rivals] = await Promise.all([
    readSettings(supabase, ids),
    recentCounts(supabase, ids),
    competitorCounts(supabase, ids),
  ]);
  const byBrand = new Map(rows.map((row) => [row.brand_id, row]));
  return {
    canEdit: EDITORS.has(String(role)),
    brands: list.map((brand) => {
      const row = byBrand.get(brand.id);
      return {
        brandId: brand.id,
        brandName: brand.name,
        competitorCount: rivals.get(brand.id) ?? 0,
        settings: settingsFromRow(row),
        lastCheckedDay: row?.last_checked_day ?? null,
        recentChanges: recent.get(brand.id) ?? 0,
      };
    }),
  };
}

/**
 * Saves a brand's settings, whole (Reset to defaults sends the defaults).
 * The daily check's own day (last_checked_day) is kept. Admins and Managers
 * only, on a brand of their workspace they can reach.
 */
export async function saveChangeAlerts({
  brandId,
  settings,
}: {
  brandId: string;
  settings: ChangeAlertSettings;
}): Promise<ChangeAlertSettings> {
  await assertWritable({ brandId });
  const valid = validSettings(settings);
  if (!valid) throw new Error('Invalid change alert settings');
  const { supabase, user, role, organizationId } = await signedIn();
  if (!EDITORS.has(String(role))) throw new Error('Only Admins and Managers set change alerts');

  const { data: brand, error: brandError } = await supabase
    .from('brands')
    .select('id')
    .eq('id', brandId)
    .eq('organization_id', organizationId)
    .eq('is_demo', false)
    .maybeSingle();
  if (brandError) throw new Error(brandError.message);
  if (!brand) throw new Error('Brand not found');

  const { data, error } = await supabase
    .from('brand_change_alert_settings')
    .upsert(
      {
        brand_id: brand.id,
        organization_id: organizationId,
        ...rowFromSettings(valid),
        updated_by: user.id,
      },
      { onConflict: 'brand_id' },
    )
    .select(SETTINGS_COLUMNS)
    .single();
  if (error) throw new Error(error.message);
  return settingsFromRow(data as SettingsRow);
}
