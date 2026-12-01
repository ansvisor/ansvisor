import { AsyncLocalStorage } from 'node:async_hooks';
import type { DataVersion } from './version';

/**
 * The API server's word that a brand's rollups are refreshed for its latest
 * run, which lets a pre-warm (prewarm.ts) store results inside the settling
 * window (version.ts, SETTLE_MS) instead of waiting it out.
 *
 * The settling window exists because the daily rollups are refreshed only
 * after a run's stamp: a result read in between would be kept under the new
 * data version with the old rollups. The server calls the pre-warm only once
 * that refresh (insights, citations and mentions rollups) has finished for
 * the stamp it wrote, and passes that stamp. The signal holds only while it
 * still describes the data:
 *
 *   - the brand's latest stamp (tracking_runs.completed_at) is that stamp:
 *     a later run that stamped since may still be refreshing its rollups
 *   - no answer is newer than that stamp: one that came after (a late
 *     answer, the next run's first) is not in the refreshed rollups, and the
 *     usual window applies to it
 *
 * Scoped to one call chain (AsyncLocalStorage) and one brand: only the
 * pre-warm route sets it, after its secret check. A plain module, so the
 * cache and the route can import it.
 */
export interface SettleSignal {
  brandId: string;
  /** The run stamp the server wrote, once that run's rollups were refreshed. */
  completedAt: string;
}

const store = new AsyncLocalStorage<SettleSignal>();

/** Run `fn` with `signal` in scope for every cached read it awaits. */
export function withSettleSignal<T>(signal: SettleSignal, fn: () => Promise<T>): Promise<T> {
  return store.run(signal, fn);
}

const instant = (at: string | null | undefined): number =>
  typeof at === 'string' && at ? Date.parse(at) : NaN;

/** Whether `signal` vouches for the brand's rollups at `version`, as the module comment says. */
export function signalSettles(
  signal: SettleSignal | null | undefined,
  brandId: string,
  version: Pick<DataVersion, 'resultAt' | 'completedAt'>,
): boolean {
  if (!signal || signal.brandId !== brandId) return false;
  const stamp = instant(signal.completedAt);
  const latest = instant(version.completedAt);
  // The same instant, however each side wrote it (Z or +00:00, digits).
  if (!Number.isFinite(stamp) || stamp !== latest) return false;
  if (version.resultAt === null) return true;
  const answer = instant(version.resultAt);
  return Number.isFinite(answer) && answer <= stamp;
}

/** signalSettles for the signal in scope, if any. */
export function settledBySignal(
  brandId: string,
  version: Pick<DataVersion, 'resultAt' | 'completedAt'>,
): boolean {
  return signalSettles(store.getStore(), brandId, version);
}
