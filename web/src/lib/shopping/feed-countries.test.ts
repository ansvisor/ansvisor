import { describe, expect, it } from 'vitest';
import { COUNTRY_CURRENCIES } from './country-currencies';
import {
  COUNTRY_EXAMPLES,
  checkCountries,
  feedCountries,
  isFeedCountry,
  meantCountry,
  type CountryProduct,
} from './feed-countries';

/** The feed's country rules (#3856), shared with the free feed checker (#3857). */

const product = (
  id: string,
  countries: string[] | null,
  currency: string | null = 'USD',
): CountryProduct => ({
  id,
  title: `Boot ${id}`,
  offers: countries && [{ countries, currency, price: 79 }],
});

describe('the country list', () => {
  it('has every ISO 3166-1 country once, its codes and currencies well formed', () => {
    const codes = Object.keys(COUNTRY_CURRENCIES);
    expect(codes).toHaveLength(249);
    expect(codes.filter((code) => !/^[A-Z]{2}$/.test(code))).toEqual([]);
    const known = new Set(Intl.supportedValuesOf('currency'));
    const odd = Object.values(COUNTRY_CURRENCIES)
      .flat()
      .filter((currency) => !/^[A-Z]{3}$/.test(currency));
    expect(odd).toEqual([]);
    expect(COUNTRY_CURRENCIES.DE.every((currency) => known.has(currency))).toBe(true);
  });
});

describe('meantCountry', () => {
  it('gives the right code when only one country can be meant', () => {
    expect(meantCountry('UK')).toBe('GB');
    expect(meantCountry('us')).toBe('US');
    expect(meantCountry('uk')).toBe('GB');
    expect(meantCountry('USA')).toBe('US');
  });

  it("doesn't guess: a group, a name or a word gives none", () => {
    for (const code of ['EU', 'Germany', 'worldwide', 'XX', 'constructor']) {
      expect(meantCountry(code), code).toBeNull();
      expect(isFeedCountry(code), code).toBe(false);
    }
  });
});

describe('checkCountries', () => {
  it('says when an item names no country', () => {
    expect(checkCountries({ countries: [], currency: 'USD' })).toEqual({
      missing: true,
      invalid: [],
      mismatched: [],
      valid: [],
    });
    expect(checkCountries({ countries: [' '], currency: 'EUR' }).missing).toBe(true);
  });

  it("marks UK and us wrong, with the right code, and doesn't check their currency", () => {
    expect(checkCountries({ countries: ['UK', 'us', 'EU'], currency: 'USD' })).toEqual({
      missing: false,
      invalid: [
        { code: 'UK', meant: 'GB' },
        { code: 'us', meant: 'US' },
        { code: 'EU', meant: null },
      ],
      mismatched: [],
      valid: [],
    });
  });

  it('names the countries where the currency is not used, and no other', () => {
    const { mismatched, invalid } = checkCountries({ countries: ['US', 'DE'], currency: 'USD' });
    expect(mismatched).toEqual(['DE']);
    expect(invalid).toEqual([]);
    expect(checkCountries({ countries: ['DE'], currency: 'EUR' }).mismatched).toEqual([]);
  });

  it('takes every currency of a country that uses several, and a price with none', () => {
    expect(checkCountries({ countries: ['PA'], currency: 'PAB' }).mismatched).toEqual([]);
    expect(checkCountries({ countries: ['PA'], currency: 'USD' }).mismatched).toEqual([]);
    expect(checkCountries({ countries: ['DE'], currency: null }).mismatched).toEqual([]);
    expect(checkCountries({ countries: ['AQ'], currency: 'USD' }).mismatched).toEqual([]);
  });
});

describe('feedCountries', () => {
  it('counts products under each problem, with a few of them', () => {
    const read = feedCountries([
      product('a', ['US']),
      product('b', ['US', 'CA']),
      product('c', []),
      product('d', ['UK']),
      product('e', ['UK', 'us']),
      product('f', ['DE']),
    ]);
    expect(read).toMatchObject({ checked: 6, ok: 1, unread: 0, notGiven: 0 });
    expect(read.countries).toEqual([
      { code: 'US', products: 2 },
      { code: 'CA', products: 1 },
      { code: 'DE', products: 1 },
    ]);
    expect(read.missing).toEqual({ products: 1, examples: [{ id: 'c', title: 'Boot c' }] });
    expect(read.invalid).toEqual({
      products: 2,
      codes: [
        { code: 'UK', meant: 'GB', products: 2, example: { id: 'd', title: 'Boot d' } },
        { code: 'us', meant: 'US', products: 1, example: { id: 'e', title: 'Boot e' } },
      ],
    });
    // US + CA at one USD price: Canada is worth a look too.
    expect(read.mismatched.products).toBe(2);
    expect(read.mismatched.examples[1]).toEqual({
      id: 'f',
      title: 'Boot f',
      countries: ['DE'],
      price: 79,
      currency: 'USD',
    });
  });

  it('counts a product once, whichever of its items has the problem', () => {
    const read = feedCountries([
      {
        id: 'a',
        title: 'Boot',
        offers: [
          { countries: ['US'], currency: 'USD' },
          { countries: [], currency: 'USD' },
          { countries: [], currency: 'EUR' },
        ],
      },
    ]);
    expect(read.missing.products).toBe(1);
    expect(read.ok).toBe(0);
    expect(read.countries).toEqual([{ code: 'US', products: 1 }]);
  });

  it('keeps a few examples, by title', () => {
    const many = Array.from({ length: 9 }, (_, i) => product(String(9 - i), []));
    const { missing } = feedCountries(many);
    expect(missing.products).toBe(9);
    expect(missing.examples.map((p) => p.id)).toEqual(['1', '2', '3'].slice(0, COUNTRY_EXAMPLES));
  });

  it('never counts a product that was not checked as missing a country', () => {
    const read = feedCountries([
      { ...product('a', null), unchecked: 'unread' },
      { ...product('b', null), unchecked: 'source' },
    ]);
    expect(read).toMatchObject({ checked: 0, unread: 1, notGiven: 1 });
    expect(read.missing.products).toBe(0);
  });
});
