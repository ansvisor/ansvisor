'use server';

import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { assertWritable } from '@/lib/subscription-guard';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { getMinimumPlanForFeature, hasFeature, type PlanId } from '@/config/plans';
import { BROWSER_API_BASE_URL, getPublicApiBaseUrl } from '@/config/api';
import { sessionActorId } from '@/lib/activity-log/record';
import { logAfterAnswer, logExport } from '@/lib/activity-log/usage';
import { FUNNEL_STAGES } from '@/lib/funnel-stages';
import {
  EXPORT_BYTES_PER_ANSWER,
  EXPORT_FORMATS,
  EXPORT_LAYOUTS,
  EXPORT_LIST_DAYS,
  EXPORT_MAX_OPEN,
  EXPORT_MAX_PER_DAY,
  daysBetween,
  rangeProblem,
  type AnswerExport,
  type AnswerExportFormat,
  type AnswerExportLayout,
  type AnswerExportStatus,
  type RangeProblem,
} from '@/lib/answer-export';

/**
 * Visibility › Export › All answers (00633, scale plan PR 9): start an
 * export of every answer of a range, list the brand's exports, cancel one
 * waiting, start a failed or expired one again, and the download link of a
 * ready one. The API's worker writes the file (server/src/lib/
 * answer-export-worker.js) and signs nothing: the link is signed here, for
 * ten minutes, once the person's own client has read the export (its brand's
 * read policy), with the secret the API checks (CRON_SECRET).
 *
 * The brand and the export are read with the person's own client, so a
 * brand or export they can't reach reads as not found; what the service role
 * writes after that is limited to the brand's own organization.
 */

export type AnswerExportFailure =
  | { ok: false; failure: 'failed' | 'not_found' | 'busy' | 'daily' }
  | { ok: false; failure: 'range'; problem: RangeProblem }
  | { ok: false; failure: 'locked'; requiredPlan: PlanId };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const startSchema = z.object({
  dayFrom: z.string().regex(DAY),
  dayTo: z.string().regex(DAY),
  format: z.enum(EXPORT_FORMATS),
  layout: z.enum(EXPORT_LAYOUTS).default('single'),
  filters: z
    .object({
      model: z.string().min(1).max(200).optional(),
      region: z.string().min(1).max(200).optional(),
      topicId: z.guid().optional(),
      stage: z.enum(FUNNEL_STAGES).optional(),
    })
    .default({}),
});

export type StartAnswerExportInput = z.input<typeof startSchema>;

interface Row {
  id: string;
  organization_id: string;
  brand_id: string;
  requested_by: string | null;
  status: AnswerExportStatus;
  format: AnswerExportFormat;
  layout: AnswerExportLayout;
  day_from: string;
  day_to: string;
  days_done: number;
  days_total: number;
  row_count: number;
  byte_size: number;
  error: string | null;
  created_at: string;
  ready_at: string | null;
  expires_at: string | null;
}

const COLUMNS =
  'id, organization_id, brand_id, requested_by, status, format, layout, day_from, day_to, days_done, days_total, row_count, byte_size, error, created_at, ready_at, expires_at';

type Client = Awaited<ReturnType<typeof createClient>>;

/** The signed-in person and the brand, read with their own client; null when they can't reach it. */
async function readerOf(
  brandId: string,
): Promise<{ supabase: Client; userId: string; organizationId: string } | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: brand, error } = await supabase
    .from('brands')
    .select('id, organization_id')
    .eq('id', brandId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!brand?.organization_id) return null;
  return { supabase, userId: user.id, organizationId: brand.organization_id as string };
}

/** An export, read with the person's own client (its brand's read policy). */
async function readExport(id: string): Promise<{ supabase: Client; row: Row } | null> {
  if (!z.guid().safeParse(id).success) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('answer_exports')
    .select(COLUMNS)
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? { supabase, row: data as Row } : null;
}

async function locked(organizationId: string): Promise<AnswerExportFailure | null> {
  if (hasFeature(await getOrgPlan(organizationId), 'answer_export')) return null;
  return {
    ok: false,
    failure: 'locked',
    requiredPlan: getMinimumPlanForFeature('answer_export'),
  };
}

