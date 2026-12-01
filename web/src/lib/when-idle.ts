/**
 * The page's own reads go first. Server actions called from the browser run
 * one at a time, in the order they were called, so a read the menu makes on
 * every page (its dots, the AI usage meter) would otherwise queue ahead of
 * the page's data and hold it up. Those wait for the browser to be idle,
 * which is after the page's first reads have been asked for.
 */

/** The longest a background read waits for the browser to be idle. */
export const IDLE_WAIT_MS = 3_000;

/** Runs `run` once the browser is idle (or after `timeoutMs`); returns its cancel. */
export function whenIdle(run: () => void, timeoutMs = IDLE_WAIT_MS): () => void {
  if (typeof window === 'undefined') return () => {};
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(run, { timeout: timeoutMs });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(run, timeoutMs / 2);
  return () => window.clearTimeout(id);
}
