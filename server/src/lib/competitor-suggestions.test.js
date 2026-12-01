import { describe, expect, it } from 'vitest';
import { uniqueCompetitors } from './competitor-suggestions.js';

/** Setup's competitor suggestions, each company once (Lacoste setup, 1 Dec 2026). */

const lacoste = { brandName: 'Lacoste', website: 'www.lacoste.com.tr' };

describe('uniqueCompetitors', () => {
  it('keeps a company once when it comes back as a leader and a local rival', () => {
    const list = uniqueCompetitors(
      [
        { name: 'Ralph Lauren', domain: 'ralphlauren.com' },
        { name: 'Tommy Hilfiger', domain: 'tommy.com' },
        { name: 'Ralph Lauren', domain: 'ralphlauren.com.tr' },
        { name: 'TOMMY HILFIGER Türkiye', domain: 'www.tommy.com' },
        { name: 'U.S. Polo Assn.', domain: 'uspoloassn.com.tr' },
        { name: 'US Polo Assn', domain: 'https://uspoloassn.com.tr/' },
        { name: 'Beymen Club', domain: 'beymen.com' },
      ],
      lacoste,
    );
    expect(list.map((c) => c.name)).toEqual([
      'Ralph Lauren',
      'Tommy Hilfiger',
      'U.S. Polo Assn.',
      'Beymen Club',
    ]);
  });

  it('leaves the brand itself out, by its name or its site', () => {
    const list = uniqueCompetitors(
      [
        { name: 'Lacoste', domain: 'lacoste.com' },
        { name: 'Lacoste Türkiye', domain: 'lacoste.com.tr' },
        { name: 'Gant', domain: 'gant.com.tr' },
      ],
      lacoste,
    );
    expect(list).toEqual([{ name: 'Gant', domain: 'gant.com.tr' }]);
  });

  it('matches names without their accents and keeps ones with no domain', () => {
    const list = uniqueCompetitors([
      { name: 'Vakkorama', domain: '' },
      { name: 'VAKKORAMA', domain: '' },
      { name: 'Mudo', domain: '' },
      { name: 'Müdo', domain: 'mudo.com.tr' },
      { name: '  ', domain: 'nameless.com' },
    ]);
    expect(list.map((c) => c.name)).toEqual(['Vakkorama', 'Mudo']);
  });

  it('is empty for no suggestions', () => {
    expect(uniqueCompetitors(undefined)).toEqual([]);
    expect(uniqueCompetitors([], lacoste)).toEqual([]);
  });
});
