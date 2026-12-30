import { describe, expect, it } from 'vitest';
import {
  languageListWindow,
  languageRowsToShow,
  otherShare,
  parseAnswerLanguages,
  parseOtherLanguage,
} from './answer-language';

describe('answer language', () => {
  it('reads the function’s rows, and null without any', () => {
    expect(parseAnswerLanguages(null)).toBeNull();
    expect(
      parseAnswerLanguages({
        counted_from: '2026-12-28',
        read: 300,
        other: 22,
        rows: [{ platform: 'gemini-web', region: 'TR', read: 120, other: 22 }, { platform: 'x' }],
      }),
    ).toEqual({
      countedFrom: '2026-12-28',
      read: 300,
      other: 22,
      rows: [
        { platform: 'gemini-web', region: 'TR', read: 120, other: 22 },
        { platform: 'x', region: null, read: 0, other: 0 },
      ],
    });
    expect(parseOtherLanguage('en')).toBe('en');
    expect(parseOtherLanguage(null)).toBeNull();
  });

  it('shows only the platforms and markets worth a look', () => {
    const row = (read: number, other: number) => ({ platform: 'p', region: null, read, other });
    expect(languageRowsToShow([row(120, 22)])).toHaveLength(1);
    // Too few answers, a stray one, a share next to nothing.
    expect(languageRowsToShow([row(10, 5), row(30, 2), row(1000, 20)])).toEqual([]);
    expect(otherShare(row(0, 0))).toBe(0);
  });

  it('lists the same window it counted', () => {
    const now = Date.parse('2026-12-30T09:30:00Z');
    const back = (days: number) => new Date(now - days * 86_400_000).toISOString();
    expect(languageListWindow({ from: back(7) }, now)).toEqual({
      days: { dayFrom: '2026-12-24', dayTo: '2026-12-30' },
    });
    expect(languageListWindow({ from: back(1) }, now)).toEqual({ dateFrom: back(1) });
    expect(
      languageListWindow({ from: '2026-12-01T00:00:00.000Z', to: '2026-12-07T23:59:59.999Z' }, now),
    ).toEqual({ days: { dayFrom: '2026-12-01', dayTo: '2026-12-07' } });
  });
});
