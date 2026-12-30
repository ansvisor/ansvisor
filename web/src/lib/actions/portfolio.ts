'use server';

import { readGaCurrency } from '@/lib/ga-currency';
import { dbClient } from '@/lib/supabase/scoped';
import { createClient } from '@/lib/supabase/server';
import { isManager } from '@/lib/session-role';
import { assertWritable } from '@/lib/subscription-guard';
import { OPEN_ACTION_STATUSES, type ActionStatus } from '@/lib/action-center/registry';
import { parseLostPrompts, summarizeLost } from '@/lib/lost-prompts';
import { computeAiVisibilityScore } from '@/lib/visibility-score';
import { getReportTemplate, type ReportTemplateId } from '@/lib/reports/templates';
import { setBrandActive } from '@/lib/actions/brand';
import { createReport } from '@/lib/actions/reports';
import {
  isBulkReportTemplate,
  normalizeClientGroup,
  revenueWindows,
  templatePeriod,
  weekWindows,
  type AiRevenue,
  type DayRange,
  type PortfolioBrand,
  type PortfolioBulkResult,
} from '@/lib/portfolio';

/**
 * Portfolio (development plan, item 06): each of the account's brands with
 * its own figures, read as the person (row-level security), so only the
 * brands they may see. Reads only; nothing is worked out anew:
 *
 * - visibility: the AI visibility score over a week of the daily rollups,
 *   as Visibility reads a 7-day range (ai_visibility_aggregates_daily);
 * - lost prompts: Lost this week's (visibility_lost_prompts), read from the
 *   view stored per brand after its rollups refresh (00595), so the page
 *   doesn't work each brand's week out on every open;
 * - open actions: new, in progress or on hold, as the Action Center counts;
 * - the latest report's date;
 * - AI revenue: what AI visits bought over the last four weeks and the four
 *   before, from Google Analytics' daily rows (ga_traffic_totals, as AI
 *   Traffic reads them), only for a brand with Analytics data.
 *
 * A brand whose figures can't be read is marked failed; the others show. AI
 * revenue is extra: if it can't be read, the row shows "—" there and the
 * rest of its figures.
 */

type Client = Awaited<ReturnType<typeof dbClient>>;

/** Brands read at once: each takes seven small reads, and three more with Analytics. */
const AT_ONCE = 4;

interface BrandRow {
  id: string;
  name: string;
  logo_url: string | null;
  is_active: boolean | null;
  is_demo: boolean | null;
  client_group: string | null;
  owner_id: string | null;
  brand_domains: { domain: string; is_primary: boolean | null }[] | null;
}

async function weekScore(supabase: Client, brandId: string, week: DayRange) {
  const { data, error } = await supabase.rpc('ai_visibility_aggregates_daily', {
    p_brand_id: brandId,
    p_day_from: week.dayFrom,
    p_day_to: week.dayTo,
  });
  if (error) throw new Error(error.message);
  const row = (data ?? {}) as {
    answers?: number;
    mention_answers?: number;
    citation_answers?: number;
    position_factor?: number | null;
  };
  return computeAiVisibilityScore({
    answers: Number(row.answers ?? 0),
    mentionAnswers: Number(row.mention_answers ?? 0),
    citationAnswers: Number(row.citation_answers ?? 0),
    positionFactor:
      row.position_factor === null || row.position_factor === undefined
        ? null
        : Number(row.position_factor),
  });
}

/** Distinct prompts lost this week; null with no function yet or no data. */
async function lostPrompts(supabase: Client, brandId: string): Promise<number | null> {
  const { data, error } = await supabase.rpc('visibility_lost_prompts', { p_brand_id: brandId });
  if (error?.code === 'PGRST202') return null;
  if (error) throw new Error(error.message);
  const lost = parseLostPrompts(data);
  return lost ? summarizeLost(lost.cells).prompts : null;
}

