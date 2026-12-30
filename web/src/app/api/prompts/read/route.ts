import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import {
  getPromptCitationPositions,
  getPromptPlatformFigures,
  getPromptsPageData,
  type PromptsPageData,
} from '@/lib/actions/prompt';
import { getPromptVolumes, getVolumeAnalysisStatus } from '@/lib/actions/volumes';
import { getQueryFanout } from '@/lib/actions/fanout';
import { packFanout } from '@/lib/fanout-windows';
import { getPromptMoves, getRivalLeads } from '@/lib/actions/lost-prompts';
import { LOST_PERIODS } from '@/lib/lost-prompts';
import { moveSets, movesPeriodForDays, type PromptMoves } from '@/lib/prompt-moves';
import { PAGE_SIZE_OPTIONS } from '@/lib/page-size';
import { cachedRead, forgetBrandReads, readCacheKey } from '@/lib/prompts-read-cache';
import {
  buildPromptRosterSummary,
  buildPromptTablePage,
  needsMoves,
  needsVolumes,
  type PromptTableQuery,
} from '@/lib/prompt-table-page';
import { PERFORMANCE_FILTERS } from '@/lib/prompt-table';
import {
  PLATFORM_FILTER_IDS,
  includedPlatformsOf,
  platformFigures,
} from '@/lib/prompt-platform-filter';
import { PROMPT_ORIGIN_IDS } from '@/lib/prompt-origin';
import { readBrandPromptOrigins } from '@/lib/prompt-origin-read';
import { STAGE_FILTERS } from '@/lib/prompt-stage-filter';

/**
 * POST /api/prompts/read — one of Tracked Prompts' reads, by name, with the
 * server action's own arguments (lib/prompts-reads.ts). A route because the
 * browser runs fetches side by side, where Next runs a page's server
 * actions one at a time: the table's read no longer waits behind them.
 *
 * Reads through the signed-in member's session, as the actions do, so RLS
 * and the functions' brand checks decide whose brand this is.
 */

export const runtime = 'nodejs';

/** A read slower than this is logged as a warning, not as info. */
const SLOW_READ_MS = 2000;

// One page of the table, searched, filtered and sorted on the server
// (lib/prompt-table-page.ts), for a brand too large to send whole.
const tableQuery = z
  .object({
    page: z.number().int().min(0).max(100_000),
    pageSize: z
      .number()
      .int()
      .refine((n) => (PAGE_SIZE_OPTIONS as readonly number[]).includes(n)),
    search: z.string().max(200),
    status: z.enum(['tracked', 'active', 'new', 'paused', 'waiting', 'all']),
    work: z.enum(['all', 'none', 'todo', 'in_progress', 'done']),
    frequency: z.enum(['all', 'daily', 'weekly']).optional(),
    tags: z.array(z.string().max(60)).max(20),
    tagMatch: z.enum(['all', 'any']),
    stage: z.enum(STAGE_FILTERS as [string, ...string[]]),
    performance: z.enum(PERFORMANCE_FILTERS as [string, ...string[]]),
    sort: z.string().max(20).nullable(),
    dir: z.enum(['asc', 'desc']),
    board: z.boolean(),
    /** The platform filter: one platform's prompts and figures; null for every platform. */
    platform: z.enum(PLATFORM_FILTER_IDS as [string, ...string[]]).nullish(),
    /** The source filter, and whether the page needs the sources (00751). */
    source: z.enum(PROMPT_ORIGIN_IDS).nullish(),
    sources: z.boolean().optional(),
    /**
     * With the volumes and the moves: Demand, the stage menu's counts, Lost
     * and Won's. Off, the page waits for neither unless its rows follow them.
     */
    volumes: z.boolean(),
  })
  .strict();

// getPromptsPageData's options (PromptsPageDataOptions). JSON has no
// undefined: an option left out arrives as null, and is passed as undefined.
const pageDataOptions = z
  .object({
    days: z.number().int().min(1).max(3650).nullish(),
    from: z.string().max(40).nullish(),
    to: z.string().max(40).nullish(),
    region: z.string().max(32).nullish(),
    first: z.boolean().nullish(),
    withoutAnswers: z.boolean().nullish(),
    volumes: z.boolean().nullish(),
    /**
     * A brand with more prompts than this answers a summary in place of its
     * roster, and its table pages on the server (tablePage). Unset: always
     * the roster, as before.
     */
    serverOver: z.number().int().min(1).max(1_000_000).nullish(),
    /** Read anew, not from the minute's cache: after a change. */
    fresh: z.boolean().nullish(),
    /**
     * With serverOver: the table's first page for this query, read in the
     * same request as the summary (and its volumes beside the roster), so a
     * large brand's table waits for one read, not two in a row.
     */
    table: tableQuery.nullish(),
  })
  .strict()
  .nullish();

