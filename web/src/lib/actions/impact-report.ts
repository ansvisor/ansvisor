'use server';

import { z } from 'zod';
import { readGaCurrency } from '@/lib/ga-currency';
import { readAssignees } from '@/lib/action-center/assignees';
import {
  SHIP_ROW_EMBEDS,
  impactRow,
  impactSummary,
  measurementOf,
  pageKey,
  type ChangedPagesTraffic,
  type ImpactRow,
  type ImpactSummary,
} from '@/lib/impact/report';
import { createClient } from '@/lib/supabase/server';
import {
  CHANGE_REVENUE_LIMIT,
  parseChangeRevenue,
  proofRevenueTieIn,
  type ProofRevenueTieIn,
} from '@/lib/ai-ledger-changes';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { hasFeature } from '@/config/plans';

/**
 * Reports › "What Ansvisor did for you" (CHAT-22 feature 2 item 5), for
 * every workspace, Chat on or not: a brand's changes shipped in a month and what each did,
 * read through the person's session from the ledger W2-20's job writes
 * (ship_events, impact_measurements, 00421; brand access 00424, so an
 * Agency partner reads their shared brands only). The same record Action
 * Center › History reads: nothing is measured or judged here. AI traffic to
 * the changed pages comes from Google Analytics (ga_ai_traffic_stats), when
 * it is connected. Answers as a value, never thrown (#1777).
 */

export interface ImpactReport {
  rows: ImpactRow[];
  /** More changes shipped in the month than a read lists: the rows, and the counts, are its first ones. */
  capped: boolean;
  summary: ImpactSummary;
  /** Null without Google Analytics data for the brand. */
  traffic: ChangedPagesTraffic | null;
  /**
   * The revenue card's proof tie-in (00620): the month's change with proven
   * lift whose page brought the most AI orders (or won deals) in the 30 days
   * after it, against the 30 days before; null without one.
   */
  proofRevenue?: ProofRevenueTieIn | null;
  generatedAt: string;
  /** The newest measurement among the month's rows; null before any. */
  dataAsOf: string | null;
  /** The brand has shipped something, in any month: false shows the page's first-ship note. */
  everShipped: boolean;
}

export type ImpactReportResult =
  | { ok: true; report: ImpactReport }
  | { ok: false; failure: 'session' | 'invalid' | 'failed' };

/**
 * Most changes a month lists: far past what a brand ships, and a bound on a
 * runaway read. A month with more says so on the page (capped).
 */
const MONTH_MAX = 500;
/** Most Google Analytics rows read for the changed pages, over two months. */
const TRAFFIC_MAX = 5000;

// guid, not uuid: the demo brand's id is made by hand.
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const input = z.object({
  brandId: z.guid(),
  /** The month's start and end, and the month before's start, as instants (the browser's month). */
  from: z.iso.datetime({ offset: true }),
  to: z.iso.datetime({ offset: true }),
  previousFrom: z.iso.datetime({ offset: true }),
  /** The same three as calendar days, YYYY-MM-DD: how Google Analytics dates its rows. */
  days: z.object({ from: day, to: day, previousFrom: day }),
});

/** The month a read covers: its instants and its calendar days (the browser's). */
export interface ImpactRange {
  from: string;
  to: string;
  previousFrom: string;
  days: { from: string; to: string; previousFrom: string };
}

interface ShipRow {
  id: string;
  title: string;
  kind: string;
  source: string;
  shipped_at: string;
  shipped_by: string | null;
  execution_mode: string;
  url: string | null;
  actions: { action_no: number | null; brand_no: number | null } | null;
  impact_measurements: Record<string, unknown> | Record<string, unknown>[] | null;
}

function logFailure(what: string, error: unknown) {
  const message = error instanceof Error ? error.message : (error as { message?: string })?.message;
  console.error(`[impact-report] could not ${what}:`, message ?? error);
}

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Whether the brand has any ship event: one row at most, in the organization and brand. */
async function anyShip(supabase: Supabase, organizationId: string, brandId: string) {
  const { data, error } = await supabase
    .from('ship_events')
    .select('id')
    .eq('organization_id', organizationId)
    .eq('brand_id', brandId)
    .limit(1);
  if (error) throw error;
  return (data?.length ?? 0) > 0;
}

/**
 * Whether Reports offers "What Ansvisor did for you" for a brand: only once
 * it has shipped something (a CMS-confirmed Send to CMS or an agent's own
 * go-live), Chat on or not. False when it can't tell.
 */
