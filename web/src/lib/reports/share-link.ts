import { createHash, randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Report, ReportPayload } from '@/lib/actions/reports';
import { REPORT_COMMENT_COLUMNS, reportCommentOf } from '@/lib/reports/comment';

/**
 * Report share links (00599): a read-only link to one saved report, for a
 * client or a board, that expires and an Admin or a Manager can turn off.
 * The token is 24 random bytes, shown once in the link; only its SHA-256 is
 * kept. Anyone with the link reads that report and nothing else.
 */

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{32}$/;

export function newShareToken(): string {
  return randomBytes(24).toString('base64url');
}

export function hashShareToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Whether `token` is shaped like one we make: anything else is never looked up. */
export function isShareToken(token: string): boolean {
  return TOKEN_SHAPE.test(token);
}

/** A shared report, with the workspace whose look (white label) it opens in. */
export interface SharedReport {
  report: Report;
  organizationId: string;
}

/**
 * The report a share link opens, read with the service role: null for a
 * token not shaped like ours, one we don't know, one turned off or one past
 * its date, and for a report or brand no longer there. Three plain reads,
 * each held to the id the one before gave.
 */
export async function readSharedReport(
  token: string,
  { db, now = new Date() }: { db?: SupabaseClient; now?: Date } = {},
): Promise<SharedReport | null> {
  if (!isShareToken(token)) return null;
  const client = db ?? (await import('@/lib/supabase/admin')).supabaseAdmin;

  const { data: link, error: linkError } = await client
    .from('report_share_links')
    .select('report_id, expires_at, revoked_at')
    .eq('token_hash', hashShareToken(token))
    .maybeSingle();
  if (linkError) throw new Error(`Could not read the share link: ${linkError.message}`);
  if (!link || link.revoked_at || Date.parse(link.expires_at) <= now.getTime()) return null;

  const { data: row, error: reportError } = await client
    .from('reports')
    .select(
      `id, brand_id, title, template, date_from, date_to, payload, created_at, ${REPORT_COMMENT_COLUMNS}`,
    )
    .eq('id', link.report_id)
    .maybeSingle();
  if (reportError) throw new Error(`Could not read the shared report: ${reportError.message}`);
  if (!row) return null;

  const { data: brand, error: brandError } = await client
    .from('brands')
    .select('organization_id')
    .eq('id', row.brand_id)
    .maybeSingle();
  if (brandError)
    throw new Error(`Could not read the shared report's brand: ${brandError.message}`);
  if (!brand?.organization_id) return null;

  return {
    organizationId: brand.organization_id as string,
    report: {
      id: row.id as string,
      brandId: row.brand_id as string,
      title: row.title as string,
      template: row.template as string,
      dateFrom: row.date_from as string,
      dateTo: row.date_to as string,
      createdAt: row.created_at as string,
      payload: row.payload as unknown as ReportPayload,
      comment: reportCommentOf(row),
    },
  };
}
