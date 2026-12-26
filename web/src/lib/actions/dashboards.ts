'use server';

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { isManager } from '@/lib/session-role';
import { assertWritable } from '@/lib/subscription-guard';
import {
  DASHBOARD_TEMPLATES,
  MAX_DASHBOARDS_PER_BRAND,
  dashboardDraftSchema,
  dashboardNameSchema,
  readFilters,
  readWidgets,
  templateWidgets,
  type DashboardDraft,
  type DashboardFilters,
  type DashboardTemplate,
  type DashboardVisibility,
  type DashboardWidget,
} from '@/lib/dashboards/schema';

/**
 * Custom dashboards (#3643, 00665), read and written as the signed-in
 * person, through RLS: they see the team dashboards of the brands they can
 * access and their own; they change their own, and an Admin or a Manager
 * changes team ones. Only the creator changes who sees a dashboard (a
 * trigger refuses anyone else). Every write checks the plan first.
 *
 * Failures come back as values: production masks a thrown error's message.
 */

export interface DashboardSummary {
  id: string;
  name: string;
  visibility: DashboardVisibility;
  /** Whether the signed-in person made it. */
  mine: boolean;
  updatedAt: string;
}

export interface Dashboard extends DashboardSummary {
  brandId: string;
  filters: DashboardFilters;
  widgets: DashboardWidget[];
  /** Whether the signed-in person may change it: theirs, or a team one and they manage. */
  canEdit: boolean;
}

export type DashboardFailure = 'invalid' | 'forbidden' | 'limit' | 'conflict' | 'failed';

type Server = Awaited<ReturnType<typeof createClient>>;

const id = z.guid();

async function userId(supabase: Server): Promise<string | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

const visibilityOf = (value: unknown): DashboardVisibility =>
  value === 'team' ? 'team' : 'private';

const LISTED = 50;

type SummaryRow = {
  id: string;
  name: string;
  visibility: string;
  created_by: string | null;
  updated_at: string;
};

const summaryOf = (row: SummaryRow, me: string): DashboardSummary => ({
  id: row.id,
  name: row.name,
  visibility: visibilityOf(row.visibility),
  mine: row.created_by === me,
  updatedAt: row.updated_at,
});

async function dashboardOf(
  supabase: Server,
  row: SummaryRow & { brand_id: string; filters: unknown; widgets: unknown },
  me: string,
): Promise<Dashboard> {
  const summary = summaryOf(row, me);
  return {
    ...summary,
    brandId: row.brand_id,
    filters: readFilters(row.filters),
    widgets: readWidgets(row.widgets),
    canEdit: summary.mine || (summary.visibility === 'team' && (await isManager(supabase))),
  };
}

/** What the page opens on: the brand's dashboards, and the one to show. */
export interface OpenDashboards {
  list: DashboardSummary[];
  dashboard: Dashboard | null;
}

/**
 * The brand's dashboards with the one to open, `asked` when it is among them,
 * else the most recently changed: one read, where the list and then the
 * dashboard took two, one after the other. Throws when the read fails, so the
 * page can say so rather than "no dashboards yet".
 */
export async function openDashboards(brandId: string, asked = ''): Promise<OpenDashboards> {
  if (!id.safeParse(brandId).success) return { list: [], dashboard: null };
  const supabase = await createClient();
  const me = await userId(supabase);
  if (!me) return { list: [], dashboard: null };
  const { data, error } = await supabase
    .from('dashboards')
    .select('id, brand_id, name, visibility, filters, widgets, created_by, updated_at')
    .eq('brand_id', brandId)
    .order('updated_at', { ascending: false })
    .limit(LISTED);
  if (error) throw new Error(`Failed to open dashboards: ${error.message}`);
  const rows = data ?? [];
  const open = rows.find((row) => row.id === asked) ?? rows[0];
  return {
    list: rows.map((row) => summaryOf(row, me)),
    dashboard: open ? await dashboardOf(supabase, open, me) : null,
  };
}

/** The brand's dashboards the person can see, most recently changed first. */
export async function listDashboards(brandId: string): Promise<DashboardSummary[]> {
  if (!id.safeParse(brandId).success) return [];
  const supabase = await createClient();
  const me = await userId(supabase);
  if (!me) return [];
  const { data, error } = await supabase
    .from('dashboards')
    .select('id, name, visibility, created_by, updated_at')
    .eq('brand_id', brandId)
    .order('updated_at', { ascending: false })
    .limit(LISTED);
  if (error) {
    console.error('Failed to list dashboards:', error.message);
    return [];
  }
  return (data ?? []).map((row) => summaryOf(row, me));
}

/** One dashboard, or null when it isn't there or the person can't see it. */
export async function getDashboard(dashboardId: string): Promise<Dashboard | null> {
  if (!id.safeParse(dashboardId).success) return null;
  const supabase = await createClient();
  const me = await userId(supabase);
  if (!me) return null;
  const { data: row, error } = await supabase
    .from('dashboards')
    .select('id, brand_id, name, visibility, filters, widgets, created_by, updated_at')
    .eq('id', dashboardId)
    .maybeSingle();
  if (error) {
    console.error('Failed to read a dashboard:', error.message);
    return null;
  }
  if (!row) return null;
  return dashboardOf(supabase, row, me);
}

