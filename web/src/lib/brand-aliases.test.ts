import { describe, expect, it } from 'vitest';
import {
  MAX_BRAND_ALIASES,
  cleanBrandAliases,
  parseBrandAliases,
  sameBrandAliases,
} from './brand-aliases';

describe('brand other names (00575)', () => {
  it('reads the comma-separated field as names, each once, none a letter alone', () => {
    expect(parseBrandAliases(' Acme Inc., acme inc. ,A, Acme  Store,, ')).toEqual([
      'Acme Inc.',
      'Acme Store',
    ]);
    expect(parseBrandAliases('')).toEqual([]);
    // The comma of Arabic, Japanese and Chinese keyboards too.
    expect(parseBrandAliases('ナイキ、Nike Japan')).toEqual(['ナイキ', 'Nike Japan']);
  });

  it('keeps at most the limit, none too long, and nothing but text', () => {
    const many = Array.from({ length: MAX_BRAND_ALIASES + 3 }, (_, i) => `Name ${i}`);
    expect(cleanBrandAliases(many)).toHaveLength(MAX_BRAND_ALIASES);
    expect(cleanBrandAliases(['x'.repeat(101), 42, null])).toEqual([]);
  });

  it('compares two lists name by name', () => {
    expect(sameBrandAliases(['Acme'], ['Acme'])).toBe(true);
    expect(sameBrandAliases(['Acme'], ['ACME'])).toBe(false);
    expect(sameBrandAliases([], ['Acme'])).toBe(false);
  });
});
