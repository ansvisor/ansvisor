'use server';

import { createClient } from '@/lib/supabase/server';
import { isManager } from '@/lib/session-role';
import { assertWritable } from '@/lib/subscription-guard';
import { hashShareToken, newShareToken } from '@/lib/reports/share-link';
import { isShareLinkDays, shareLinkExpiry, SHARE_REPORT_PATH } from '@/lib/reports/share-link-days';
import { pitchShareLinkExpiry } from '@/lib/pitch-usage';
import { logShareLink } from '@/lib/activity-log/connections';
import { sessionActorId } from '@/lib/activity-log/record';

/**
 * Report share links (00599), made and turned off from a saved report's
 * page by an Admin or a Manager. The table has no policies: every read and
 * write here goes through the service role, after the person's own read of
 * the report (RLS: another workspace's report isn't found) and their brand
 * access, so a link is only ever made or turned off for a report they see.
 */

export interface ReportShareLink {
  id: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
}

type Server = Awaited<ReturnType<typeof createClient>>;

/** The report, when the signed-in person is a manager who can reach its brand; null otherwise. */
async function managedReport(
  supabase: Server,
  reportId: string,
): Promise<{ id: string; brandId: string; title: string | null } | null> {
  if (!reportId || !(await isManager(supabase))) return null;
  const { data: report, error } = await supabase
    .from('reports')
    .select('id, brand_id, title')
    .eq('id', reportId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!report) return null;
  const { data: allowed, error: accessError } = await supabase.rpc('can_access_brand', {
    p_brand_id: report.brand_id,
  });
  if (accessError) throw new Error(accessError.message);
  if (allowed !== true) return null;
  return {
    id: report.id as string,
    brandId: report.brand_id as string,
    title: report.title as string | null,
  };
}

const admin = async () => (await import('@/lib/supabase/admin')).supabaseAdmin;

/** A report's links, newest first, without their tokens; empty for one the person can't manage. */
export async function getReportShareLinks(reportId: string): Promise<ReportShareLink[]> {
  const supabase = await createClient();
  const report = await managedReport(supabase, reportId);
  if (!report) return [];
  const { data, error } = await (await admin())
    .from('report_share_links')
    .select('id, created_at, expires_at, revoked_at')
    .eq('report_id', report.id)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    id: row.id as string,
    createdAt: row.created_at as string,
    expiresAt: row.expires_at as string,
    revokedAt: (row.revoked_at as string | null) ?? null,
  }));
}

export type CreateReportShareLinkResult =
  | { ok: true; path: string; link: ReportShareLink }
  | { ok: false; failure: 'notAllowed' | 'invalid' };

/**
 * A new link to the report for `days` days. Its address (`path`, under the
 * app's origin) is returned this once: only the token's hash is kept.
 */
export async function createReportShareLink(
  reportId: string,
  days: number,
): Promise<CreateReportShareLinkResult> {
  await assertWritable();
  if (!isShareLinkDays(days)) return { ok: false, failure: 'invalid' };
  const supabase = await createClient();
  const report = await managedReport(supabase, reportId);
  if (!report) return { ok: false, failure: 'notAllowed' };
  await assertWritable({ brandId: report.brandId });
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const token = newShareToken();
  const now = new Date();
  // A pitch project's link ends no later than the pitch is deleted (00677).
  const expiresAt = await pitchShareLinkExpiry(
    supabase,
    report.brandId,
    shareLinkExpiry(days, now),
  );
  const { data, error } = await (
    await admin()
  )
    .from('report_share_links')
    .insert({
      report_id: report.id,
      token_hash: hashShareToken(token),
      created_by: user?.id ?? null,
      created_at: now.toISOString(),
      expires_at: expiresAt.toISOString(),
    })
    .select('id, created_at, expires_at, revoked_at')
    .single();
  if (error) throw new Error(error.message);
  await logShareLink('created', {
    id: data.id as string,
    brandId: report.brandId,
    actorId: user?.id ?? null,
    kind: 'report',
    title: report.title,
    days,
  });
  return {
    ok: true,
    path: `${SHARE_REPORT_PATH}/${token}`,
    link: {
      id: data.id as string,
      createdAt: data.created_at as string,
      expiresAt: data.expires_at as string,
      revokedAt: null,
    },
  };
}

/** Turns a link off for good; false for one not found on a report the person manages. */
export async function revokeReportShareLink(reportId: string, linkId: string): Promise<boolean> {
  await assertWritable();
  if (!linkId) return false;
  const supabase = await createClient();
  const report = await managedReport(supabase, reportId);
  if (!report) return false;
  await assertWritable({ brandId: report.brandId });
  const { data, error } = await (await admin())
    .from('report_share_links')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', linkId)
    .eq('report_id', report.id)
    .is('revoked_at', null)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) return false;
  await logShareLink('revoked', {
    id: linkId,
    brandId: report.brandId,
    actorId: await sessionActorId(supabase),
    kind: 'report',
    title: report.title,
  });
  return true;
}
