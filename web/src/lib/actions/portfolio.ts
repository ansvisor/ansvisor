'use server';

import { dbClient } from '@/lib/supabase/scoped';
import { createClient } from '@/lib/supabase/server';
import { isManager } from '@/lib/session-role';
import { assertWritable } from '@/lib/subscription-guard';
import { OPEN_ACTION_STATUSES, type ActionStatus } from '@/lib/action-center/registry';
import { parseLostPrompts, summarizeLost } from '@/lib/lost-prompts';
import { computeAiVisibilityScore } from '@/lib/visibility-score';
import {
  normalizeClientGroup,
  weekWindows,
  type DayRange,
  type PortfolioBrand,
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
 * - the latest report's date.
 *
 * A brand whose figures can't be read is marked failed; the others show.
 */

type Client = Awaited<ReturnType<typeof dbClient>>;

/** Brands read at once: each takes seven small reads. */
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
    const [trend, lost, actions, report] = await Promise.all([
      Promise.all(weeks.map((week) => weekScore(supabase, brand.id, week))),
      lostPrompts(supabase, brand.id),
      openActions(supabase, brand.id),
      lastReport(supabase, brand.id),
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
