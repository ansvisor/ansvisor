// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { matchesSearch } from './integration-search';

describe('matchesSearch', () => {
  it('finds every word in any text, whatever the case and accents', () => {
    expect(matchesSearch('power bi', ['Power BI', undefined])).toBe(true);
    expect(matchesSearch('WİX', ['Wix'])).toBe(true);
    expect(matchesSearch('gorunurluk', ['Görünürlük raporu'])).toBe(true);
    expect(matchesSearch('power tableau', ['Power BI'])).toBe(false);
  });

  it('holds everything for an empty search', () => {
    expect(matchesSearch('  ', ['Tableau'])).toBe(true);
  });
});
