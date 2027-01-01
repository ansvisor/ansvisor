'use server';

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { readMemberEmails } from '@/lib/member-emails';
import { logAfterAnswer, logExport } from '@/lib/activity-log/usage';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { getMinimumPlanForFeature, hasFeature, type PlanId } from '@/config/plans';
import {
  ACTIVITY_AREAS,
  ACTIVITY_CSV_MAX_ROWS,
  ACTIVITY_PAGE_SIZE,
  isActivityAction,
  isActivityArea,
  type ActivityAction,
  type ActivityTargetType,
} from '@/lib/activity-log/actions';

/**
 * Settings › Activity log (00602): the workspace's changes, newest first,
 * for its Admins on a plan with the log (Enterprise, the agency plans and
 * self-host). Reads only: the rows are written by lib/activity-log/record.ts.
 *
 * The rows are read with the person's own client, whose policy lets an
 * Admin read their workspace's and nothing else; the names beside them come
 * from the same workspace only.
 */

export type ActivityLogFailure = 'failed' | 'forbidden';

export interface ActivityLogEntry {
  id: string;
  createdAt: string;
  action: ActivityAction;
  /** Who made the change: their name now, or null once they left or were deleted. */
  actorId: string | null;
  actorName: string | null;
  /** Where they were (00842); null when it isn't known, or past its 90 days. */
  ipAddress: string | null;
  brandId: string | null;
  /** The brand's name now, else the one logged with the change (a deleted brand). */
  brandName: string | null;
  targetType: ActivityTargetType | null;
  targetId: string | null;
  /** A member's name now, for a change to a member who is still here. */
  targetName: string | null;
  details: Record<string, unknown>;
}

export interface ActivityLogPerson {
  id: string;
  name: string;
}

export type ActivityLogRead =
  | {
      ok: true;
      entries: ActivityLogEntry[];
      total: number;
      page: number;
      pageSize: number;
      /** The workspace's people, for the filter by person. */
      people: ActivityLogPerson[];
    }
  | { ok: false; failure: ActivityLogFailure }
  | { ok: false; failure: 'locked'; requiredPlan: PlanId };

export type ActivityLogExport =
  | { ok: true; entries: ActivityLogEntry[]; truncated: boolean }
  | { ok: false; failure: ActivityLogFailure }
  | { ok: false; failure: 'locked'; requiredPlan: PlanId };

const filtersSchema = z.object({
  actorId: z.guid().nullable().default(null),
  /** An area (team, brand, prompt, cms) or one action. */
  type: z
    .string()
    .refine((value) => isActivityArea(value) || isActivityAction(value))
    .nullable()
    .default(null),
  /** From this moment (the start of the first day picked, in the person's time). */
  from: z.iso.datetime({ offset: true }).nullable().default(null),
  /** Up to, not including, this moment (the start of the day after the last picked). */
  to: z.iso.datetime({ offset: true }).nullable().default(null),
});

export type ActivityLogFilters = z.input<typeof filtersSchema>;

const pageSchema = z.number().int().min(0).max(10_000);

const COLUMNS =
  'id, created_at, action, actor_id, brand_id, target_type, target_id, details, ip_address';

interface Row {
  id: string;
  created_at: string;
  action: string;
  actor_id: string | null;
  brand_id: string | null;
  target_type: string | null;
  target_id: string | null;
  details: unknown;
  ip_address: unknown;
}

/** The person reading, if they are an Admin of a workspace whose plan has the log. */
async function adminReader(): Promise<
  | {
      ok: true;
      supabase: Awaited<ReturnType<typeof createClient>>;
      organizationId: string;
      userId: string;
    }
  | { ok: false; failure: ActivityLogFailure }
  | { ok: false; failure: 'locked'; requiredPlan: PlanId }
> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, failure: 'failed' };
  const { data: profile } = await supabase
    .from('profiles')
    .select('organization_id, role')
    .eq('id', user.id)
    .maybeSingle();
  if (!profile?.organization_id) return { ok: false, failure: 'failed' };
  if (profile.role !== 'admin') return { ok: false, failure: 'forbidden' };
  if (!hasFeature(await getOrgPlan(profile.organization_id), 'audit_log')) {
    return { ok: false, failure: 'locked', requiredPlan: getMinimumPlanForFeature('audit_log') };
  }
  return { ok: true, supabase, organizationId: profile.organization_id, userId: user.id };
}

/** The rows a filter picks, newest first, as a query still to be ranged. */
function filtered(
  supabase: Awaited<ReturnType<typeof createClient>>,
  organizationId: string,
  filters: z.output<typeof filtersSchema>,
  withCount: boolean,
) {
  let query = supabase
    .from('workspace_activity_log')
    .select(COLUMNS, withCount ? { count: 'exact' } : undefined)
    .eq('organization_id', organizationId);
  if (filters.actorId) query = query.eq('actor_id', filters.actorId);
  if (filters.type && isActivityArea(filters.type)) {
    query = query.in('action', [...ACTIVITY_AREAS[filters.type]]);
  } else if (filters.type) {
    query = query.eq('action', filters.type);
  }
  if (filters.from) query = query.gte('created_at', filters.from);
  if (filters.to) query = query.lt('created_at', filters.to);
  return query.order('created_at', { ascending: false }).order('id', { ascending: false });
}

