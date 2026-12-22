import { describe, expect, it } from 'vitest';
import { findDates, markupDay } from './dates.js';

const days = (text, language) => findDates(text, language).map((d) => d.day);

describe('findDates', () => {
  it.each([
    ['Updated 3 Dec 2026', '2026-12-03'],
    ['December 3rd, 2026', '2026-12-03'],
    ['Posted on Dec. 3, 2026', '2026-12-03'],
    ['2026-12-03', '2026-12-03'],
    ['on 2026-12-03T10:00:00Z', '2026-12-03'],
    ['Güncellendi: 3 Aralık 2026', '2026-12-03'],
    ['GÜNCELLEME: 3 ARALIK 2026', '2026-12-03'],
    ['Yayınlanma tarihi: 5 Mayıs 2026', '2026-05-05'],
    ['03.12.2026', '2026-12-03'],
    ['3. März 2026', '2026-03-03'],
    ['3 de diciembre de 2026', '2026-12-03'],
  ])('reads %s', (text, day) => {
    expect(days(text, 'en')).toEqual([day]);
  });

  it('reads a numeric date with a slash month first only in English', () => {
    expect(days('12/3/2026', 'en')).toEqual(['2026-12-03']);
    expect(days('12/3/2026', 'tr')).toEqual(['2026-03-12']);
    expect(days('25/3/2026', 'en')).toEqual(['2026-03-25']);
  });

  it.each(['© 2026 Acme', 'Laptops under $2000', '31.02.2026', 'march 2026', 'Version 1.2.2026x'])(
    'reads no date in %s',
    (text) => {
      expect(days(text, 'en')).toEqual([]);
    },
  );

  it('gives where each date is in the original text', () => {
    const text = 'İlk: 1 Ocak 2025 · Son: 2 Şubat 2026';
    const found = findDates(text, 'tr');
    expect(found.map((d) => text.slice(d.index, d.index + d.length))).toEqual([
      '1 Ocak 2025',
      '2 Şubat 2026',
    ]);
  });
});

describe('markupDay', () => {
  it('reads the calendar day a markup date names, in its own time zone', () => {
    expect(markupDay('2026-12-03T23:30:00-05:00')).toBe('2026-12-03');
    expect(markupDay('Dec 3, 2026')).toBe('2026-12-03');
    expect(markupDay('soon')).toBeNull();
    expect(markupDay(undefined)).toBeNull();
  });
});
