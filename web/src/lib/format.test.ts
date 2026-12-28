/**
 * format.test.ts
 *
 * The browser's default locale is simulated as Turkish (tr-TR), which uses "."
 * for thousands and "," for decimals — the setup where a prompt's 1,232
 * mentions used to read as "1.232" on the Prompts page.
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  formatCompactNumber,
  formatDate,
  formatDateTime,
  formatMoney,
  formatMonthDay,
  formatNumber,
  getFormatLocale,
  percentChange,
  setFormatLocale,
} from './format.js';

const toLocaleString = Number.prototype.toLocaleString;

beforeEach(() => {
  vi.spyOn(Number.prototype, 'toLocaleString').mockImplementation(function (
    this: number,
    locales?: Intl.LocalesArgument,
    options?: Intl.NumberFormatOptions,
  ) {
    return toLocaleString.call(this, locales ?? 'tr-TR', options);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

test('the simulated browser locale is Turkish', () => {
  expect((1232).toLocaleString()).toBe('1.232');
});

test('formatNumber uses English separators whatever the browser locale is', () => {
  expect(formatNumber(1232)).toBe('1,232');
  expect(formatNumber(1_234_567)).toBe('1,234,567');
  expect(formatNumber(1234.5)).toBe('1,234.5');
  expect(formatNumber(0)).toBe('0');
});

test('formatCompactNumber keeps decimals below 1,000 in English', () => {
  expect(formatCompactNumber(512.25)).toBe('512.25');
  expect(formatCompactNumber(999)).toBe('999');
});

test('formatCompactNumber abbreviates from 1,000 up', () => {
  expect(formatCompactNumber(1232)).toBe('1.2k');
  expect(formatCompactNumber(2_500_000)).toBe('2.5M');
  expect(formatCompactNumber(3_000_000_000)).toBe('3B');
});

test('formatCompactNumber moves up a unit when rounding reaches 1,000', () => {
  expect(formatCompactNumber(999_949)).toBe('999.9k');
  expect(formatCompactNumber(999_950)).toBe('1M');
  expect(formatCompactNumber(999_949_999)).toBe('999.9M');
  expect(formatCompactNumber(999_950_000)).toBe('1B');
});

test('dates read in English whatever the browser locale is', () => {
  const toLocaleDateString = Date.prototype.toLocaleDateString;
  const toLocaleStringDate = Date.prototype.toLocaleString;
  vi.spyOn(Date.prototype, 'toLocaleDateString').mockImplementation(function (
    this: Date,
    locales?: Intl.LocalesArgument,
    options?: Intl.DateTimeFormatOptions,
  ) {
    return toLocaleDateString.call(this, locales ?? 'tr-TR', options);
  });
  vi.spyOn(Date.prototype, 'toLocaleString').mockImplementation(function (
    this: Date,
    locales?: Intl.LocalesArgument,
    options?: Intl.DateTimeFormatOptions,
  ) {
    return toLocaleStringDate.call(this, locales ?? 'tr-TR', options);
  });
  // Midday UTC, so the day is the same in any timezone the tests run in.
  const iso = '2026-10-17T11:05:00.000Z';

  expect(new Date(iso).toLocaleDateString()).toBe('17.10.2026');
  expect(formatMonthDay(iso)).toBe('Oct 17');
  expect(formatDate(iso)).toBe('Oct 17, 2026');
  expect(formatDateTime(iso)).toMatch(/^Oct 17, 2026, \d{1,2}:05\s(AM|PM)$/);
});

test('formatMoney shows an amount whole in its currency, or as a number without one (#2140)', () => {
  expect(formatMoney(12000.5, 'USD')).toBe('$12,001');
  expect(formatMoney(900, 'EUR')).toBe('€900');
  expect(formatMoney(1500, null)).toBe('1,500');
  expect(formatMoney(900, 'ZZZZ')).toBe('900');
});

test('percentChange is the whole % change, or null with nothing before (#2140)', () => {
  expect(percentChange(128, 100)).toBe(28);
  expect(percentChange(50, 100)).toBe(-50);
  expect(percentChange(5, 0)).toBeNull();
  expect(percentChange(5, null)).toBeNull();
});

test('numbers, money and dates follow the interface language once it is set (LOC-002)', () => {
  const iso = '2026-10-17T11:05:00.000Z';
  try {
    setFormatLocale('de');
    expect(formatNumber(1234.5)).toBe('1.234,5');
    expect(formatMoney(12000.5, 'EUR')).toMatch(/^12\.001\s€$/);
    expect(formatDate(iso)).toBe('17. Okt. 2026');
    expect(formatCompactNumber(1_500_000)).toMatch(/1,5\sMio\./);

    // Turkish: "bin", never the "B" that reads as a billion.
    setFormatLocale('tr');
    expect(formatCompactNumber(7500)).toMatch(/^7,5\sbin$/);
    expect(formatCompactNumber(2_500_000)).toMatch(/^2,5\sMn$/);
    expect(formatCompactNumber(3_000_000_000)).toMatch(/^3\sMr$/);

    setFormatLocale('fr');
    expect(formatNumber(1234.5)).toMatch(/^1\s234,5$/);

    setFormatLocale('pt-BR');
    expect(formatNumber(1234.5)).toBe('1.234,5');

    // English, and the test language, keep en-US.
    setFormatLocale('en');
    expect(formatNumber(1234.5)).toBe('1,234.5');
    setFormatLocale('en-XA');
    expect(getFormatLocale()).toBe('en-US');
    expect(formatCompactNumber(1232)).toBe('1.2k');
  } finally {
    setFormatLocale('en');
  }
});

test('the server never keeps a language: concurrent requests would share it', () => {
  vi.stubGlobal('window', undefined);
  try {
    setFormatLocale('de');
    expect(getFormatLocale()).toBe('en-US');
    expect(formatNumber(1234.5)).toBe('1,234.5');
  } finally {
    vi.unstubAllGlobals();
  }
});

test('a locale passed in beats the one the page set', () => {
  expect(formatNumber(1234.5, 'de')).toBe('1.234,5');
  expect(formatDate('2026-10-17T11:05:00.000Z', 'de')).toBe('17. Okt. 2026');
  expect(formatMonthDay('2026-10-17T11:05:00.000Z', 'UTC', 'de')).toBe('17. Okt.');
});