export async function brandHasShipped(brandId: string): Promise<boolean> {
  try {
    const parsed = z.guid().safeParse(brandId);
    if (!parsed.success) return false;
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return false;
    const { data: profile } = await supabase
      .from('profiles')
      .select('organization_id')
      .eq('id', user.id)
      .maybeSingle();
    const org = profile?.organization_id ?? null;
    if (!org) return false;
    return await anyShip(supabase, org, parsed.data);
  } catch (error) {
    logFailure('tell whether the brand shipped', error);
    return false;
  }
}

export async function readImpactReport(
  brandId: string,
  range: ImpactRange,
): Promise<ImpactReportResult> {
  try {
    const parsed = input.safeParse({ brandId, ...range });
    if (!parsed.success) return { ok: false, failure: 'invalid' };
    const { from, to, previousFrom, days } = parsed.data;
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { ok: false, failure: 'session' };
    const { data: profile } = await supabase
      .from('profiles')
      .select('organization_id')
      .eq('id', user.id)
      .maybeSingle();

    const [ships, previous] = await Promise.all([
      supabase
        .from('ship_events')
        .select(
          `id, title, kind, source, shipped_at, shipped_by, execution_mode, url, ${SHIP_ROW_EMBEDS}`,
        )
        .eq('brand_id', parsed.data.brandId)
        .gte('shipped_at', from)
        .lt('shipped_at', to)
        .order('shipped_at', { ascending: true })
        // One more than it lists, to tell a month that has more.
        .limit(MONTH_MAX + 1),
      supabase
        .from('ship_events')
        .select('id', { count: 'exact', head: true })
        .eq('brand_id', parsed.data.brandId)
        .gte('shipped_at', previousFrom)
        .lt('shipped_at', from),
    ]);
    if (ships.error) {
      logFailure('read the shipped changes', ships.error);
      return { ok: false, failure: 'failed' };
    }
    const read = (ships.data ?? []) as unknown as ShipRow[];
    const shipRows = read.slice(0, MONTH_MAX);
    const teammates = [
      ...new Set(
        shipRows.map((row) => row.shipped_by).filter((id): id is string => !!id && id !== user.id),
      ),
    ];
    const assignees = await readAssignees(supabase, parsed.data.brandId, teammates).catch(
      (error: unknown) => {
        // Unnamed, a teammate reads as "a teammate": the page still opens.
        logFailure('name who shipped', error);
        return new Map();
      },
    );
    const names = new Map(
      teammates.map((id) => [id, assignees.get(id)?.fullName ?? assignees.get(id)?.email ?? null]),
    );
    const rows = shipRows.map((row, i) =>
      impactRow(
        {
          key: `r${i + 1}`,
          title: row.title,
          kind: row.kind,
          source: row.source,
          shipped_at: row.shipped_at,
          shipped_by: row.shipped_by,
          execution_mode: row.execution_mode,
          url: row.url,
          actionNo: row.actions?.action_no ?? null,
          brandNo: row.actions?.brand_no ?? null,
          measurement: measurementOf(row.impact_measurements),
        },
        user.id,
        names,
      ),
    );
    const measured = shipRows
      .map((row) => {
        const m = measurementOf(row.impact_measurements);
        return typeof m?.measured_at === 'string' ? m.measured_at : null;
      })
      .filter((at): at is string => !!at)
      .sort();
    if (previous.error) logFailure('count the month before', previous.error);
    // An empty month on a brand that never shipped reads as the first-ship note, not zeros.
    const org = profile?.organization_id ?? null;
    const everShipped =
      read.length > 0 ||
      (previous.count ?? 0) > 0 ||
      !org ||
      (await anyShip(supabase, org, parsed.data.brandId).catch((error: unknown) => {
        // Unknown reads as shipped: the month shows as it is.
        logFailure('tell whether the brand shipped', error);
        return true;
      }));
    const [traffic, proofRevenue] = await Promise.all([
      changedPagesTraffic(supabase, parsed.data.brandId, rows, days),
      // Only a month with a measured change can have one with proven lift.
      rows.some((row) => row.outcome === 'improved')
        ? readProofRevenue(supabase, parsed.data.brandId, from, to)
        : null,
    ]);
    return {
      ok: true,
      report: {
        rows,
        capped: read.length > MONTH_MAX,
        summary: impactSummary(rows, previous.error ? null : (previous.count ?? 0)),
        traffic,
        proofRevenue,
        generatedAt: new Date().toISOString(),
        dataAsOf: measured.at(-1) ?? null,
        everShipped,
      },
    };
  } catch (error) {
    logFailure('read the report', error);
    return { ok: false, failure: 'failed' };
  }
}