/** The workspace's room for one more: none while EXPORT_MAX_OPEN wait, or the day's are used. */
async function roomFor(organizationId: string): Promise<AnswerExportFailure | null> {
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const [open, today] = await Promise.all([
    supabaseAdmin
      .from('answer_exports')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', organizationId)
      .in('status', ['queued', 'running']),
    supabaseAdmin
      .from('answer_exports')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', organizationId)
      .gte('created_at', since),
  ]);
  if (open.error) throw new Error(open.error.message);
  if (today.error) throw new Error(today.error.message);
  if ((open.count ?? 0) >= EXPORT_MAX_OPEN) return { ok: false, failure: 'busy' };
  if ((today.count ?? 0) >= EXPORT_MAX_PER_DAY) return { ok: false, failure: 'daily' };
  return null;
}

/** The workspace's people's names, by id (only its own). */
async function namesOf(organizationId: string, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id, full_name')
    .eq('organization_id', organizationId)
    .in('id', ids);
  if (error) throw new Error(error.message);
  return new Map(
    ((data ?? []) as { id: string; full_name: string | null }[])
      .filter((p) => p.full_name?.trim())
      .map((p) => [p.id, p.full_name!.trim()]),
  );
}

function toExport(row: Row, names: Map<string, string>, ahead: number): AnswerExport {
  return {
    id: row.id,
    status: row.status,
    format: row.format,
    layout: row.layout === 'daily' ? 'daily' : 'single',
    dayFrom: row.day_from,
    dayTo: row.day_to,
    daysDone: row.days_done,
    daysTotal: row.days_total,
    rowCount: Number(row.row_count) || 0,
    byteSize: Number(row.byte_size) || 0,
    error: row.error,
    createdAt: row.created_at,
    readyAt: row.ready_at,
    expiresAt: row.expires_at,
    requestedBy: (row.requested_by && names.get(row.requested_by)) || null,
    ahead,
  };
}

/**
 * Start an export of the brand's answers in a range, with the page's
 * filters. Gated: a write that runs on the API.
 */
export async function startAnswerExport(
  brandId: string,
  input: StartAnswerExportInput,
): Promise<{ ok: true; export: AnswerExport } | AnswerExportFailure> {
  await assertWritable({ brandId });
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) return { ok: false, failure: 'range', problem: 'empty' };
  const { dayFrom, dayTo, format, layout, filters } = parsed.data;
  const problem = rangeProblem({ dayFrom, dayTo });
  if (problem) return { ok: false, failure: 'range', problem };

  const reader = await readerOf(brandId);
  if (!reader) return { ok: false, failure: 'not_found' };
  const refusal = (await locked(reader.organizationId)) ?? (await roomFor(reader.organizationId));
  if (refusal) return refusal;

  const { data, error } = await supabaseAdmin
    .from('answer_exports')
    .insert({
      organization_id: reader.organizationId,
      brand_id: brandId,
      requested_by: reader.userId,
      day_from: dayFrom,
      day_to: dayTo,
      format,
      layout,
      filters,
    })
    .select(COLUMNS)
    .single();
  if (error) throw new Error(error.message);
  const names = await namesOf(reader.organizationId, [reader.userId]);
  return { ok: true, export: toExport(data as Row, names, 0) };
}

/** The brand's exports of the last EXPORT_LIST_DAYS days, newest first. */
export async function listAnswerExports(
  brandId: string,
): Promise<{ ok: true; exports: AnswerExport[] } | AnswerExportFailure> {
  const reader = await readerOf(brandId);
  if (!reader) return { ok: false, failure: 'not_found' };
  const since = new Date(Date.now() - EXPORT_LIST_DAYS * 86_400_000).toISOString();
  const { data, error } = await reader.supabase
    .from('answer_exports')
    .select(COLUMNS)
    .eq('brand_id', brandId)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as Row[];

  // A queued export's place: the open exports of every workspace before it
  // (the API takes them oldest first). Only their times are read.
  const queued = rows.filter((r) => r.status === 'queued');
  let openTimes: string[] = [];
  if (queued.length > 0) {
    const { data: open, error: openError } = await supabaseAdmin
      .from('answer_exports')
      .select('created_at')
      .in('status', ['queued', 'running'])
      .order('created_at', { ascending: true })
      .limit(500);
    if (openError) throw new Error(openError.message);
    openTimes = ((open ?? []) as { created_at: string }[]).map((r) => r.created_at);
  }
  const names = await namesOf(reader.organizationId, [
    ...new Set(rows.map((r) => r.requested_by).filter((id): id is string => !!id)),
  ]);
  return {
    ok: true,
    exports: rows.map((row) =>
      toExport(
        row,
        names,
        row.status === 'queued' ? openTimes.filter((t) => t < row.created_at).length : 0,
      ),
    ),
  };
}

