/**
 * A short server-side memory of Tracked Prompts' reads (Scale PR 5), so a
 * large brand's table can page, search and sort on the server without
 * reading every prompt and every figure again at each click.
 *
 * Per server instance, per signed-in person (reads go through their session,
 * so RLS decided what they hold), brand and window. An entry lives a minute;
 * a read in flight is shared, and a failed one is forgotten at once.
 */

export const READ_CACHE_MS = 60_000;
const MAX_ENTRIES = 100;

const entries = new Map<string, { at: number; value: Promise<unknown> }>();

export function cachedRead<T>(key: string, read: () => Promise<T>, now = Date.now()): Promise<T> {
  const hit = entries.get(key);
  if (hit && now - hit.at < READ_CACHE_MS) return hit.value as Promise<T>;
  const value = read();
  entries.set(key, { at: now, value });
  value.catch(() => {
    if (entries.get(key)?.value === value) entries.delete(key);
  });
  // Oldest first: a Map keeps insertion order.
  while (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value as string);
  return value;
}

/** Drops a brand's entries, for a read that must see a change just made. */
export function forgetBrandReads(brandId: string): void {
  for (const key of entries.keys()) if (key.includes(`|${brandId}|`)) entries.delete(key);
}

/** The key of one read: who reads, which brand, which read and its options. */
export function readCacheKey(userId: string, brandId: string, read: string, options: unknown) {
  return `${userId}|${brandId}|${read}|${JSON.stringify(options ?? null)}`;
}