// The names are lib/prompts-reads.ts's; each takes the brand first.
// Performance › Lost and Won's read: the period and the location.
const movesOptions = z
  .object({
    period: z.enum(LOST_PERIODS),
    region: z.string().max(32).nullish(),
  })
  .strict();

// The Competitor filter's read: the table's window, location and platform.
const rivalOptions = z
  .object({
    from: z.iso.datetime({ offset: true }).max(40),
    to: z.iso.datetime({ offset: true }).max(40).optional(),
    region: z.string().max(32).nullish(),
    platform: z.string().max(40).nullish(),
  })
  .strict();

// The platform filter's read: the table's window and location.
const platformFigureOptions = z
  .object({
    days: z.number().int().min(1).max(3650).nullish(),
    from: z.string().max(40).nullish(),
    to: z.string().max(40).nullish(),
    region: z.string().max(32).nullish(),
  })
  .strict()
  .nullish();

// Fan-outs' read: the page's range.
const fanoutOptions = z
  .object({
    days: z.number().int().min(1).max(3650).nullish(),
    from: z.iso.datetime({ offset: true }).max(40).nullish(),
    to: z.iso.datetime({ offset: true }).max(40).nullish(),
    fresh: z.boolean().nullish(),
  })
  .strict();

const body = z.discriminatedUnion('read', [
  z.object({
    read: z.literal('pageData'),
    args: z.union([z.tuple([z.guid()]), z.tuple([z.guid(), pageDataOptions])]),
  }),
  z.object({ read: z.literal('volumes'), args: z.tuple([z.guid()]) }),
  // Whether an analysis is running, for a brand whose volumes come with its table's pages.
  z.object({ read: z.literal('volumeStatus'), args: z.tuple([z.guid()]) }),
  // Every prompt's text, for a large brand's duplicate checks, once one opens.
  z.object({ read: z.literal('texts'), args: z.tuple([z.guid(), pageDataOptions]) }),
  z.object({ read: z.literal('moves'), args: z.tuple([z.guid(), movesOptions]) }),
  z.object({ read: z.literal('rivalLeads'), args: z.tuple([z.guid(), rivalOptions]) }),
  z.object({
    read: z.literal('platformFigures'),
    args: z.tuple([z.guid(), platformFigureOptions]),
  }),
  // The Citation position column (#3646): the same window and location.
  z.object({
    read: z.literal('citationPositions'),
    args: z.tuple([z.guid(), platformFigureOptions]),
  }),
  // The Source column and its filter (00751).
  z.object({ read: z.literal('origins'), args: z.tuple([z.guid()]) }),
  z.object({ read: z.literal('fanout'), args: z.tuple([z.guid(), fanoutOptions]) }),
  z.object({
    read: z.literal('tablePage'),
    args: z.tuple([z.guid(), pageDataOptions, tableQuery]),
  }),
  // Every row the query matches, on every page: "Select all matching".
  z.object({
    read: z.literal('matching'),
    args: z.tuple([z.guid(), pageDataOptions, tableQuery]),
  }),
]);

const orUndefined = <T>(value: T | null | undefined): T | undefined => value ?? undefined;

type PageDataOptions = z.infer<typeof pageDataOptions>;

/** getPromptsPageData's options from the body's, an option left out as undefined. */
function pageOptions(options: PageDataOptions) {
  return options
    ? {
        days: orUndefined(options.days),
        from: orUndefined(options.from),
        to: orUndefined(options.to),
        region: orUndefined(options.region),
        first: orUndefined(options.first),
        withoutAnswers: orUndefined(options.withoutAnswers),
        volumes: orUndefined(options.volumes),
      }
    : undefined;
}

/** A large brand's page read: the summary, with no roster or figures. */
function serverPageData(data: PromptsPageData, now: number): PromptsPageData {
  return {
    ...data,
    promptSets: [],
    visibility: {},
    positions: {},
    volumes: [],
    improving: {},
    unsteady: undefined,
    server: buildPromptRosterSummary(data, now),
  };
}

