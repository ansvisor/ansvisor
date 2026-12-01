/**
 * What AI Traffic's tabs read, kept while the page is open (owner, 30 Nov
 * 2026): back on a tab, it shows what it read a moment ago at once rather
 * than reading it again. Kept per read and its arguments (brand, range,
 * options), for a few minutes. A change on the page (a connection, tracked
 * prompts or queries, the AI bots) forgets it all, and so does leaving it.
 *
 * Apart from traffic-reads.ts, which keeps what it reads here: a section
 * peeks here as it mounts, to start on the data it already has.
 */

/** How long a read is kept. */
export const TRAFFIC_READ_KEEP_MS = 5 * 60_000;
/** The most reads kept: the oldest go first. */
const KEEP_MAX = 60;

const kept = new Map<string, { at: number; data: unknown }>();
// Bumped by forget: a read sent before it doesn't keep what it brings back.
let generation = 0;

function keyOf(name: string, args: readonly unknown[]): string {
  return `${name}|${JSON.stringify(args)}`;
}

/** The data `name` read with these arguments, while kept; else undefined. */
export function peekTrafficRead<T>(name: string, args: readonly unknown[]): T | undefined {
  const key = keyOf(name, args);
  const hit = kept.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at > TRAFFIC_READ_KEEP_MS) {
    kept.delete(key);
    return undefined;
  }
  return hit.data as T;
}

/** The generation a read starts in, handed back to keepTrafficRead. */
export function trafficReadGeneration(): number {
  return generation;
}

/** Keeps what a read brought back, unless the page forgot since it was sent. */
export function keepTrafficRead(
  name: string,
  args: readonly unknown[],
  data: unknown,
  startedIn: number,
): void {
  if (data === undefined || startedIn !== generation) return;
  const key = keyOf(name, args);
  kept.delete(key);
  kept.set(key, { at: Date.now(), data });
  while (kept.size > KEEP_MAX) {
    const oldest = kept.keys().next().value;
    if (oldest === undefined) break;
    kept.delete(oldest);
  }
}

/** Forgets every kept read: the page changed something, or was left. */
export function forgetTrafficReads(): void {
  kept.clear();
  generation += 1;
}

/** A section's first state from a kept read: `as(data)`, or null without one. */
export function fromKeptRead<T, S>(
  name: string,
  args: readonly unknown[],
  as: (data: T) => S,
): S | null {
  const data = peekTrafficRead<T>(name, args);
  return data === undefined ? null : as(data);
}
