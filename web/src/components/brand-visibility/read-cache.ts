/**
 * What the Visibility tabs last read, kept while the app is open
 * (pageReadCache), from tab to tab and across other pages: a tab opened again shows
 * its figures for the same brand and filters at once, and reads them again
 * quietly. Each key names the read, the brand and the filters, so another
 * brand's or another range's figures never show under these.
 */
export interface ReadCache {
  /** What the read under `key` last brought back; undefined when nothing is kept. */
  get<T>(key: string): T | undefined;
  set(key: string, value: unknown): void;
  /**
   * Reads `key` with `fn`, or joins a read of it already on its way (two
   * tabs, or a tab and its filters, asking for the same thing); what it
   * brings back is kept.
   */
  read<T>(key: string, fn: () => Promise<T>): Promise<T>;
}

/**
 * Reads kept at most, the one read longest ago going first: a few filter
 * changes on each tab, with the brand's filter choices beside them. Citations
 * keeps four a filter choice (the overview, the gaps, the trend, the position),
 * and the Competitors page three a range (the ranking, the tone, the goal's topics).
 */
export const READ_CACHE_LIMIT = 60;

/** A read's key: its name, the brand, and what it was read for. */
export function readKey(...parts: unknown[]): string {
  return JSON.stringify(parts);
}

export function createReadCache(limit: number = READ_CACHE_LIMIT): ReadCache {
  const kept = new Map<string, unknown>();
  const reading = new Map<string, Promise<unknown>>();
  const set = (key: string, value: unknown) => {
    // Kept newest last: the first key is the one read longest ago.
    kept.delete(key);
    kept.set(key, value);
    while (kept.size > limit) kept.delete(kept.keys().next().value as string);
  };
  return {
    get: <T>(key: string) => kept.get(key) as T | undefined,
    set,
    read: <T>(key: string, fn: () => Promise<T>) => {
      const going = reading.get(key);
      if (going) return going as Promise<T>;
      const promise = fn().then(
        (value) => {
          reading.delete(key);
          set(key, value);
          return value;
        },
        (err: unknown) => {
          reading.delete(key);
          throw err;
        },
      );
      reading.set(key, promise);
      return promise;
    },
  };
}

let pageCache: ReadCache | null = null;

/**
 * The cache the Visibility layout keeps its tabs' reads in: one for the page
 * while the app is open, so Visibility left for another page (Prompts,
 * Content) and opened again shows what it read at once, and reads it again
 * quietly, as a tab change does. A full load starts a new one (signing out
 * is one). On the server, where a module is shared by every request, each
 * call has its own.
 */
export function pageReadCache(): ReadCache {
  if (typeof window === 'undefined') return createReadCache();
  return (pageCache ??= createReadCache());
}

/** Outside Visibility (a tab rendered on its own): nothing is kept, every read is its own. */
export const NO_READ_CACHE: ReadCache = {
  get: () => undefined,
  set: () => {},
  read: (_key, fn) => fn(),
};
