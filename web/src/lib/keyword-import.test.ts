/**
 * keyword-import.test.ts (#3645)
 *
 * Reading a keyword file: its bytes (UTF-8, UTF-16, Windows-1254), its cells
 * (CSV, TSV, a plain list), the keyword and volume columns exports name, the
 * volume cells they write, repeats and the row limit.
 */

import { describe, expect, test } from 'vitest';
import {
  MAX_KEYWORD_LENGTH,
  MAX_KEYWORD_ROWS,
  decodeKeywordBytes,
  keywordCells,
  keywordKey,
  parseVolume,
  readKeywordText,
  readKeywords,
} from './keyword-import';

const utf8 = (s: string) => new TextEncoder().encode(s);

describe('decodeKeywordBytes', () => {
  test('reads UTF-8, with or without its mark', () => {
    expect(decodeKeywordBytes(utf8('çadır fiyatları'))).toBe('çadır fiyatları');
    expect(decodeKeywordBytes(new Uint8Array([0xef, 0xbb, 0xbf, ...utf8('ışık')]))).toBe('ışık');
  });

  test('reads UTF-16 by its mark, little and big endian', () => {
    const le = new Uint8Array([0xff, 0xfe, 0x6b, 0x00, 0x31, 0x01]); // "kı"
    const be = new Uint8Array([0xfe, 0xff, 0x00, 0x6b, 0x01, 0x31]);
    expect(decodeKeywordBytes(le)).toBe('kı');
    expect(decodeKeywordBytes(be)).toBe('kı');
  });

  test("reads Excel's Turkish code page when the bytes aren't UTF-8", () => {
    // "şık çanta" in Windows-1254: ş = 0xfe, ı = 0xfd, ç = 0xe7.
    const bytes = new Uint8Array([0xfe, 0xfd, 0x6b, 0x20, 0xe7, 0x61, 0x6e, 0x74, 0x61]);
    expect(decodeKeywordBytes(bytes)).toBe('şık çanta');
  });
});

describe('keywordCells', () => {
  test('splits a TSV on tabs, as Search Console and pasted cells come', () => {
    expect(keywordCells('Top queries\tClicks\nhiking boots\t12\n')).toEqual([
      ['Top queries', 'Clicks'],
      ['hiking boots', '12'],
    ]);
  });

  test('reads a CSV with semicolons and quoted commas', () => {
    expect(keywordCells('Keyword;Volume\n"tents, 2 person";1.200\n')).toEqual([
      ['Keyword', 'Volume'],
      ['tents, 2 person', '1.200'],
    ]);
  });

  test('reads a plain list one keyword a line', () => {
    expect(keywordCells('tents\r\n\r\nhiking boots\n')).toEqual([['tents'], ['hiking boots']]);
  });
});

describe('parseVolume', () => {
  test.each([
    ['1200', 1200],
    ['1,200', 1200],
    ['1.200', 1200],
    ['1 200', 1200],
    ['12,500,000', 12_500_000],
    ['1.5K', 1500],
    ['2,5k', 2500],
    ['3M', 3_000_000],
    ['<10', 10],
    ['1K – 10K', 1000],
    ['100 - 1K', 100],
    ['12.5', 12],
    ['', null],
    ['n/a', null],
  ])('%s → %s', (cell, expected) => {
    expect(parseVolume(cell)).toBe(expected);
  });
});

describe('readKeywords', () => {
  test('finds the keyword and volume columns by their headers', () => {
    const file = readKeywords([
      ['Position', 'Keyword', 'Avg. monthly searches'],
      ['3', 'hiking boots', '22,000'],
      ['7', '2 person tent', '9,900'],
    ]);
    expect(file.keywordHeader).toBe('Keyword');
    expect(file.volumeHeader).toBe('Avg. monthly searches');
    expect(file.keywords).toEqual([
      { text: 'hiking boots', volume: 22_000 },
      { text: '2 person tent', volume: 9900 },
    ]);
  });

  test('prefers a search volume over impressions or clicks', () => {
    const file = readKeywords([
      ['Query', 'Clicks', 'Impressions', 'Search volume'],
      ['tents', '4', '300', '1000'],
    ]);
    expect(file.volumeHeader).toBe('Search volume');
    expect(file.keywords[0].volume).toBe(1000);
  });

  test("reads Search Console's export with impressions as the volume", () => {
    const file = readKeywordText('Top queries\tClicks\tImpressions\nkamp çadırı\t12\t3400\n');
    expect(file.keywordHeader).toBe('Top queries');
    expect(file.volumeHeader).toBe('Impressions');
    expect(file.keywords).toEqual([{ text: 'kamp çadırı', volume: 3400 }]);
  });

  test('takes the first column from the first row without a header', () => {
    const file = readKeywords([['hiking boots'], ['tents']]);
    expect(file.keywordHeader).toBeNull();
    expect(file.volumeHeader).toBeNull();
    expect(file.keywords.map((k) => k.text)).toEqual(['hiking boots', 'tents']);
    expect(file.rows).toBe(2);
  });

  test('keeps one of each keyword, case and spacing aside, with the larger volume', () => {
    const file = readKeywords([
      ['Keyword', 'Volume'],
      ['Hiking  Boots', '100'],
      ['hiking boots', '400'],
      ['KAMP ÇADIRI', '50'],
      ['kamp çadırı', ''],
    ]);
    expect(file.keywords).toEqual([
      { text: 'Hiking Boots', volume: 400 },
      { text: 'KAMP ÇADIRI', volume: 50 },
    ]);
    expect(file.repeated).toBe(2);
  });

  test('skips empty cells and ones too long to be a keyword', () => {
    const file = readKeywords([['Keyword'], [''], ['x'.repeat(MAX_KEYWORD_LENGTH + 1)], ['tents']]);
    expect(file.keywords.map((k) => k.text)).toEqual(['tents']);
    expect(file.skipped).toBe(2);
  });

  test(`reads at most ${MAX_KEYWORD_ROWS} rows and counts the rest`, () => {
    const sheet = [
      ['Keyword'],
      ...Array.from({ length: MAX_KEYWORD_ROWS + 3 }, (_, i) => [`kw ${i}`]),
    ];
    const file = readKeywords(sheet);
    expect(file.rows).toBe(MAX_KEYWORD_ROWS);
    expect(file.keywords).toHaveLength(MAX_KEYWORD_ROWS);
    expect(file.truncated).toBe(3);
  });
});

describe('keywordKey', () => {
  test('folds case the Turkish way and collapses spaces', () => {
    expect(keywordKey('  İzmir  Kamp ')).toBe('izmir kamp');
    expect(keywordKey('IŞIK')).toBe('ışık');
  });
});