/**
 * The revenue card's proof tie-in: the month's changes with their pages' AI
 * orders, forms and deals 30 days before and after (ai_revenue_by_change,
 * 00620), read as the person, HubSpot's deals with the brand's plan's
 * crm_integrations as the Revenue ledger reads them; the one the card says
 * is lib/ai-ledger-changes.ts's pick. Null when it can't be read: the card
 * shows as before.
 */
async function readProofRevenue(
  supabase: Supabase,
  brandId: string,
  from: string,
  to: string,
): Promise<ProofRevenueTieIn | null> {
  try {
    // The brand's own workspace's plan, as the ledger reads it: a partner reads a shared brand.
    const { data: brand, error: brandError } = await supabase
      .from('brands')
      .select('organization_id')
      .eq('id', brandId)
      .maybeSingle();
    if (brandError) throw brandError;
    const organizationId = (brand?.organization_id as string | null | undefined) ?? null;
    const deals = organizationId
      ? hasFeature(await getOrgPlan(organizationId, supabase), 'crm_integrations')
      : false;
    const { data, error } = await supabase.rpc('ai_revenue_by_change', {
      p_brand_id: brandId,
      p_shipped_from: from,
      p_shipped_until: to,
      p_deals: deals,
      p_limit: CHANGE_REVENUE_LIMIT,
    });
    if (error) throw error;
    return proofRevenueTieIn(parseChangeRevenue(data, await readGaCurrency(supabase, brandId)));
  } catch (error) {
    logFailure('read the revenue on the changed pages', error);
    return null;
  }
}

/**
 * AI traffic to the month's changed pages (item 5: Google Analytics only,
 * not adjusted for other changes): the AI sessions their landing pages had
 * this month and the month before, and what those sessions bought (purchases
 * and purchase revenue, the growth plan's item 11). Null without any Google
 * Analytics data for the brand, or when it can't be read: the card asks to
 * connect it.
 */
async function changedPagesTraffic(
  supabase: Supabase,
  brandId: string,
  rows: readonly ImpactRow[],
  days: ImpactRange['days'],
): Promise<ChangedPagesTraffic | null> {
  const { data: seen, error: seenError } = await supabase
    .from('ga_ai_traffic_stats')
    .select('id')
    .eq('brand_id', brandId)
    .limit(1);
  if (seenError) {
    logFailure('read Google Analytics', seenError);
    return null;
  }
  if (!seen?.length) return null;
  const keys = new Set(
    rows.flatMap((row) => row.pages.map(pageKey)).filter((key): key is string => !!key),
  );
  const none = { current: 0, previous: 0 };
  if (keys.size === 0) {
    return {
      current: 0,
      previous: 0,
      pages: 0,
      revenue: { ...none },
      currency: null,
      purchases: { ...none },
    };
  }
  // Each path as Analytics may keep it: with and without its trailing slash.
  const variants = [...keys].flatMap((key) => (key === '/' ? ['/', ''] : [key, `${key}/`]));
  const { data, error } = await supabase
    .from('ga_ai_traffic_stats')
    .select('date, landing_page, sessions, transactions, purchase_revenue')
    .eq('brand_id', brandId)
    .gte('date', days.previousFrom)
    .lt('date', days.to)
    .in('landing_page', variants)
    .limit(TRAFFIC_MAX);
  if (error) {
    logFailure('read AI traffic to the changed pages', error);
    return null;
  }
  const sessions = { ...none };
  const revenue = { ...none };
  const purchases = { ...none };
  for (const row of (data ?? []) as {
    date: string;
    landing_page: string;
    sessions: number | null;
    transactions: number | null;
    purchase_revenue: number | null;
  }[]) {
    if (!keys.has(pageKey(row.landing_page || '/') ?? '')) continue;
    const period = row.date >= days.from ? 'current' : 'previous';
    sessions[period] += Number(row.sessions) || 0;
    purchases[period] += Number(row.transactions) || 0;
    revenue[period] += Number(row.purchase_revenue) || 0;
  }
  return {
    current: sessions.current,
    previous: sessions.previous,
    pages: keys.size,
    // Cents at most: summed floats can carry noise past them.
    revenue: { current: round2(revenue.current), previous: round2(revenue.previous) },
    currency: await readGaCurrency(supabase, brandId),
    purchases,
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
