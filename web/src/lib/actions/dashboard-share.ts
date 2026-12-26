'use server';

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { isManager } from '@/lib/session-role';
import { assertWritable } from '@/lib/subscription-guard';
import { hashShareToken, newShareToken } from '@/lib/reports/share-link';
import { isShareLinkDays, shareLinkExpiry } from '@/lib/reports/share-link-days';
import {
  SHARE_DASHBOARD_PATH,
  datePolicySchema,
  readDatePolicy,
  type DatePolicy,
} from '@/lib/dashboards/share-policy';
import { pitchShareLinkExpiry } from '@/lib/pitch-usage';
import { logShareLink } from '@/lib/activity-log/connections';
import { sessionActorId } from '@/lib/activity-log/record';

/**
 * Custom dashboards' public links (#3643, 00665), made and turned off by an
 * Admin or a Manager, as report links are (report-share.ts). The table has
 * no policies: every read and write here goes through the service role,
 * after the person's own read of the dashboard (RLS: one they can't see
 * isn't found) and their brand access, and every query is held to that
 * dashboard's id, never to one the browser names alone.
 */

export interface DashboardShareLink {
  id: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  policy: DatePolicy;
  allowCsv: boolean;
}

type Server = Awaited<ReturnType<typeof createClient>>;

const id = z.guid();

/** The dashboard, when the signed-in person is a manager who sees it and its brand; null otherwise. */
async function managedDashboard(
  supabase: Server,
  dashboardId: string,
): Promise<{ id: string; brandId: string; name: string | null } | null> {
  if (!id.safeParse(dashboardId).success || !(await isManager(supabase))) return null;
  const { data: row, error } = await supabase
    .from('dashboards')
    .select('id, brand_id, name')
    .eq('id', dashboardId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) return null;
  const { data: allowed, error: accessError } = await supabase.rpc('can_access_brand', {
    p_brand_id: row.brand_id,
  });
  if (accessError) throw new Error(accessError.message);
  if (allowed !== true) return null;
  return {
    id: row.id as string,
    brandId: row.brand_id as string,
    name: row.name as string | null,
  };
}

const admin = async () => (await import('@/lib/supabase/admin')).supabaseAdmin;

const toLink = (row: {
  id: string;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
  date_policy: unknown;
  allow_csv: boolean;
}): DashboardShareLink => ({
  id: row.id,
  createdAt: row.created_at,
  expiresAt: row.expires_at,
  revokedAt: row.revoked_at ?? null,
  policy: readDatePolicy(row.date_policy),
  allowCsv: row.allow_csv === true,
});

const LINK_COLUMNS = 'id, created_at, expires_at, revoked_at, date_policy, allow_csv';

/** A dashboard's links, newest first, without their tokens; empty for one the person can't manage. */
export async function getDashboardShareLinks(dashboardId: string): Promise<DashboardShareLink[]> {
  const supabase = await createClient();
  const dashboard = await managedDashboard(supabase, dashboardId);
  if (!dashboard) return [];
  const { data, error } = await (await admin())
    .from('dashboard_share_links')
    .select(LINK_COLUMNS)
    .eq('dashboard_id', dashboard.id)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return (data ?? []).map(toLink);
}

export type CreateDashboardShareLinkResult =
  | { ok: true; path: string; link: DashboardShareLink }
  | { ok: false; failure: 'notAllowed' | 'invalid' };

/**
 * A new link to the dashboard for `days` days, with the date ranges its
 * viewer may pick and whether they may download a widget's CSV. Its
 * address (`path`, under the app's origin) is returned this once: only the
 * token's hash is kept.
 */
export async function createDashboardShareLink(
  dashboardId: string,
  options: { days: number; policy: DatePolicy; allowCsv: boolean },
): Promise<CreateDashboardShareLinkResult> {
  await assertWritable();
  const days = options?.days;
  const allowCsv = options?.allowCsv;
  const policy = datePolicySchema.safeParse(options?.policy);
  if (!isShareLinkDays(days) || !policy.success || typeof allowCsv !== 'boolean')
    return { ok: false, failure: 'invalid' };
  const supabase = await createClient();
  const dashboard = await managedDashboard(supabase, dashboardId);
  if (!dashboard) return { ok: false, failure: 'notAllowed' };
  await assertWritable({ brandId: dashboard.brandId });
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const token = newShareToken();
  const now = new Date();
  // A pitch project's link ends no later than the pitch is deleted (00677).
  const expiresAt = await pitchShareLinkExpiry(
    supabase,
    dashboard.brandId,
    shareLinkExpiry(days, now),
  );
  const { data, error } = await (
    await admin()
  )
    .from('dashboard_share_links')
    .insert({
      dashboard_id: dashboard.id,
      token_hash: hashShareToken(token),
      date_policy: policy.data,
      allow_csv: allowCsv,
      created_by: user?.id ?? null,
      created_at: now.toISOString(),
      expires_at: expiresAt.toISOString(),
    })
    .select(LINK_COLUMNS)
    .single();
  if (error) throw new Error(error.message);
  await logShareLink('created', {
    id: data.id,
    brandId: dashboard.brandId,
    actorId: user?.id ?? null,
    kind: 'dashboard',
    title: dashboard.name,
    days,
    csv: allowCsv,
  });
  return { ok: true, path: `${SHARE_DASHBOARD_PATH}/${token}`, link: toLink(data) };
}

/** Turns a link off for good; false for one not found on a dashboard the person manages. */
export async function revokeDashboardShareLink(
  dashboardId: string,
  linkId: string,
): Promise<boolean> {
  await assertWritable();
  if (!id.safeParse(linkId).success) return false;
  const supabase = await createClient();
  const dashboard = await managedDashboard(supabase, dashboardId);
  if (!dashboard) return false;
  await assertWritable({ brandId: dashboard.brandId });
  const { data, error } = await (await admin())
    .from('dashboard_share_links')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', linkId)
    .eq('dashboard_id', dashboard.id)
    .is('revoked_at', null)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) return false;
  await logShareLink('revoked', {
    id: linkId,
    brandId: dashboard.brandId,
    actorId: await sessionActorId(supabase),
    kind: 'dashboard',
    title: dashboard.name,
  });
  return true;
}