export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'invalid' }, { status: 400 });

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });

  const { read } = parsed.data;
  const [brandId] = parsed.data.args;
  // The roster and its figures for the minute's cache: one entry per window
  // and location, whichever read asks (the summary, a table page), with the
  // column views and Track now's prompts read along. A change asks `fresh`.
  const roster = (options: PageDataOptions) => {
    const base = pageOptions(options);
    const key = {
      days: base?.days,
      from: base?.from,
      to: base?.to,
      region: base?.region,
      withoutAnswers: base?.withoutAnswers,
    };
    if (options?.fresh) forgetBrandReads(brandId);
    return cachedRead(readCacheKey(user.id, brandId, 'pageData', key), () =>
      getPromptsPageData(brandId, { ...key, first: true, volumes: false }),
    );
  };
  // The brand's volumes through the minute's cache, for a table page.
  // A failed read is tried once more, as the page does for a small brand.
  const volumesFor = () =>
    cachedRead(readCacheKey(user.id, brandId, 'volumes', null), () =>
      getPromptVolumes(brandId).catch(() => getPromptVolumes(brandId)),
    ).then(
      (r) => ({ volumes: r.volumes, quota: r.quota ?? null, degraded: false }),
      () => ({ volumes: [], quota: null, degraded: true }),
    );
  // The prompts lost and won over the period closest to the range, through
  // the minute's cache, for Lost and Won; null when they can't be read.
  const movesFor = (options: PageDataOptions): Promise<PromptMoves | null> => {
    const key = { period: movesPeriodForDays(options?.days), region: options?.region ?? null };
    return cachedRead(readCacheKey(user.id, brandId, 'moves', key), () =>
      getPromptMoves(brandId, key),
    ).catch(() => null);
  };
  // Each prompt and platform's sums over the window, through the minute's
  // cache, for the platform filter.
  const platformRowsFor = (options: z.infer<typeof platformFigureOptions>) => {
    const key = {
      days: orUndefined(options?.days),
      from: orUndefined(options?.from),
      to: orUndefined(options?.to),
      region: orUndefined(options?.region),
    };
    return cachedRead(readCacheKey(user.id, brandId, 'platformFigures', key), () =>
      getPromptPlatformFigures(brandId, key),
    );
  };
  // Where each prompt was added from, through the minute's cache, only for a
  // page that shows or filters by it. A failed read leaves the column empty,
  // but not the filter: its rows can't be told apart then.
  const originsFor = async (query: TableQuery) => {
    if (!query.sources && !query.source) return null;
    try {
      return await cachedRead(readCacheKey(user.id, brandId, 'origins', null), () =>
        readBrandPromptOrigins(supabase, brandId),
      );
    } catch (err) {
      if (query.source) throw err;
      console.error('[prompts/read] sources read failed, rendering without them:', err);
      return null;
    }
  };
  type TableQuery = z.infer<typeof tableQuery>;
  type Volumes = Awaited<ReturnType<typeof volumesFor>>;
  // What a page waits for beside the roster: the volumes and the moves when
  // it asks for them or its rows follow them, else neither.
  const volumesOf = (query: TableQuery) =>
    query.volumes || needsVolumes(query as PromptTableQuery) ? volumesFor() : null;
  const movesOf = (query: TableQuery, options: PageDataOptions) =>
    query.volumes || needsMoves(query as PromptTableQuery) ? movesFor(options) : null;
  // The sources start beside the roster, after it: a `fresh` roster forgets
  // the brand's reads first. tablePageOf waits for the same read.
  const readAhead = (query: TableQuery) => void originsFor(query).catch(() => {});
  const tablePageOf = async (
    data: PromptsPageData,
    volumes: Volumes | null,
    query: TableQuery,
    moves: PromptMoves | null,
    options: PageDataOptions,
  ) => {
    const platform = query.platform ?? null;
    const origins = await originsFor(query);
    // A platform picked: its own figures stand in for every platform's.
    const figures = platform
      ? platformFigures(
          await platformRowsFor(options),
          platform,
          data.promptSets.flatMap((ps) => ps.prompts),
        )
      : null;
    const page = buildPromptTablePage(
      {
        ...data,
        ...(volumes
          ? { volumes: volumes.volumes, quota: volumes.quota, volumesDegraded: volumes.degraded }
          : {}),
        ...(figures ? { visibility: figures.visibility, positions: figures.positions } : {}),
      },
      query as PromptTableQuery,
      Date.now(),
      moveSets(moves, platform),
      // From every platform's Positions dots, before a platform's stand in.
      includedPlatformsOf(data.positions),
      origins,
    );
    return query.volumes ? page : { ...page, partial: true };
  };
  let run: () => Promise<unknown>;
  if (parsed.data.read === 'pageData') {
    const options = parsed.data.args[1];
    const serverOver = options?.serverOver;
    if (!serverOver) {
      run = () => getPromptsPageData(brandId, pageOptions(options));
    } else {
      // The roster through the minute's cache, as tablePage reads it: a large
      // brand answers a summary, and its table's first page reads the same.
      run = async () => {
        const table = options?.table ?? null;
        // The volumes and moves are read beside the roster only when the page
        // expects a large brand (it sends its table's query) and asks for them.
        const [data, volumes, moves] = await Promise.all([
          roster(options),
          table ? volumesOf(table) : null,
          table ? movesOf(table, options) : null,
          table && readAhead(table),
        ]);
        const now = Date.now();
        const count = data.promptSets.reduce((n, ps) => n + ps.prompts.length, 0);
        const page: PromptsPageData =
          count > serverOver
            ? {
                ...serverPageData(data, now),
                serverPage: table
                  ? await tablePageOf(data, volumes, table, moves, options)
                  : undefined,
              }
            : data;
        // The column views come with the page's first read only, as before.
        return options?.first ? page : { ...page, tableViews: undefined };
      };
    }
  } else if (parsed.data.read === 'tablePage' || parsed.data.read === 'matching') {
    const [, options, query] = parsed.data.args;
    const all = parsed.data.read === 'matching';
    // The roster and its figures, and the volumes apart: each is read once a
    // minute however often the person pages, searches or sorts.
    run = async () => {
      const [data, volumes, moves] = await Promise.all([
        roster(options),
        volumesOf(query),
        movesOf(query, options),
        readAhead(query),
      ]);
      if (!all) return tablePageOf(data, volumes, query, moves, options);
      // The same page, long enough for every row.
      const count = data.promptSets.reduce((n, ps) => n + ps.prompts.length, 0);
      const whole = { ...query, page: 0, pageSize: Math.max(1, count) };
      return (await tablePageOf(data, volumes, whole, moves, options)).rows;
    };
  } else if (parsed.data.read === 'texts') {
    const [, options] = parsed.data.args;
    run = async () =>
      (await roster(options)).promptSets.flatMap((ps) => ps.prompts.map((p) => p.text));
  } else if (parsed.data.read === 'volumeStatus') {
    run = () => getVolumeAnalysisStatus(brandId);
  } else if (parsed.data.read === 'moves') {
    const [, options] = parsed.data.args;
    run = () => getPromptMoves(brandId, options);
  } else if (parsed.data.read === 'rivalLeads') {
    const [, options] = parsed.data.args;
    run = () =>
      cachedRead(readCacheKey(user.id, brandId, 'rivalLeads', options), () =>
        getRivalLeads(brandId, options),
      );
  } else if (parsed.data.read === 'platformFigures') {
    const [, options] = parsed.data.args;
    run = () => platformRowsFor(options);
  } else if (parsed.data.read === 'citationPositions') {
    const [, options] = parsed.data.args;
    const key = {
      days: orUndefined(options?.days),
      from: orUndefined(options?.from),
      to: orUndefined(options?.to),
      region: orUndefined(options?.region),
    };
    run = () =>
      cachedRead(readCacheKey(user.id, brandId, 'citationPositions', key), () =>
        getPromptCitationPositions(brandId, key),
      );
  } else if (parsed.data.read === 'origins') {
    // Not cached: read again as soon as a prompt is added.
    run = () => readBrandPromptOrigins(supabase, brandId);
  } else if (parsed.data.read === 'fanout') {
    const [, options] = parsed.data.args;
    const key = {
      days: orUndefined(options.days),
      from: orUndefined(options.from),
      to: orUndefined(options.to),
    };
    if (options.fresh) forgetBrandReads(brandId);
    run = () =>
      cachedRead(readCacheKey(user.id, brandId, 'fanout', key), () =>
        getQueryFanout(brandId, key).then(packFanout),
      );
  } else {
    // The volumes and whether an analysis is running for the brand (null
    // when that can't be read: the page's "Analyzing…" on arrival), side by side.
    run = async () => {
      const [read, status] = await Promise.all([
        getPromptVolumes(brandId),
        getVolumeAnalysisStatus(brandId).catch(() => null),
      ]);
      return { ...read, status };
    };
  }

  // One log line a read, with how long it took, so a slow one shows.
  const started = performance.now();
  const took = () => Math.round(performance.now() - started);
  try {
    const data = await run();
    const ms = took();
    if (ms > SLOW_READ_MS) console.warn(`[prompts/read] ${read} ${ms}ms (slow)`);
    else console.info(`[prompts/read] ${read} ${ms}ms`);
    return Response.json({ data }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    // The page shows its own failed state, with Retry; the details stay in the log.
    console.error(`[prompts/read] ${read} failed after ${took()}ms:`, err);
    return Response.json({ error: 'Failed to load' }, { status: 500 });
  }
}