async function openActions(supabase: Client, brandId: string): Promise<number> {
  const { count, error } = await supabase
    .from('actions')
    .select('id', { count: 'exact', head: true })
    .eq('brand_id', brandId)
    .in('status', [...OPEN_ACTION_STATUSES] as ActionStatus[])
    .is('deleted_at', null);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

async function lastReport(supabase: Client, brandId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('reports')
    .select('created_at')
    .eq('brand_id', brandId)
    .order('created_at', { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message);
  return (data?.[0]?.created_at as string | undefined) ?? null;
}

/** Cents at most: summed floats can carry noise past them. */
const round2 = (value: number) => Math.round(value * 100) / 100;

async function windowRevenue(supabase: Client, brandId: string, window: DayRange) {
  const { data, error } = await supabase
    .rpc('ga_traffic_totals', {
      p_brand_id: brandId,
      p_since: window.dayFrom,
      p_until: window.dayTo,
    })
    .single();
  if (error) throw new Error(error.message);
  return Number((data as { ai_revenue?: number | null } | null)?.ai_revenue) || 0;
}

/**
 * AI revenue for the column; null without Analytics data, with no purchases
 * from AI in either window, or when it can't be read (logged).
 */
async function aiRevenue(
  supabase: Client,
  brandId: string,
  weeks: DayRange[],
): Promise<AiRevenue | null> {
  try {
    const { data: seen, error } = await supabase
      .from('ga_ai_traffic_stats')
      .select('id')
      .eq('brand_id', brandId)
      .limit(1);
    if (error) throw new Error(error.message);
    if (!seen?.length) return null;
    const windows = revenueWindows(weeks);
    const [current, previous] = await Promise.all([
      windowRevenue(supabase, brandId, windows.current),
      windowRevenue(supabase, brandId, windows.previous),
    ]);
    if (current <= 0 && previous <= 0) return null;
    return {
      currency: await readGaCurrency(supabase, brandId),
      current: round2(current),
      previous: round2(previous),
    };
  } catch (err) {
    console.error('[portfolio] AI revenue read failed', brandId, err);
    return null;
  }
}

async function brandFigures(
  supabase: Client,
  brand: BrandRow,
  weeks: DayRange[],
): Promise<PortfolioBrand> {
  const domains = brand.brand_domains ?? [];
  const base = {
    id: brand.id,
    name: brand.name,
    domain: (domains.find((d) => d.is_primary) ?? domains[0])?.domain ?? null,
    logoUrl: brand.logo_url,
    isActive: brand.is_active !== false,
    clientGroup: brand.client_group ?? null,
    ownerId: brand.owner_id ?? null,
  };
  try {
    const [trend, lost, actions, report, revenue] = await Promise.all([
      Promise.all(weeks.map((week) => weekScore(supabase, brand.id, week))),
      lostPrompts(supabase, brand.id),
      openActions(supabase, brand.id),
      lastReport(supabase, brand.id),
      aiRevenue(supabase, brand.id, weeks),
    ]);
    const visibility = trend[trend.length - 1];
    const before = trend[trend.length - 2];
    return {
      ...base,
      visibility,
      trend,
      change:
        visibility === null || before === null || before === undefined
          ? null
          : Math.round((visibility - before) * 10) / 10,
      lostPrompts: lost,
      openActions: actions,
      lastReport: report,
      aiRevenue: revenue,
      failed: false,
    };
  } catch (err) {
    console.error('[portfolio] brand read failed', brand.id, err);
    return {
      ...base,
      visibility: null,
      trend: weeks.map(() => null),
      change: null,
      lostPrompts: null,
      openActions: null,
      lastReport: null,
      aiRevenue: null,
      failed: true,
    };
  }
}

/** The account's brands the person may see, the demo brand left out, with their figures. */
export async function getPortfolio(): Promise<PortfolioBrand[]> {
  const supabase = await dbClient();
  // The person's own organization, as Settings › Brands lists it.
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('organization_id')
    .single();
  if (profileError) throw new Error(profileError.message);
  const orgId = profile?.organization_id as string | undefined;
  if (!orgId) return [];
  const { data, error } = await supabase
    .from('brands')
    .select(
      'id, name, logo_url, is_active, is_demo, client_group, owner_id, brand_domains(domain, is_primary)',
    )
    .eq('organization_id', orgId)
    .order('name');
  if (error) throw new Error(error.message);
  const brands = ((data ?? []) as unknown as BrandRow[]).filter((brand) => !brand.is_demo);
  const weeks = weekWindows(new Date());
  const out: PortfolioBrand[] = [];
  for (let i = 0; i < brands.length; i += AT_ONCE) {
    out.push(
      ...(await Promise.all(
        brands.slice(i, i + AT_ONCE).map((brand) => brandFigures(supabase, brand, weeks)),
      )),
    );
  }
  return out;
}

export type PortfolioDetailsResult =
  | { ok: true; clientGroup: string | null; ownerId: string | null }
  | { ok: false; failure: 'notAllowed' | 'invalid' };

/**
 * A brand's client group and owner (00600), set from Portfolio by an Admin
 * or a Manager who can reach the brand. An empty client group clears it; the
 * owner must be a member of the brand's workspace, or null for no one.
 */
export async function setPortfolioDetails(
  brandId: string,
  details: { clientGroup: string | null; ownerId: string | null },
): Promise<PortfolioDetailsResult> {
  await assertWritable({ brandId });
  const rawGroup = (details.clientGroup ?? '').trim();
  const clientGroup = normalizeClientGroup(rawGroup);
  if (rawGroup && !clientGroup) return { ok: false, failure: 'invalid' };
  const ownerId = details.ownerId || null;
  if (ownerId !== null && typeof ownerId !== 'string') return { ok: false, failure: 'invalid' };

  const supabase = await createClient();
  if (!(await isManager(supabase))) return { ok: false, failure: 'notAllowed' };
  // The person's own workspace (their own profile row), and their brand access.
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('organization_id')
    .single();
  if (profileError) throw new Error(profileError.message);
  const orgId = profile?.organization_id as string | undefined;
  if (!orgId) return { ok: false, failure: 'notAllowed' };
  const { data: allowed, error: accessError } = await supabase.rpc('can_access_brand', {
    p_brand_id: brandId,
  });
  if (accessError) throw new Error(accessError.message);
  if (allowed !== true) return { ok: false, failure: 'notAllowed' };

  if (ownerId) {
    // Members' profiles are each their own to read (RLS): the owner is checked
    // with the service role, held to the person's own workspace.
    const { supabaseAdmin } = await import('@/lib/supabase/admin');
    const { data: member, error: memberError } = await supabaseAdmin
      .from('profiles')
      .select('id')
      .eq('id', ownerId)
      .eq('organization_id', orgId)
      .maybeSingle();
    if (memberError) throw new Error(memberError.message);
    if (!member) return { ok: false, failure: 'invalid' };
  }

  // The person's own write: brand settings are Admins' and Managers' (RLS).
  const { data, error } = await supabase
    .from('brands')
    .update({ client_group: clientGroup, owner_id: ownerId })
    .eq('id', brandId)
    .eq('organization_id', orgId)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) return { ok: false, failure: 'notAllowed' };
  return { ok: true, clientGroup, ownerId };
}

// ─── Bulk actions (growth plan item 20) ─────────────────────────────────────
//
// Portfolio's bar pauses tracking, or makes a report, for the brands an
// Admin or a Manager ticks. The page calls these one brand at a time, a few
// at once (BULK_AT_ONCE), so each brand has its own result and a failure
// never stops the rest. Nothing is trusted from the page: each call checks
// the person's role and their access to that brand.

const NOT_ALLOWED: PortfolioBulkResult = { outcome: 'failed', reason: 'notAllowed' };
const FAILED: PortfolioBulkResult = { outcome: 'failed', reason: 'error' };

/**
 * The brand, when the person may change it from Portfolio: they are an
 * Admin or a Manager, it is a brand of their own organization other than
 * the demo brand, and their brand access reaches it. Null otherwise.
 */
async function bulkBrand(brandId: string): Promise<{ id: string; isActive: boolean } | null> {
  if (typeof brandId !== 'string' || !brandId) return null;
  const supabase = await createClient();
  if (!(await isManager(supabase))) return null;
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('organization_id')
    .single();
  if (profileError) throw new Error(profileError.message);
  const orgId = profile?.organization_id as string | undefined;
  if (!orgId) return null;
  const { data: allowed, error: accessError } = await supabase.rpc('can_access_brand', {
    p_brand_id: brandId,
  });
  if (accessError) throw new Error(accessError.message);
  if (allowed !== true) return null;
  const { data: brand, error } = await supabase
    .from('brands')
    .select('id, is_active, is_demo')
    .eq('id', brandId)
    .eq('organization_id', orgId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!brand || brand.is_demo) return null;
  return { id: brand.id as string, isActive: brand.is_active !== false };
}

/**
 * Pauses one brand's tracking from Portfolio's bar, as its brand settings
 * do (setBrandActive): a brand already paused is skipped.
 */
export async function pausePortfolioBrand(brandId: string): Promise<PortfolioBulkResult> {
  await assertWritable({ brandId });
  try {
    const brand = await bulkBrand(brandId);
    if (!brand) return NOT_ALLOWED;
    if (!brand.isActive) return { outcome: 'skipped' };
    await setBrandActive(brand.id, false);
    return { outcome: 'done' };
  } catch (err) {
    console.error('[portfolio] bulk pause failed', brandId, err);
    return FAILED;
  }
}

/**
 * Makes one brand's report from Portfolio's bar, as a template card on
 * Reports does (createReport): the template's default sections over its
 * default period, up to now. Only the cards' templates.
 */
export async function reportPortfolioBrand(
  brandId: string,
  template: ReportTemplateId,
): Promise<PortfolioBulkResult> {
  await assertWritable({ brandId });
  if (!isBulkReportTemplate(template)) return NOT_ALLOWED;
  try {
    const brand = await bulkBrand(brandId);
    if (!brand) return NOT_ALLOWED;
    const def = getReportTemplate(template);
    await createReport(brand.id, {
      ...templatePeriod(def.defaultPreset, new Date()),
      template: def.id,
      sections: def.sections,
    });
    return { outcome: 'done' };
  } catch (err) {
    console.error('[portfolio] bulk report failed', brandId, err);
    return FAILED;
  }
}