/** Cancel an export still waiting in the queue. */
export async function cancelAnswerExport(id: string): Promise<{ ok: true } | AnswerExportFailure> {
  await assertWritable();
  const found = await readExport(id);
  if (!found) return { ok: false, failure: 'not_found' };
  if (found.row.status !== 'queued') return { ok: false, failure: 'failed' };
  const { error } = await supabaseAdmin
    .from('answer_exports')
    .update({ status: 'cancelled' })
    .eq('id', found.row.id)
    .eq('organization_id', found.row.organization_id)
    .eq('status', 'queued');
  if (error) throw new Error(error.message);
  return { ok: true };
}

/**
 * Start a failed export again from the day it stopped in, or an expired one
 * from the start (its file was removed).
 */
export async function retryAnswerExport(id: string): Promise<{ ok: true } | AnswerExportFailure> {
  await assertWritable();
  const found = await readExport(id);
  if (!found) return { ok: false, failure: 'not_found' };
  const { row } = found;
  if (row.status !== 'failed' && row.status !== 'expired') return { ok: false, failure: 'failed' };
  const refusal = (await locked(row.organization_id)) ?? (await roomFor(row.organization_id));
  if (refusal) return refusal;
  const again =
    row.status === 'expired'
      ? { days_done: 0, row_count: 0, byte_size: 0, ready_at: null, expires_at: null }
      : {};
  const { error } = await supabaseAdmin
    .from('answer_exports')
    .update({ status: 'queued', error: null, heartbeat_at: null, ...again })
    .eq('id', row.id)
    .eq('organization_id', row.organization_id)
    .eq('status', row.status);
  if (error) throw new Error(error.message);
  return { ok: true };
}

/** How long a download link is good for (the API's DOWNLOAD_LINK_SECONDS). */
const LINK_SECONDS = 10 * 60;

/**
 * A ready export's download link: the API's own address (a file of a
 * gigabyte goes straight from it, not through this app), signed for ten
 * minutes. Read-only: a workspace whose plan ended may still take its files.
 */
export async function answerExportDownloadUrl(
  id: string,
): Promise<{ ok: true; url: string } | AnswerExportFailure> {
  const found = await readExport(id);
  if (!found) return { ok: false, failure: 'not_found' };
  const { row } = found;
  if (row.status !== 'ready' || !row.expires_at || Date.parse(row.expires_at) < Date.now()) {
    return { ok: false, failure: 'not_found' };
  }
  const secret = process.env.CRON_SECRET;
  if (!secret) return { ok: false, failure: 'failed' };
  const expires = Math.floor(Date.now() / 1000) + LINK_SECONDS;
  const signature = createHmac('sha256', secret)
    .update(`answer-export:${row.id}:${expires}`)
    .digest('hex');
  logAfterAnswer(async () => {
    const userId = await sessionActorId(found.supabase);
    if (!userId) return;
    await logExport({
      organizationId: row.organization_id,
      brandId: row.brand_id,
      userId,
      kind: 'answers',
      format: row.format,
      rows: Number(row.row_count) || 0,
    });
  });
  const base = getPublicApiBaseUrl() || BROWSER_API_BASE_URL;
  const params = new URLSearchParams({ expires: String(expires), signature });
  return { ok: true, url: `${base}/api/answer-exports/${row.id}/download?${params}` };
}

/**
 * About how many answers, and how big, an export of the range would be:
 * the planner's count (cheap, no scan), shown with a "~".
 */
export async function estimateAnswerExport(
  brandId: string,
  range: { dayFrom: string; dayTo: string },
): Promise<{ ok: true; answers: number; bytes: number } | AnswerExportFailure> {
  if (rangeProblem(range) || !Number.isFinite(daysBetween(range.dayFrom, range.dayTo))) {
    return { ok: false, failure: 'range', problem: rangeProblem(range) ?? 'empty' };
  }
  const reader = await readerOf(brandId);
  if (!reader) return { ok: false, failure: 'not_found' };
  const end = new Date(Date.parse(`${range.dayTo}T00:00:00Z`) + 86_400_000).toISOString();
  const { count, error } = await reader.supabase
    .from('prompt_results')
    .select('id', { count: 'planned', head: true })
    .eq('brand_id', brandId)
    .neq('platform', 'chatgpt-shopping')
    .gte('created_at', `${range.dayFrom}T00:00:00.000Z`)
    .lt('created_at', end);
  if (error) throw new Error(error.message);
  const answers = Math.max(0, count ?? 0);
  return { ok: true, answers, bytes: answers * EXPORT_BYTES_PER_ANSWER };
}
