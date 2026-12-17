import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { getPromptsPageData } from '@/lib/actions/prompt';
import { getPromptVolumes, getVolumeAnalysisStatus } from '@/lib/actions/volumes';
import { PAGE_SIZE_OPTIONS } from '@/lib/page-size';
import { cachedRead, readCacheKey } from '@/lib/prompts-read-cache';
import { buildPromptTablePage } from '@/lib/prompt-table-page';
import { PERFORMANCE_FILTERS } from '@/lib/prompt-table';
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
  })
  .strict()
  .nullish();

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
    tags: z.array(z.string().max(60)).max(20),
    tagMatch: z.enum(['all', 'any']),
    stage: z.enum(STAGE_FILTERS as [string, ...string[]]),
    performance: z.enum(PERFORMANCE_FILTERS as [string, ...string[]]),
    sort: z.string().max(20).nullable(),
    dir: z.enum(['asc', 'desc']),
    board: z.boolean(),
    /** With the volumes: Demand, the stage menu and the Volume sort. */
    volumes: z.boolean(),
  })
  .strict();

// The names are lib/prompts-reads.ts's; each takes the brand first.
const body = z.discriminatedUnion('read', [
  z.object({
    read: z.literal('pageData'),
    args: z.union([z.tuple([z.guid()]), z.tuple([z.guid(), pageDataOptions])]),
  }),
  z.object({ read: z.literal('volumes'), args: z.tuple([z.guid()]) }),
  z.object({
    read: z.literal('tablePage'),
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
  let run: () => Promise<unknown>;
  if (parsed.data.read === 'pageData') {
    const options = parsed.data.args[1];
    run = () => getPromptsPageData(brandId, pageOptions(options));
  } else if (parsed.data.read === 'tablePage') {
    const [, options, query] = parsed.data.args;
    // The roster and its figures, and the volumes apart: each is read once a
    // minute however often the person pages, searches or sorts.
    const rowsOptions = { ...pageOptions(options), volumes: false };
    run = async () => {
      const [data, volumes] = await Promise.all([
        cachedRead(readCacheKey(user.id, brandId, 'pageData', rowsOptions), () =>
          getPromptsPageData(brandId, rowsOptions),
        ),
        query.volumes
          ? cachedRead(readCacheKey(user.id, brandId, 'volumes', null), () =>
              getPromptVolumes(brandId),
            ).then(
              (r) => ({ volumes: r.volumes, quota: r.quota ?? null, degraded: false }),
              () => ({ volumes: [], quota: null, degraded: true }),
            )
          : null,
      ]);
      return buildPromptTablePage(
        volumes
          ? {
              ...data,
              volumes: volumes.volumes,
              quota: volumes.quota,
              volumesDegraded: volumes.degraded,
            }
          : data,
        query as Parameters<typeof buildPromptTablePage>[1],
        Date.now(),
      );
    };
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
