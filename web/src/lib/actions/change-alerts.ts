'use server';

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { assertWritable } from '@/lib/subscription-guard';
import {
  CHANGE_ALERT_DAYS,
  CHANGE_METRICS,
  rowFromSettings,
  settingsFromRow,
  validSettings,
  type BrandChangeAlerts,
  type ChangeAlert,
  type ChangeMetric,
  type ChangeAlertSettings,
} from '@/lib/change-alerts';

/**
 * Settings › Notifications, "Change alerts" (00691): each brand's settings,
 * read and saved as the signed-in person, so the table's policies keep them
 * to brands they can reach in their own workspace, and writes to its Admins
 * and Managers. No admin client.
 */

/** Overview's changes, as a value: hidden on a failed read, never thrown (#1777). */
export type BrandChangesResult = { ok: true; alerts: ChangeAlert[]; now: string } | { ok: false };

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

// guid, not uuid: the demo brand's id is made by hand.
const brandInput = z.guid();

/** Most changes read for Overview: far past a week of one brand's. */
const CHANGES_MAX = 200;

const isMetric = (value: string): value is ChangeMetric =>
  (CHANGE_METRICS as readonly string[]).includes(value);

/**
 * Visibility › Overview's "Sharp changes": the brand's changes of the last
 * CHANGE_ALERT_DAYS days (brand_change_alerts, 00691) with each
 * competitor's name. A read as the person (RLS: the brand's members), open
 * while a workspace is read-only.
 */
export async function getBrandChanges(brandId: string): Promise<BrandChangesResult> {
  const parsed = brandInput.safeParse(brandId);
  if (!parsed.success) return { ok: false };
  try {
    const supabase = await createClient();
    const now = new Date();
    const since = new Date(now.getTime() - (CHANGE_ALERT_DAYS - 1) * DAY_MS)
      .toISOString()
      .slice(0, 10);
    const { data, error } = await supabase
      .from('brand_change_alerts')
      .select(
        'id, day, platform, competitor_id, metric, time_window, current_value, baseline_value, change, current_answers',
      )
      .eq('brand_id', parsed.data)
      .gte('day', since)
      .order('day', { ascending: false })
      .limit(CHANGES_MAX);
    if (error) {
      if (MISSING_TABLE.has(error.code)) return { ok: true, alerts: [], now: now.toISOString() };
      return { ok: false };
    }
    const rows = data ?? [];
    const ids = [...new Set(rows.map((row) => row.competitor_id).filter(Boolean))] as string[];
    const names = new Map<string, string>();
    if (ids.length > 0) {
      const { data: rivals, error: rivalsError } = await supabase
        .from('competitors')
        .select('id, name')
        .eq('brand_id', parsed.data)
        .in('id', ids);
      if (rivalsError) return { ok: false };
      for (const rival of rivals ?? []) names.set(rival.id, rival.name);
    }
    const alerts: ChangeAlert[] = [];
    for (const row of rows) {
      if (!isMetric(row.metric)) continue;
      // A competitor no longer tracked (or not this brand's) isn't shown.
      if (row.competitor_id && !names.has(row.competitor_id)) continue;
      alerts.push({
        id: row.id,
        day: row.day,
        platform: row.platform,
        competitorId: row.competitor_id,
        competitorName: row.competitor_id ? (names.get(row.competitor_id) ?? null) : null,
        metric: row.metric,
        window: row.time_window === '3d' ? '3d' : '7d',
        current: Number(row.current_value),
        baseline: Number(row.baseline_value),
        change: Number(row.change),
        currentAnswers: Number(row.current_answers),
      });
    }
    return { ok: true, alerts, now: now.toISOString() };
  } catch {
    return { ok: false };
  }
}
