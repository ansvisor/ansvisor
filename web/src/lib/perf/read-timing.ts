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

export interface ReadTiming {
  /** Milliseconds per section label. A label recorded twice keeps the longer. */
  sections: Record<string, number>;
  /** Labels whose section threw (even when a caller then fell back). */
  failed: string[];
}

const store = new AsyncLocalStorage<ReadTiming>();

export function createReadTiming(): ReadTiming {
  return { sections: {}, failed: [] };
}

/** Run `fn` with `timing` as the collector for every `timed` it awaits. */
export function withReadTiming<T>(timing: ReadTiming, fn: () => Promise<T>): Promise<T> {
  return store.run(timing, fn);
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
  } catch {
    // Best effort, as record().
  }
  return parts.join(', ');
}
