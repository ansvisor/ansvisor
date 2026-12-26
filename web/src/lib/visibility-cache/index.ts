import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import type { SupabaseClient } from '@supabase/supabase-js';
import { unstable_cache } from 'next/cache';
import { recordCache, recordSection, timed, type ReadCache } from '@/lib/perf/read-timing';
import { dbClient, withDbClient } from '@/lib/supabase/scoped';
import { visibilityCacheEnabled, visibilityCacheOn } from './flag';
import { visibilityCacheTag } from './invalidate';
import { settledBySignal } from './settle-signal';
import { readDataVersion } from './version';

/**
 * The Visibility result cache: the Overview's figures, Mentions' and
 * Citations' reads, kept in Next's data cache per brand, data version
 * (version.ts), today's UTC day and the read's normalized arguments
 * (keys.ts), so opening a tab again, or another member opening it, is one
 * lookup instead of the aggregations.
 *
 * Every call, in order:
 *   1. VISIBILITY_CACHE_ENABLED off: the read runs as before ("off").
 *   2. The caller's access to the brand, through their own client (RLS).
 *      No access: the live read, which answers as it always did; nothing is
 *      read with the service role and the cache is never read ("skip", access).
 *      Then the brand's data version, with the service role.
 *   3. VISIBILITY_CACHE_ORGS without the brand's workspace: live ("off").
 *   4. No stable key (keys.ts), the brand settling after new answers (unless
 *      a pre-warm carries the server's word that its rollups are refreshed,
 *      settle-signal.ts), or within minutes of UTC midnight: live, nothing
 *      stored ("skip").
 *   5. The cache: a stored entry is served ("hit"); otherwise the read runs
 *      with the service role (the cache can't read the caller's cookies;
 *      every loader scopes its reads by brand, and access was checked in 2)
 *      and its result is stored ("miss") unless it is empty, partial (a
 *      failed Overview section) or too large, which are returned without
 *      being stored ("skip").
 * Each step is a section of the read's timing: cacheAccess (2, the caller's
 * access), cacheVersion (2, the data version), cacheLookup (5, a hit's entry,
 * or until a miss starts its read) and cacheStore (a miss's compressing).
 * Any error of the cache's own (a lookup, the store, a bad entry) falls back
 * to the live read.
 *
 * Entries are JSON, gzipped and base64'd: Vercel's data cache doesn't keep
 * an item over 2 MB, and the largest brands' Citations lists are several MB
 * of JSON (about a tenth of that gzipped). One still over MAX_STORED_BYTES
 * compressed is not stored, logged once per read and brand.
 *
 * New tracking results change the data version, so they miss on their own.
 * Edits the version doesn't see (competitors, domains, topics) expire with
 * VISIBILITY_CACHE_TTL_S, or at once where the web app calls
 * invalidateVisibilityCache. Each deployment of new code starts its own
 * entries (BUILD), so a result's shape always matches the code reading it.
 */

/** How long an entry lives without a newer data version. */
export const VISIBILITY_CACHE_TTL_S = 6 * 60 * 60;

/** The largest entry stored, compressed: under Vercel's 2 MB item limit with room for its envelope. */
export const MAX_STORED_BYTES = 1_800_000;

/** A result whose JSON is over this isn't compressed for the cache at all. */
const MAX_JSON_BYTES = 32_000_000;

/** No entry is stored this close to UTC midnight, when "today" in the key turns over. */
const MIDNIGHT_MARGIN_MS = 2 * 60 * 1000;

const DAY_MS = 86_400_000;

/** The reads that answer from the Perception snapshot, whose version is theirs alone. */
const PERCEPTION_READS = new Set(['mentionsPerception']);

/** Bumped when the entry's format changes. */
const FORMAT = 'v1';

/** The code's own version: entries of one deployment are never read by another's code. */
const BUILD = process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || 'local';

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

interface Entry {
  v: typeof FORMAT;
  /** The result's JSON, gzipped, base64. */
  z: string;
}

/** A result not to be stored, and why; it is still the caller's answer. */
interface NotStored<T> {
  reason: 'empty' | 'partial' | 'size';
  value: T;
  jsonBytes?: number;
  storedBytes?: number;
}

/** Results too large to store, already logged (one line per read and brand per instance). */
const loggedOversize = new Set<string>();

export interface CachedReadOptions<T> {
  /** The read's name: in the key and the logs. */
  read: string;
  brandId: string;
  /** The read's normalized arguments (keys.ts); null when there is no stable key. */
  key: unknown | null;
  /** The read, as stored: it runs with the service role in scope (withDbClient). */
  compute: () => Promise<T>;
  /** The read whenever the cache isn't used; compute when absent. */
  live?: () => Promise<T>;
  /** False for a result that must not be stored (a partial one). */
  storable?: (value: T) => boolean;
  /** For tests. */
  now?: number;
}

// Imported on first use: the admin client is created at module load and
// needs the service-role env, which only this path uses. One import, shared.
let adminImport: Promise<SupabaseClient> | null = null;
function adminClient(): Promise<SupabaseClient> {
  adminImport ??= import('@/lib/supabase/admin').then(
    (m) => m.supabaseAdmin as unknown as SupabaseClient,
  );
  adminImport.catch(() => {
    adminImport = null;
  });
  return adminImport;
}

/** Whether `now` is too close to UTC midnight for anything to be stored. */
export function nearUtcMidnight(now: number): boolean {
  const intoDay = now % DAY_MS;
  return intoDay < MIDNIGHT_MARGIN_MS || intoDay > DAY_MS - MIDNIGHT_MARGIN_MS;
}

