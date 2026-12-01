import { describe, expect, it } from 'vitest';
import {
  MAX_BRAND_ALIASES,
  cleanBrandAliases,
  ownBrandNames,
  withoutBracketNote,
} from './brand-aliases.js';

describe('withoutBracketNote', () => {
  it('drops a note in round or square brackets', () => {
    expect(withoutBracketNote('Lacoste (Eren)')).toBe('Lacoste');
    expect(withoutBracketNote('Acme [TR] Store')).toBe('Acme Store');
    expect(withoutBracketNote('Acme')).toBe('Acme');
    expect(withoutBracketNote('(Eren)')).toBe('');
  });
});

describe('cleanBrandAliases', () => {
  it('trims, keeps each name once (case aside) and drops a letter alone or a non-name', () => {
    expect(cleanBrandAliases(['  Acme ', 'ACME', 'A', '', null, 'Acme  Store'])).toEqual([
      'Acme',
      'Acme Store',
    ]);
    expect(cleanBrandAliases(null)).toEqual([]);
  });

  it('keeps at most the limit, none too long', () => {
    const many = Array.from({ length: MAX_BRAND_ALIASES + 5 }, (_, i) => `Name ${i}`);
    expect(cleanBrandAliases(many)).toHaveLength(MAX_BRAND_ALIASES);
    expect(cleanBrandAliases(['x'.repeat(101)])).toEqual([]);
  });
});

describe('ownBrandNames', () => {
  it('is the name, the name without its note, then the other names, each once', () => {
    expect(
      ownBrandNames({ brandName: 'Lacoste (Eren)', aliases: ['lacoste', 'Lacoste Türkiye'] }),
    ).toEqual(['Lacoste (Eren)', 'Lacoste', 'Lacoste Türkiye']);
    expect(ownBrandNames({ brandName: 'Acme' })).toEqual(['Acme']);
    expect(ownBrandNames({ brandName: '' })).toEqual([]);
  });
});
