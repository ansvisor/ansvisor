import { readAllRpcRowsParallel } from '@/lib/supabase/rpc-pages';

type RpcError = { message: string; code?: string };

/** PostgREST's "no such function" (a migration not applied yet), and Postgres's. */
const MISSING_FUNCTION = new Set(['PGRST202', '42883']);

/** The JSON functions already reported missing, so each is logged once per process. */
const reportedMissing = new Set<string>();

/**
 * One citation list (domains or URLs), whole, in a single call (00569).
 *
 * citations_domains(_daily) and citations_urls(_daily) return a row per
 * domain or URL, and PostgREST cuts any answer at 1000 rows; read a page at a
 * time, every page re-ran the whole aggregate over the window, which on the
 * largest brands meant the same heavy query 18+ times per read. Their *_json
 * counterparts (00569) return the same rows as one jsonb array, which
 * max_rows doesn't cut: one request, one aggregation.
 *
 * Migrations reach production by hand after the web deploys, so until 00569
 * is applied the JSON function doesn't exist: then this reads the row
 * function page by page as before (`page`, in a fixed total order) and says
 * so once in the log. Any other error is thrown.
 */
export async function readCitationList<T>(opts: {
  /** The *_json function, for the log line. */
  jsonFunction: string;
  json: () => PromiseLike<{ data: unknown; error: RpcError | null }>;
  page: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>;
  /** A limit the row function applies itself (p_limit). */
  maxRows?: number;
}): Promise<T[]> {
  const { data, error } = await opts.json();
  if (!error) return Array.isArray(data) ? (data as T[]) : [];
  if (!error.code || !MISSING_FUNCTION.has(error.code)) throw new Error(error.message);
  if (!reportedMissing.has(opts.jsonFunction)) {
    reportedMissing.add(opts.jsonFunction);
    console.warn(
      `[citations] ${opts.jsonFunction} is not in the database yet (migration 00569); reading the rows page by page`,
    );
  }
  return readAllRpcRowsParallel(
    opts.page,
    opts.maxRows === undefined ? undefined : { maxRows: opts.maxRows },
  );
}