async function readAccess(
  brandId: string,
): Promise<{ id: string; organization_id: string | null } | null> {
  const { data, error } = await (await dbClient())
    .from('brands')
    .select('id, organization_id')
    .eq('id', brandId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as { id: string; organization_id: string | null } | null) ?? null;
}

/** A read through the result cache, as the module comment says. */
export async function cachedVisibilityRead<T>(options: CachedReadOptions<T>): Promise<T> {
  const { read, brandId, key, compute } = options;
  const live = options.live ?? compute;
  if (!visibilityCacheOn()) {
    recordCache({ status: 'off' });
    return live();
  }
  const now = options.now ?? Date.now();
  const skip = (reason: string) => {
    recordCache({ status: 'skip', reason });
    return live();
  };

  let admin: SupabaseClient;
  let version: Awaited<ReturnType<typeof readDataVersion>> | null = null;
  // Decided inside, acted on outside: a live read's own error is never taken
  // for a lookup's (and the read run twice).
  let decision: 'cache' | 'access' | 'off' | 'window' | 'error' = 'cache';
  try {
    // The caller's access first: nothing is read with the service role for a
    // brand they can't open.
    const brand = await timed('cacheAccess', () => readAccess(brandId));
    if (!brand) decision = 'access';
    else if (!visibilityCacheEnabled(brand.organization_id)) decision = 'off';
    else if (key === null) decision = 'window';
    else {
      version = await timed('cacheVersion', async () => {
        admin = await adminClient();
        return readDataVersion(admin, brandId, now);
      });
    }
  } catch (err) {
    console.error(`[visibility/cache] ${read}: lookup failed, reading live`, err);
    decision = 'error';
  }
  if (decision === 'off') {
    recordCache({ status: 'off' });
    return live();
  }
  if (decision !== 'cache' || !version) return skip(decision);
  if (!version.settled && !settledBySignal(brandId, version)) return skip('settling');
  if (nearUtcMidnight(now)) return skip('window');

  const keyHash = createHash('sha256').update(JSON.stringify(key)).digest('hex').slice(0, 40);
  const today = new Date(now).toISOString().slice(0, 10);
  let computed: { value: T; jsonBytes: number; storedBytes: number } | null = null;
  let notStored: NotStored<T> | null = null;
  let lookupStarted = 0;

  const cached = unstable_cache(
    async (): Promise<Entry> => {
      recordSection('cacheLookup', lookupStarted);
      const value = await withDbClient(
        admin as unknown as Awaited<ReturnType<typeof dbClient>>,
        compute,
      );
      const refuse = (reason: NotStored<T>['reason'], sizes: Partial<NotStored<T>> = {}) => {
        notStored = { reason, value, ...sizes };
        return new Error(`visibility cache: not stored (${reason})`);
      };
      if (value === null || value === undefined) throw refuse('empty');
      if (options.storable && !options.storable(value)) throw refuse('partial');
      const storeStarted = performance.now();
      const json = JSON.stringify(value);
      if (json.length > MAX_JSON_BYTES) throw refuse('size', { jsonBytes: json.length });
      const z = (await gzipAsync(Buffer.from(json, 'utf8'))).toString('base64');
      recordSection('cacheStore', storeStarted);
      if (z.length > MAX_STORED_BYTES) {
        throw refuse('size', { jsonBytes: json.length, storedBytes: z.length });
      }
      computed = { value, jsonBytes: json.length, storedBytes: z.length };
      return { v: FORMAT, z };
    },
    [
      'visibility',
      FORMAT,
      BUILD,
      read,
      brandId,
      PERCEPTION_READS.has(read) ? `${version.version}|${version.perception}` : version.version,
      today,
      keyHash,
    ],
    { revalidate: VISIBILITY_CACHE_TTL_S, tags: [visibilityCacheTag(brandId)] },
  );

  try {
    lookupStarted = performance.now();
    const entry = await cached();
    const fresh = computed as { value: T; jsonBytes: number; storedBytes: number } | null;
    if (fresh) {
      recordCache({ status: 'miss', jsonBytes: fresh.jsonBytes, storedBytes: fresh.storedBytes });
      return fresh.value;
    }
    if (!entry || entry.v !== FORMAT || typeof entry.z !== 'string') {
      throw new Error('unreadable entry');
    }
    const value = JSON.parse(
      (await gunzipAsync(Buffer.from(entry.z, 'base64'))).toString('utf8'),
    ) as T;
    recordSection('cacheLookup', lookupStarted);
    recordCache({ status: 'hit' });
    return value;
  } catch (err) {
    const refused = notStored as NotStored<T> | null;
    if (refused) {
      const cache: ReadCache = { status: 'skip', reason: refused.reason };
      if (refused.jsonBytes !== undefined) cache.jsonBytes = refused.jsonBytes;
      if (refused.storedBytes !== undefined) cache.storedBytes = refused.storedBytes;
      recordCache(cache);
      if (refused.reason === 'size' && !loggedOversize.has(`${read}:${brandId}`)) {
        loggedOversize.add(`${read}:${brandId}`);
        console.warn(
          '[visibility/cache] too large to store, reading live each time',
          JSON.stringify({
            read,
            brandId,
            jsonBytes: refused.jsonBytes,
            storedBytes: refused.storedBytes,
          }),
        );
      }
      return refused.value;
    }
    console.error(`[visibility/cache] ${read}: cache failed, reading live`, err);
    return skip('error');
  }
}
