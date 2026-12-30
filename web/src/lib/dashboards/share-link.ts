import type { SupabaseClient } from '@supabase/supabase-js';
import { unstable_cache } from 'next/cache';
import { hashShareToken, isShareToken } from '@/lib/reports/share-link';
import { readDatePolicy, type DatePolicy } from './share-policy';
import { readFilters, readWidgets, type DashboardFilters, type DashboardWidget } from './schema';
import { widgetRead, type DashboardRead } from './reads';
import type { InsightsData } from '@/lib/actions/tracking';

/**
 * Custom dashboards' public links (#3643, dashboard_share_links in 00665),
 * on the server. A link opens one dashboard, read-only, with live data: the
 * token (shaped and hashed as a report link's) leads to the dashboard, the
 * dashboard to its brand, and every read is held to that brand. Nothing
 * the viewer sends picks a brand, a dashboard or a widget; they pick only a
 * date range, and only one the link allows.
 */

export interface SharedDashboard {
  linkId: string;
  dashboardId: string;
  brandId: string;
  organizationId: string;
  name: string;
  /** When the dashboard was last saved: part of the cache key, so a save shows at once. */
  updatedAt: string;
  filters: DashboardFilters;
  widgets: DashboardWidget[];
  policy: DatePolicy;
  allowCsv: boolean;
}

/**
 * The dashboard a link opens, read with the service role: null for a token
 * not shaped like ours, one we don't know, one turned off or past its date,
 * and for a dashboard or brand no longer there (or no longer the
 * dashboard's workspace's).
 */
export async function readSharedDashboard(
  token: string,
  { db, now = new Date() }: { db?: SupabaseClient; now?: Date } = {},
): Promise<SharedDashboard | null> {
  if (!isShareToken(token)) return null;
  const client = db ?? (await import('@/lib/supabase/admin')).supabaseAdmin;

  const { data: link, error: linkError } = await client
    .from('dashboard_share_links')
    .select('id, dashboard_id, date_policy, allow_csv, expires_at, revoked_at')
    .eq('token_hash', hashShareToken(token))
    .maybeSingle();
  if (linkError) throw new Error(`Could not read the share link: ${linkError.message}`);
  if (!link || link.revoked_at || Date.parse(link.expires_at) <= now.getTime()) return null;

  const { data: row, error: dashboardError } = await client
    .from('dashboards')
    .select('id, brand_id, organization_id, name, filters, widgets, updated_at')
    .eq('id', link.dashboard_id)
    .maybeSingle();
  if (dashboardError)
    throw new Error(`Could not read the shared dashboard: ${dashboardError.message}`);
  if (!row) return null;

  const { data: brand, error: brandError } = await client
    .from('brands')
    .select('id, organization_id')
    .eq('id', row.brand_id)
    .eq('organization_id', row.organization_id)
    .maybeSingle();
  if (brandError)
    throw new Error(`Could not read the shared dashboard's brand: ${brandError.message}`);
  if (!brand) return null;

  return {
    linkId: link.id as string,
    dashboardId: row.id as string,
    brandId: row.brand_id as string,
    organizationId: row.organization_id as string,
    name: row.name as string,
    updatedAt: row.updated_at as string,
    filters: readFilters(row.filters),
    widgets: readWidgets(row.widgets),
    policy: readDatePolicy(link.date_policy),
    allowCsv: link.allow_csv === true,
  };
}

/** How long a shared dashboard's read is kept: a link opened often reads the database once. */
export const SHARED_READ_TTL_S = 15 * 60;

/** What a shared widget draws, or puts in its CSV, of the insights read. A field the widgets start to use is added here. */
export type SharedInsights = Pick<
  InsightsData,
  | 'summary'
  | 'trend'
  | 'trackedPrompts'
  | 'coverage'
  | 'sov'
  | 'competitors'
  | 'comparison'
  | 'kpiSeries'
  | 'platforms'
>;

function sharedInsights(data: InsightsData): SharedInsights {
  return {
    summary: data.summary,
    trend: data.trend,
    trackedPrompts: data.trackedPrompts,
    coverage: data.coverage,
    sov: data.sov,
    competitors: data.competitors,
    comparison: data.comparison,
    kpiSeries: data.kpiSeries,
    platforms: data.platforms,
  };
}

/** One read for the dashboard's brand, run with the service role scoped to it. */
async function runRead(brandId: string, read: DashboardRead): Promise<unknown> {
  const [{ supabaseAdmin }, { withDbClient }, tracking, citations, mentions, traffic] =
    await Promise.all([
      import('@/lib/supabase/admin'),
      import('@/lib/supabase/scoped'),
      import('@/lib/actions/tracking'),
      import('@/lib/actions/citations'),
      import('@/lib/actions/mentions'),
      import('@/lib/actions/traffic'),
    ]);
  // As the visibility cache's prewarm reads: every loader takes the brand
  // and scopes its own queries to it; the brand here is the dashboard's.
  // Typed as the reads' union: each case returns its own loader's data.
  return withDbClient<unknown>(supabaseAdmin as never, async () => {
    switch (read.kind) {
      case 'insights':
        return sharedInsights(
          await tracking.getInsightsData(
            brandId,
            read.args as Parameters<typeof tracking.getInsightsData>[1],
          ),
        );
      case 'citations':
        return citations.getCitationsOverview(
          brandId,
          read.args as Parameters<typeof citations.getCitationsOverview>[1],
        );
      case 'mentions':
        if (!read.args) throw new Error('No mentions window');
        return mentions.getMentionsOverview(
          brandId,
          read.args as Parameters<typeof mentions.getMentionsOverview>[1],
        );
      case 'traffic':
        return traffic.getTrafficTrend(
          brandId,
          read.args as Parameters<typeof traffic.getTrafficTrend>[1],
        );
    }
  });
}

export type SharedReadState = { status: 'ok'; data: unknown } | { status: 'error' };

/**
 * Each widget's data for the viewer's range, by widget id. Reads shared by
 * widgets run once, and each is kept SHARED_READ_TTL_S per dashboard
 * version, day and filters: however often a link is opened, its brand's
 * data is read at most once a quarter hour for each range the link allows.
 * A read that fails is that widget's alone.
 */
export async function readSharedWidgets(
  shared: SharedDashboard,
  widgets: DashboardWidget[],
  bar: DashboardFilters,
  now: Date = new Date(),
): Promise<Record<string, SharedReadState>> {
  const byWidget = new Map<string, DashboardRead>();
  for (const widget of widgets) {
    const read = widgetRead(widget, bar, now);
    if (read) byWidget.set(widget.id, read);
  }
  const unique = new Map<string, DashboardRead>();
  for (const read of byWidget.values()) unique.set(read.key, read);

  const day = now.toISOString().slice(0, 10);
  const results = new Map<string, SharedReadState>();
  await Promise.all(
    [...unique].map(async ([key, read]) => {
      try {
        const cached = unstable_cache(
          () => runRead(shared.brandId, read),
          ['shared-dashboard-2', shared.dashboardId, shared.updatedAt, day, key],
          { revalidate: SHARED_READ_TTL_S },
        );
        results.set(key, { status: 'ok', data: await cached() });
      } catch (err) {
        console.error('[shared-dashboard] a widget read failed', err);
        results.set(key, { status: 'error' });
      }
    }),
  );

  const out: Record<string, SharedReadState> = {};
  for (const [widgetId, read] of byWidget) {
    out[widgetId] = results.get(read.key) ?? { status: 'error' };
  }
  return out;
}
