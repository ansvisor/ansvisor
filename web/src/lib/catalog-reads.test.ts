import { beforeEach, describe, expect, it } from 'vitest';
import {
  catalogReadState,
  catalogReadWaits,
  stopWaitingForCatalogReads,
  waitForCatalogRead,
} from './catalog-reads';

/** The catalog reads this browser waits for (00656), kept in localStorage. */

const wait = (sourceId: string, at = Date.now()) => ({
  sourceId,
  brandId: 'b1',
  at,
  before: null,
});

beforeEach(() => window.localStorage.clear());

describe('catalog read waits', () => {
  it('keeps one wait per source, and drops those settled', () => {
    waitForCatalogRead(wait('s1'));
    waitForCatalogRead(wait('s2'));
    waitForCatalogRead(wait('s1'));
    expect(catalogReadWaits().map((w) => w.sourceId)).toEqual(['s2', 's1']);
    stopWaitingForCatalogReads(['s1', 's2']);
    expect(catalogReadWaits()).toEqual([]);
    expect(window.localStorage.getItem('ansvisor.catalogReads')).toBeNull();
  });

  it('forgets a wait older than 15 minutes, and anything unreadable', () => {
    const now = Date.now();
    waitForCatalogRead(wait('old', now - 16 * 60_000));
    waitForCatalogRead(wait('new', now));
    expect(catalogReadWaits(now).map((w) => w.sourceId)).toEqual(['new']);
    window.localStorage.setItem('ansvisor.catalogReads', '{not json');
    expect(catalogReadWaits()).toEqual([]);
    window.localStorage.setItem('ansvisor.catalogReads', JSON.stringify([{ sourceId: 1 }]));
    expect(catalogReadWaits()).toEqual([]);
  });

  it('says a read is done once its row has a newer sync and no read mark', () => {
    const w = { ...wait('s1'), before: '2026-12-22T09:00:00Z' };
    expect(catalogReadState(w, null)).toBe('gone');
    expect(
      catalogReadState(w, { syncStartedAt: '2026-12-22T10:00:00Z', lastSyncedAt: w.before }),
    ).toBe('reading');
    // Not started yet: the row is as it was.
    expect(catalogReadState(w, { syncStartedAt: null, lastSyncedAt: w.before })).toBe('reading');
    expect(catalogReadState(w, { syncStartedAt: null, lastSyncedAt: '2026-12-22T10:01:00Z' })).toBe(
      'done',
    );
  });
});