export type CreateDashboardResult =
  | { ok: true; id: string }
  | { ok: false; error: DashboardFailure };

/**
 * A new private dashboard on the brand, empty or laid out from one of the
 * templates. At most MAX_DASHBOARDS_PER_BRAND that the person sees.
 */
export async function createDashboard(
  brandId: string,
  name: string,
  template: DashboardTemplate | null = null,
): Promise<CreateDashboardResult> {
  await assertWritable();
  const parsedName = dashboardNameSchema.safeParse(name);
  if (
    !id.safeParse(brandId).success ||
    !parsedName.success ||
    (template !== null && !DASHBOARD_TEMPLATES.includes(template))
  )
    return { ok: false, error: 'invalid' };
  await assertWritable({ brandId });
  const supabase = await createClient();
  const me = await userId(supabase);
  if (!me) return { ok: false, error: 'forbidden' };
  // Read through RLS: another workspace's brand isn't found.
  const { data: brand, error: brandError } = await supabase
    .from('brands')
    .select('id, organization_id')
    .eq('id', brandId)
    .maybeSingle();
  if (brandError) {
    console.error('Failed to read the brand for a dashboard:', brandError.message);
    return { ok: false, error: 'failed' };
  }
  if (!brand) return { ok: false, error: 'forbidden' };
  const { count, error: countError } = await supabase
    .from('dashboards')
    .select('id', { count: 'exact', head: true })
    .eq('brand_id', brandId);
  if (countError) {
    console.error('Failed to count dashboards:', countError.message);
    return { ok: false, error: 'failed' };
  }
  if ((count ?? 0) >= MAX_DASHBOARDS_PER_BRAND) return { ok: false, error: 'limit' };
  const { data, error } = await supabase
    .from('dashboards')
    .insert({
      organization_id: brand.organization_id,
      brand_id: brandId,
      name: parsedName.data,
      visibility: 'private',
      filters: {},
      widgets: template ? templateWidgets(template) : [],
      created_by: me,
      updated_by: me,
    })
    .select('id')
    .single();
  if (error) {
    console.error('Failed to create a dashboard:', error.message);
    return { ok: false, error: error.code === '42501' ? 'forbidden' : 'failed' };
  }
  return { ok: true, id: data.id };
}

export type SaveDashboardResult =
  | { ok: true; updatedAt: string }
  | { ok: false; error: DashboardFailure };

/**
 * Saves the editor's draft over the dashboard, when it is still the version
 * the person opened (`expectedUpdatedAt`): a change someone else saved in
 * between comes back as `conflict` rather than being overwritten.
 */
export async function saveDashboard(
  dashboardId: string,
  draft: DashboardDraft,
  expectedUpdatedAt: string,
): Promise<SaveDashboardResult> {
  await assertWritable();
  const parsed = dashboardDraftSchema.safeParse(draft);
  if (!id.safeParse(dashboardId).success || !parsed.success || !expectedUpdatedAt)
    return { ok: false, error: 'invalid' };
  const current = await getDashboard(dashboardId);
  if (!current || !current.canEdit) return { ok: false, error: 'forbidden' };
  if (parsed.data.visibility !== current.visibility && !current.mine)
    return { ok: false, error: 'forbidden' };
  await assertWritable({ brandId: current.brandId });
  const supabase = await createClient();
  const me = await userId(supabase);
  const { data, error } = await supabase
    .from('dashboards')
    .update({
      name: parsed.data.name,
      visibility: parsed.data.visibility,
      filters: parsed.data.filters,
      widgets: parsed.data.widgets,
      updated_by: me,
      updated_at: new Date().toISOString(),
    })
    .eq('id', dashboardId)
    .eq('updated_at', expectedUpdatedAt)
    .select('updated_at');
  if (error) {
    console.error('Failed to save a dashboard:', error.message);
    return { ok: false, error: error.code === '42501' ? 'forbidden' : 'failed' };
  }
  const saved = data?.[0];
  // RLS filters a write it refuses to nothing; so does a stale version.
  if (!saved) return { ok: false, error: 'conflict' };
  return { ok: true, updatedAt: saved.updated_at };
}

export type DeleteDashboardResult = { ok: true } | { ok: false; error: DashboardFailure };

/** Deletes the dashboard and its share links; for its creator, or a manager on a team one. */
export async function deleteDashboard(dashboardId: string): Promise<DeleteDashboardResult> {
  await assertWritable();
  if (!id.safeParse(dashboardId).success) return { ok: false, error: 'invalid' };
  const current = await getDashboard(dashboardId);
  if (!current || !current.canEdit) return { ok: false, error: 'forbidden' };
  await assertWritable({ brandId: current.brandId });
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('dashboards')
    .delete()
    .eq('id', dashboardId)
    .select('id');
  if (error) {
    console.error('Failed to delete a dashboard:', error.message);
    return { ok: false, error: 'failed' };
  }
  return data?.length ? { ok: true } : { ok: false, error: 'forbidden' };
}
