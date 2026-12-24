import { describe, expect, it } from 'vitest';
import { dataSourceCount, suggestionFrom } from './suggestion-source';

describe('suggestionFrom', () => {
  const none = { categories: [], products: [], pages: [] };
  it('asks every source by default, the catalog alone, or the ids picked', () => {
    expect(suggestionFrom('all', none)).toBeUndefined();
    expect(suggestionFrom('catalog', none)).toEqual({ source: 'catalog' });
    expect(
      suggestionFrom('picked', {
        categories: [{ id: 'c1', name: 'Tents' }],
        products: [{ id: 'p1', title: 'Trail 2P Tent' }],
        pages: [{ path: '/pricing' }],
      }),
    ).toEqual({ source: 'picked', categoryIds: ['c1'], productIds: ['p1'], pages: ['/pricing'] });
  });

  it('asks every source when nothing is picked', () => {
    expect(suggestionFrom('picked', none)).toBeUndefined();
  });

  it('asks one data source alone', () => {
    for (const source of ['gsc', 'ga', 'fanout', 'follow_up'] as const) {
      expect(suggestionFrom(source, none)).toEqual({ source });
    }
  });
});

describe('dataSourceCount', () => {
  it('reads each source, follow-ups by their own key, and none before the counts', () => {
    const counts = { gsc: 3, ga: null, fanout: 120, followUp: 7 };
    expect(dataSourceCount(counts, 'gsc')).toBe(3);
    expect(dataSourceCount(counts, 'ga')).toBeNull();
    expect(dataSourceCount(counts, 'fanout')).toBe(120);
    expect(dataSourceCount(counts, 'follow_up')).toBe(7);
    expect(dataSourceCount(null, 'fanout')).toBeNull();
  });
});
