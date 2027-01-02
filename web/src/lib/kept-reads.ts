/**
 * What a page last read, kept so it opens with it at once while it is read
 * again behind (useKeptRead): from tab to tab and page to page in memory, and
 * over a refresh in the browser tab's own storage. Gone with the browser tab,
 * and at sign-out.
 *
 * A key starts with who reads, then the read's name, the brand and what it was
 * read for, so nothing shows for another person, brand or period. Only plain
 * JSON is kept: no Date, Map or Set.
 */

const PREFIX = 'kept-read:';
/** After a refresh, older than this isn't shown: the page loads as on a first visit. */
const MAX_AGE_MS = 12 * 60 * 60_000;
/** Kept in memory at most, the one written longest ago going first. */
const MAX_KEPT = 100;
/** A read larger than this stays in memory alone: browsers keep about 5 MB in all. */
const MAX_STORED_CHARS = 1_500_000;

const memory = new Map<string, unknown>();
/** How often each key was changed by hand (`updateKept`). */
const changes = new Map<string, number>();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

export function subscribeKept(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function store(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    // Storage blocked by the browser: memory does for tab changes.
    return null;
  }
}

const storedKeys = (from: Storage) =>
  Array.from({ length: from.length }, (_, i) => from.key(i)).filter((key): key is string =>
    Boolean(key?.startsWith(PREFIX)),
  );

function write(key: string, value: unknown) {
  const to = store();
  if (!to) return;
  const text = JSON.stringify({ at: Date.now(), value });
  try {
    to.removeItem(PREFIX + key);
    if (text.length <= MAX_STORED_CHARS) to.setItem(PREFIX + key, text);
  } catch {
    // Full: the others make room for what is on screen.
    try {
      storedKeys(to).forEach((other) => to.removeItem(other));
      to.setItem(PREFIX + key, text);
    } catch {
      // Not kept over a refresh, then.
    }
  }
}

/** What is kept under `key`; undefined when nothing is. The same object until it changes. */
export function peekKept<T>(key: string): T | undefined {
  if (memory.has(key)) return memory.get(key) as T;
  const from = store();
  if (!from) return undefined;
  try {
    const text = from.getItem(PREFIX + key);
    if (!text) return undefined;
    const { at, value } = JSON.parse(text) as { at: number; value: T };
    if (!(Date.now() - at < MAX_AGE_MS)) {
      from.removeItem(PREFIX + key);
      return undefined;
    }
    memory.set(key, value);
    return value;
  } catch {
    return undefined;
  }
}

/** Keeps `value` under `key`; with `stored` false, only while the app is open. */
export function setKept(key: string, value: unknown, stored = true): void {
  // The same answer again draws nothing anew.
  const was = memory.get(key);
  const same = was !== undefined && JSON.stringify(was) === JSON.stringify(value);
  memory.delete(key);
  memory.set(key, same ? was : value);
  while (memory.size > MAX_KEPT) memory.delete(memory.keys().next().value as string);
  if (stored) write(key, value);
  else store()?.removeItem(PREFIX + key);
  tell();
}

/** A change made on the page, on top of what is kept: a read on its way won't undo it. */
export function updateKept<T>(key: string, change: (value: T) => T): void {
  const was = peekKept<T>(key);
  if (was === undefined) return;
  changes.set(key, changesOf(key) + 1);
  setKept(key, change(was));
}

export function changesOf(key: string): number {
  return changes.get(key) ?? 0;
}

/** Forgets what is kept under `key`, or everything (signing out). */
export function forgetKept(key?: string): void {
  const from = store();
  if (key === undefined) {
    memory.clear();
    if (from) storedKeys(from).forEach((stored) => from.removeItem(stored));
  } else {
    memory.delete(key);
    from?.removeItem(PREFIX + key);
  }
  tell();
}
