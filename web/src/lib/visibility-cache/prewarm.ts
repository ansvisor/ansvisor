import type { SupabaseClient } from '@supabase/supabase-js';
import {
  getCitationGaps,
  getCitationsOverview,
  getOwnCitedPages,
  type CitationsFilters,
} from '@/lib/actions/citations';
import { getMentionsOverview, getMentionsPerception, listMentions } from '@/lib/actions/mentions';
import { getBrandFilterOptions, getInsightsData } from '@/lib/actions/tracking';
import { readCreatorList } from '@/lib/creators/list-read';
import { getDateRange } from '@/lib/date-range';
import { DEFAULT_MENTIONS_FILTERS, mentionsQuery } from '@/lib/mentions-filters';
import { DEFAULT_MENTIONS_TABLE } from '@/lib/mentions-list';
import { createReadTiming, withReadTiming, type ReadTiming } from '@/lib/perf/read-timing';
import { dbClient, withDbClient } from '@/lib/supabase/scoped';
import type { VisibilityRead } from '@/lib/visibility-reads';
import { visibilityCacheEnabled, visibilityCacheOn } from './flag';
import { cachedVisibilityRead, nearUtcMidnight } from './index';
import { CACHED_VISIBILITY_READS } from './keys';
import { signalSettles, withSettleSignal, type SettleSignal } from './settle-signal';
import { forgetDataVersion, readDataVersion } from './version';

/**
 * Pre-warming the Visibility result cache after a brand's tracking run, so
 * the first open of the Overview, Mentions, Citations and Influencers after
 * the run is a cache hit too. The API server asks for it (/api/internal/visibility-prewarm)
 * once the run's stamp has refreshed its rollups, with that stamp as the
 * settle signal (settle-signal.ts).
 *
 * Each view is the read the page sends for its default filters, through the
 * same cache call as the page's (the route's cachedVisibilityRead, or
 * getInsightsData's), so it lands under the key the page will look up and
 * follows every rule of the cache: nothing empty, partial or too large is
 * stored, nothing near UTC midnight, nothing without a stable key. Computed
 * with the service role (no member here), for a brand whose workspace the
 * cache is on for, at most PREWARM_CONCURRENCY views at a time and none
 * started after PREWARM_BUDGET_MS. One `[visibility/prewarm]` log line a
 * brand, with each view's result.
 */

/** Views computed side by side. */
export const PREWARM_CONCURRENCY = 2;

/** No view is started after this long, and one still running then is reported as timed out. */
export const PREWARM_BUDGET_MS = 45_000;

/** The Overview's ranges warmed: the default (24h, the latest run) and the presets beside it. */
export const PREWARM_OVERVIEW_PRESETS = ['24h', '7d', '30d', '90d'] as const;

/**
 * The Citations page's default filters (components/citations/filter-bar.tsx,
 * DEFAULT_CITATIONS_FILTERS): a client module, whose exports are client
 * references on the server, so they are restated here; prewarm.test.ts
 * checks the two agree.
 */
export const PREWARM_CITATIONS_DEFAULTS = { datePreset: '24h', sourceScope: 'all' } as const;

/** What became of one view: stored now, already stored, read but not stored (why), failed, or out of time. */
export type PrewarmResult = 'stored' | 'cached' | 'skip' | 'fail' | 'timeout';

export interface PrewarmViewOutcome {
  result: PrewarmResult;
  reason?: string;
  ms: number;
}

export interface PrewarmOutcome {
  brandId: string;
  runId: string | null;
  /** Set when nothing was read: the cache off, the workspace not on it, settling, or midnight. */
  skipped?: 'cache_off' | 'org_off' | 'not_found' | 'settling' | 'window';
  views: Record<string, PrewarmViewOutcome>;
  totalMs: number;
}

export interface PrewarmRequest {
  brandId: string;
  runId?: string | null;
  /** The run stamp the server wrote and refreshed the rollups for. */
  completedAt: string;
  /** Whether the server refreshed the Perception snapshots too; false leaves Perception out. */
  perception: boolean;
}

