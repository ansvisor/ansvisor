import { describe, expect, it } from 'vitest';
import { suggestionFrom } from './suggestion-source';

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
});
