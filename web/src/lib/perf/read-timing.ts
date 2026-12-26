import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Per-request read timing: how long each section of a read took, so a slow
 * page shows which part is slow. A plain module (not 'use server'), so the
 * actions and routes can import it.
 *
 * A route opens a collector with `withReadTiming`; anything it awaits can wrap
 * a section in `timed(label, fn)`, which records into that request's collector
 * through AsyncLocalStorage. Outside a collector (a server action called from
 * elsewhere, a script, a test) `timed` only runs `fn`. Timing never throws and
 * never changes what `fn` returns or throws.
 */

/**
 * What the Visibility result cache (lib/visibility-cache) did for a read:
 * served it (hit), computed and stored it (miss), was switched off for it
 * (off), or read live without storing (skip, with the reason).
 */
export type CacheStatus = 'hit' | 'miss' | 'off' | 'skip';

export interface ReadCache {
  status: CacheStatus;
  /** Why a read was skipped: window, settling, partial, empty, size, access, error. */
  reason?: string;
  /** The result's JSON size, when it was computed for the cache. */
  jsonBytes?: number;
  /** The stored (compressed) entry's size, when it was computed for the cache. */
  storedBytes?: number;
}

export interface ReadTiming {
  /** Milliseconds per section label. A label recorded twice keeps the longer. */
  sections: Record<string, number>;
  /** Labels whose section threw (even when a caller then fell back). */
  failed: string[];
  /** The result cache's outcome, when the read went through it. */
  cache?: ReadCache;
}

const store = new AsyncLocalStorage<ReadTiming>();

export function createReadTiming(): ReadTiming {
  return { sections: {}, failed: [] };
}

/** Run `fn` with `timing` as the collector for every `timed` it awaits. */
export function withReadTiming<T>(timing: ReadTiming, fn: () => Promise<T>): Promise<T> {
  return store.run(timing, fn);
}

/**
 * Record a section that isn't one function's run, from `started`
 * (performance.now()) to now. Never throws.
 */
export function recordSection(label: string, started: number): void {
  record(label, started, true);
}

function record(label: string, started: number, ok: boolean): void {
  try {
    const timing = store.getStore();
    if (!timing) return;
    const ms = Math.round(performance.now() - started);
    timing.sections[label] = Math.max(timing.sections[label] ?? 0, ms);
    if (!ok && !timing.failed.includes(label)) timing.failed.push(label);
  } catch {
    // Timing is best effort: never let it reach the read.
  }
}

/** Record the result cache's outcome in the request's collector, if any. Never throws. */
export function recordCache(cache: ReadCache): void {
  try {
    const timing = store.getStore();
    if (timing) timing.cache = cache;
  } catch {
    // Best effort, as record().
  }
}

/** Run one section of a read, recording how long it took in the request's collector. */
export async function timed<T>(label: string, fn: () => Promise<T> | T): Promise<T> {
  if (!store.getStore()) return fn();
  const started = performance.now();
  try {
    const value = await fn();
    record(label, started, true);
    return value;
  } catch (err) {
    record(label, started, false);
    throw err;
  }
}

/** A read over this in total, or a section over SLOW_SECTION_MS, is slow. */
export const SLOW_TOTAL_MS = 4000;
export const SLOW_SECTION_MS = 2000;

export function isSlow(totalMs: number, sections: Record<string, number>): boolean {
  return totalMs > SLOW_TOTAL_MS || Object.values(sections).some((ms) => ms > SLOW_SECTION_MS);
}

/** Server-Timing names are HTTP tokens: anything else becomes `_`. */
const token = (label: string) => label.replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 64) || '_';

/** A `Server-Timing` header value: `total;dur=…` first, then each section. */
export function serverTiming(totalMs: number, timing: ReadTiming): string {
  const parts = [`total;dur=${Math.round(totalMs)}`];
  try {
    for (const [label, ms] of Object.entries(timing.sections)) {
      parts.push(`${token(label)};dur=${ms}`);
    }
    if (timing.cache) parts.push(`cache;desc=${token(timing.cache.status)}`);
  } catch {
    // Best effort, as record().
  }
  return parts.join(', ');
}