interface View {
  name: string;
  run: () => Promise<unknown>;
}

/** The Citations filters the page reads with by default, for one preset (its gapFilters). */
function citationsFilters(now: number): CitationsFilters {
  // The page's 24h window starts a day back (the rollups answer it by the
  // latest run's days; keys.ts leaves the bounds out of a preset's key).
  return {
    datePreset: PREWARM_CITATIONS_DEFAULTS.datePreset,
    dateFrom: new Date(now - 86_400_000).toISOString(),
    dateTo: undefined,
    platforms: undefined,
    regions: undefined,
    topicIds: undefined,
    promptIds: undefined,
  };
}

/** The views to warm, the most opened first. */
function prewarmViews(brandId: string, perception: boolean, now: number): View[] {
  // A route read, as /api/visibility/read sends it through the cache.
  const routeRead = (
    read: VisibilityRead,
    args: unknown[],
    fn: (brandId: string, ...args: never[]) => Promise<unknown>,
  ): View => ({
    name: read,
    run: () =>
      cachedVisibilityRead({
        read,
        brandId,
        key: CACHED_VISIBILITY_READS[read]?.(args, Date.now()) ?? null,
        compute: () => (fn as (b: string, ...a: unknown[]) => Promise<unknown>)(brandId, ...args),
      }),
  });
  // The Overview's read for a preset with no other filter, as its page builds it.
  const overview = (preset: (typeof PREWARM_OVERVIEW_PRESETS)[number]): View => ({
    name: `insights:${preset}`,
    run: () => {
      const { dateFrom, dateTo, days } = getDateRange(preset, { from: '', to: '' }, new Date(now));
      return getInsightsData(brandId, {
        model: undefined,
        region: undefined,
        topicId: undefined,
        dateFrom,
        dateTo,
        days,
        samePrompts: true,
        checkUnfiltered: true,
        anchor24h: preset === '24h',
      });
    },
  });

  const gaps = citationsFilters(now);
  const mentions = mentionsQuery(DEFAULT_MENTIONS_FILTERS);
  const views: View[] = [
    overview('24h'),
    routeRead('filterOptions', [], getBrandFilterOptions),
    routeRead(
      'citationsOverview',
      [{ ...gaps, sourceScope: PREWARM_CITATIONS_DEFAULTS.sourceScope }],
      getCitationsOverview,
    ),
  ];
  if (mentions) {
    views.push(
      routeRead('mentionsOverview', [mentions], getMentionsOverview),
      routeRead('mentionsList', [mentions, DEFAULT_MENTIONS_TABLE, 0], listMentions),
    );
  }
  views.push(
    routeRead('citationGaps', [gaps], getCitationGaps),
    routeRead('ownCitedPages', [gaps], getOwnCitedPages),
  );
  if (mentions && perception) {
    views.push(routeRead('mentionsPerception', [mentions], getMentionsPerception));
  }
  // Influencers' counts go through a month of answers: the slowest first open of all.
  views.push({
    name: 'creators',
    run: async () => readCreatorList(await dbClient(), brandId),
  });
  for (const preset of PREWARM_OVERVIEW_PRESETS) if (preset !== '24h') views.push(overview(preset));
  return views;
}

/** A view's result, from what the cache recorded for it. */
function outcomeOf(timing: ReadTiming, threw: boolean): Omit<PrewarmViewOutcome, 'ms'> {
  const cache = timing.cache;
  if (cache?.status === 'miss') return { result: 'stored' };
  if (cache?.status === 'hit') return { result: 'cached' };
  if (threw || !cache) return { result: 'fail' };
  return { result: 'skip', reason: cache.status === 'off' ? 'off' : (cache.reason ?? 'unknown') };
}

// Imported on first use, as the cache does: the admin client needs the
// service-role env at module load.
async function adminClient(): Promise<SupabaseClient> {
  const { supabaseAdmin } = await import('@/lib/supabase/admin');
  return supabaseAdmin as unknown as SupabaseClient;
}

