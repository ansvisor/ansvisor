import { CATALOG_READ_STALE_MS } from '@/lib/catalog';

/**
 * The catalog reads this browser started and waits for (00656): a feed
 * added in Settings › Integrations › Product catalog is read in the
 * background, and the dashboard says when it's done on whatever page the
 * person is on (CatalogReadFinished). Kept in localStorage, so a reload or
 * another tab still knows; only ids and times, nothing of the catalog.
 */

export interface CatalogReadWait {
  sourceId: string;
  brandId: string;
  /** When this browser started it (ms). */
  at: number;
  /** The source's last_synced_at when it started: a newer one means the read is done. */
  before: string | null;
}

const KEY = 'ansvisor.catalogReads';
/** Said on this window when the list changes; other tabs hear `storage`. */
export const CATALOG_READS_EVENT = 'ansvisor:catalog-reads';

function save(waits: CatalogReadWait[]) {
  try {
    if (waits.length) window.localStorage.setItem(KEY, JSON.stringify(waits));
    else window.localStorage.removeItem(KEY);
  } catch {
    // Storage off (a private window): nothing waits, the card still shows its reads.
  }
  window.dispatchEvent(new Event(CATALOG_READS_EVENT));
}

const isWait = (w: unknown): w is CatalogReadWait =>
  typeof w === 'object' &&
  w !== null &&
  typeof (w as CatalogReadWait).sourceId === 'string' &&
  typeof (w as CatalogReadWait).brandId === 'string' &&
  typeof (w as CatalogReadWait).at === 'number' &&
  ((w as CatalogReadWait).before === null || typeof (w as CatalogReadWait).before === 'string');

/** The reads waited for, without those older than CATALOG_READ_STALE_MS (`now` in ms). */
export function catalogReadWaits(now = Date.now()): CatalogReadWait[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]');
    return (Array.isArray(parsed) ? parsed : [])
      .filter(isWait)
      .filter((w) => now - w.at <= CATALOG_READ_STALE_MS);
  } catch {
    return [];
  }
}

/** Waits for a read this browser just started (`at` now, by default): one wait per source. */
export function waitForCatalogRead(wait: Omit<CatalogReadWait, 'at'> & { at?: number }) {
  const kept: CatalogReadWait = { ...wait, at: wait.at ?? Date.now() };
  save([...catalogReadWaits().filter((w) => w.sourceId !== kept.sourceId), kept]);
}

/** Stops waiting for these sources' reads. */
export function stopWaitingForCatalogReads(sourceIds: readonly string[]) {
  const done = new Set(sourceIds);
  save(catalogReadWaits().filter((w) => !done.has(w.sourceId)));
}

/** How a source's read waited for stands, from its row as read now. */
export function catalogReadState(
  wait: CatalogReadWait,
  row: { syncStartedAt: string | null; lastSyncedAt: string | null } | null,
): 'gone' | 'reading' | 'done' {
  if (!row) return 'gone';
  if (row.syncStartedAt) return 'reading';
  return row.lastSyncedAt && row.lastSyncedAt !== wait.before ? 'done' : 'reading';
}
