/**
 * The dashboard's last reads, kept in the browser's memory so a page opened
 * again from the sidebar shows what it showed before at once, instead of
 * skeletons, while it reads again in the background (stale while
 * revalidate). Nothing is written to storage: a reload or a sign-out (a full
 * page load) empties it.
 *
 * Every key starts with the brand it belongs to (`readKey`), so one brand's
 * reads never show for another. An entry older than MAX_AGE_MS isn't served:
 * the page loads as on a first visit.
 */

const MAX_AGE_MS = 30 * 60_000;
const MAX_ENTRIES = 200;

const entries = new Map<string, { value: unknown; at: number }>();

/** A cache key: the brand, the read's name and its arguments. */
export function readKey(brandId: string, name: string, ...args: unknown[]): string {
  return JSON.stringify([brandId, name, ...args]);
}

/** The value last kept under `key`, if it is recent enough. */
export function peekRead<T>(key: string, now = Date.now()): T | undefined {
  const entry = entries.get(key);
  if (!entry) return undefined;
  if (now - entry.at > MAX_AGE_MS) {
    entries.delete(key);
    return undefined;
  }
  return entry.value as T;
}

/** Keep `value` under `key`; the oldest entry leaves once there are too many. */
export function rememberRead<T>(key: string, value: T, now = Date.now()): T {
  entries.delete(key);
  entries.set(key, { value, at: now });
  if (entries.size > MAX_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest !== undefined) entries.delete(oldest);
  }
  return value;
}

/** Forget every read, or one brand's. */
export function forgetReads(brandId?: string): void {
  if (brandId === undefined) {
    entries.clear();
    return;
  }
  const prefix = JSON.stringify([brandId]).slice(0, -1) + ',';
  for (const key of [...entries.keys()]) if (key.startsWith(prefix)) entries.delete(key);
}