/**
 * Warm the brand's common views, as the module comment says. Never throws:
 * a failure is a view's "fail", or the whole call's, logged.
 */
export async function prewarmVisibility(
  request: PrewarmRequest,
  options: { budgetMs?: number; concurrency?: number } = {},
): Promise<PrewarmOutcome> {
  // Elapsed time on the monotonic clock; the wall clock for the windows and the version.
  const clock = () => performance.now();
  const started = clock();
  const wallNow = Date.now();
  const budgetMs = options.budgetMs ?? PREWARM_BUDGET_MS;
  const concurrency = Math.max(1, options.concurrency ?? PREWARM_CONCURRENCY);
  const { brandId } = request;
  const outcome: PrewarmOutcome = {
    brandId,
    runId: request.runId ?? null,
    views: {},
    totalMs: 0,
  };
  const finish = () => {
    outcome.totalMs = Math.round(clock() - started);
    console.log('[visibility/prewarm]', JSON.stringify(outcome));
    return outcome;
  };

  if (!visibilityCacheOn()) {
    outcome.skipped = 'cache_off';
    return finish();
  }
  let admin: SupabaseClient;
  try {
    admin = await adminClient();
    const { data, error } = await admin
      .from('brands')
      .select('id, organization_id')
      .eq('id', brandId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const brand = data as { id: string; organization_id: string | null } | null;
    if (!brand) {
      outcome.skipped = 'not_found';
      return finish();
    }
    if (!visibilityCacheEnabled(brand.organization_id)) {
      outcome.skipped = 'org_off';
      return finish();
    }
    // The version as it is now, not one memoized before the stamp.
    forgetDataVersion(brandId);
    const version = await readDataVersion(admin, brandId, wallNow);
    const signal: SettleSignal = { brandId, completedAt: request.completedAt };
    if (!version.settled && !signalSettles(signal, brandId, version)) {
      // A later run stamped, or answers came after the stamp: the pages store
      // once the window passes. Nothing read here.
      outcome.skipped = 'settling';
      return finish();
    }
    if (nearUtcMidnight(wallNow)) {
      outcome.skipped = 'window';
      return finish();
    }

    const views = prewarmViews(brandId, request.perception, wallNow);
    const scoped = <T>(fn: () => Promise<T>) =>
      withDbClient(admin as unknown as Awaited<ReturnType<typeof dbClient>>, () =>
        withSettleSignal(signal, fn),
      );
    let next = 0;
    let spent = false;
    const worker = async () => {
      for (;;) {
        const view = views[next++];
        if (!view) return;
        const elapsed = clock() - started;
        if (spent || elapsed >= budgetMs) {
          spent = true;
          outcome.views[view.name] = { result: 'skip', reason: 'budget', ms: 0 };
          continue;
        }
        const timing = createReadTiming();
        const viewStarted = clock();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const outOfTime = new Promise<'timeout'>((resolve) => {
          timer = setTimeout(() => resolve('timeout'), budgetMs - elapsed);
        });
        const ran = scoped(() => withReadTiming(timing, view.run)).then(
          () => 'ok' as const,
          (err: unknown) => {
            console.error(`[visibility/prewarm] ${view.name} failed`, err);
            return 'threw' as const;
          },
        );
        const how = await Promise.race([ran, outOfTime]);
        clearTimeout(timer);
        if (how === 'timeout') spent = true;
        const ms = Math.round(clock() - viewStarted);
        outcome.views[view.name] =
          how === 'timeout'
            ? { result: 'timeout', ms }
            : { ...outcomeOf(timing, how === 'threw'), ms };
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, views.length) }, worker));
  } catch (err) {
    console.error('[visibility/prewarm] failed', err);
    outcome.views.prewarm = { result: 'fail', ms: Math.round(clock() - started) };
  }
  return finish();
}