/** The workspace's people, by id: their name, else their e-mail. */
async function readPeople(organizationId: string): Promise<Map<string, string>> {
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id, full_name')
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as { id: string; full_name: string | null }[];
  const unnamed = rows.filter((p) => !p.full_name?.trim()).map((p) => p.id);
  const emails = unnamed.length > 0 ? await readMemberEmails(unnamed) : new Map<string, string>();
  return new Map(rows.map((p) => [p.id, p.full_name?.trim() || emails.get(p.id) || '']));
}

/** The workspace's brands' names, by id. */
async function readBrandNames(
  supabase: Awaited<ReturnType<typeof createClient>>,
  organizationId: string,
  ids: string[],
): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await supabase
    .from('brands')
    .select('id, name')
    .eq('organization_id', organizationId)
    .in('id', ids);
  if (error) throw new Error(error.message);
  return new Map((data ?? []).map((b) => [b.id as string, b.name as string]));
}

/** The rows as the page shows them, with names from the workspace. */
async function entriesOf(
  supabase: Awaited<ReturnType<typeof createClient>>,
  organizationId: string,
  rows: Row[],
  people: Map<string, string>,
): Promise<ActivityLogEntry[]> {
  const brandIds = [...new Set(rows.map((r) => r.brand_id).filter((id): id is string => !!id))];
  const brands = await readBrandNames(supabase, organizationId, brandIds);
  return rows
    .filter((row) => isActivityAction(row.action))
    .map((row) => {
      const details =
        row.details && typeof row.details === 'object' && !Array.isArray(row.details)
          ? (row.details as Record<string, unknown>)
          : {};
      // A deleted brand's own rows kept its name; a key's or a role's name isn't a brand.
      const loggedName =
        row.action.startsWith('brand.') && typeof details.name === 'string' ? details.name : null;
      return {
        id: row.id,
        createdAt: row.created_at,
        action: row.action as ActivityAction,
        actorId: row.actor_id,
        actorName: (row.actor_id && people.get(row.actor_id)) || null,
        ipAddress: typeof row.ip_address === 'string' ? row.ip_address : null,
        brandId: row.brand_id,
        brandName: (row.brand_id && brands.get(row.brand_id)) || loggedName,
        targetType: row.target_type as ActivityTargetType | null,
        targetId: row.target_id,
        targetName:
          row.target_type === 'member' && row.target_id ? people.get(row.target_id) || null : null,
        details,
      };
    });
}

/** One page of the workspace's log, newest first, and its people for the filter. */
export async function getActivityLog(
  filters: ActivityLogFilters = {},
  page = 0,
): Promise<ActivityLogRead> {
  try {
    const reader = await adminReader();
    if (!reader.ok) return reader;
    const parsedFilters = filtersSchema.safeParse(filters);
    const parsedPage = pageSchema.safeParse(page);
    if (!parsedFilters.success || !parsedPage.success) return { ok: false, failure: 'failed' };
    const { supabase, organizationId } = reader;
    const start = parsedPage.data * ACTIVITY_PAGE_SIZE;
    const [read, people] = await Promise.all([
      filtered(supabase, organizationId, parsedFilters.data, true).range(
        start,
        start + ACTIVITY_PAGE_SIZE - 1,
      ),
      readPeople(organizationId),
    ]);
    if (read.error) {
      console.error('Activity log: could not read the log:', read.error.message);
      return { ok: false, failure: 'failed' };
    }
    return {
      ok: true,
      entries: await entriesOf(supabase, organizationId, (read.data ?? []) as Row[], people),
      total: read.count ?? 0,
      page: parsedPage.data,
      pageSize: ACTIVITY_PAGE_SIZE,
      people: [...people]
        .filter(([, name]) => name)
        .map(([id, name]) => ({ id, name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  } catch (err) {
    console.error('Activity log: could not read the log:', err);
    return { ok: false, failure: 'failed' };
  }
}

/**
 * The rows a filter picks for the CSV, newest first: at most
 * ACTIVITY_CSV_MAX_ROWS, and whether there were more.
 */
export async function exportActivityLog(
  filters: ActivityLogFilters = {},
): Promise<ActivityLogExport> {
  try {
    const reader = await adminReader();
    if (!reader.ok) return reader;
    const parsed = filtersSchema.safeParse(filters);
    if (!parsed.success) return { ok: false, failure: 'failed' };
    const { supabase, organizationId, userId } = reader;
    const rows: Row[] = [];
    // PostgREST answers at most 1,000 rows a request: read in pages.
    const BATCH = 1000;
    for (let start = 0; start <= ACTIVITY_CSV_MAX_ROWS; start += BATCH) {
      const { data, error } = await filtered(supabase, organizationId, parsed.data, false).range(
        start,
        Math.min(start + BATCH, ACTIVITY_CSV_MAX_ROWS + 1) - 1,
      );
      if (error) {
        console.error('Activity log: could not read the log for the CSV:', error.message);
        return { ok: false, failure: 'failed' };
      }
      rows.push(...((data ?? []) as Row[]));
      if ((data ?? []).length < BATCH) break;
    }
    const truncated = rows.length > ACTIVITY_CSV_MAX_ROWS;
    const people = await readPeople(organizationId);
    const entries = await entriesOf(
      supabase,
      organizationId,
      rows.slice(0, ACTIVITY_CSV_MAX_ROWS),
      people,
    );
    logAfterAnswer(() =>
      logExport({
        organizationId,
        brandId: null,
        userId,
        kind: 'activity_log',
        format: 'csv',
        rows: entries.length,
      }),
    );
    return { ok: true, entries, truncated };
  } catch (err) {
    console.error('Activity log: could not read the log for the CSV:', err);
    return { ok: false, failure: 'failed' };
  }
}
