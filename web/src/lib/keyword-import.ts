/**
 * Reading a keyword file for Prompts › Suggestions › Import (#3645): the
 * keywords an SEO team already has, from a rank tracker, Search Console or
 * Google Ads, to be grouped by topic and turned into prompts on the server.
 *
 * A file is CSV, TSV or plain text (one keyword a line), or a spreadsheet read
 * into cells by the dialog; pasted text is read as a file is. The keyword
 * column is found by its header (the names those exports use), else it is the
 * first column with no header; a volume column, when the header names one,
 * ranks the groups. Bytes are decoded here too: UTF-8, UTF-16 with its mark,
 * and Excel's Turkish and Western code pages for a file that isn't UTF-8.
 *
 * Pure on purpose, so the dialog's summary and the tests read the same rows.
 * Grouping, and what the brand already tracks, are the server's
 * (server/src/lib/keyword-groups.js).
 */

import { parseCsv } from '@/lib/prompt-import';

/** Rows a file may carry; the rest are left out and counted. */
export const MAX_KEYWORD_ROWS = 50_000;
/** Keywords sent to the server a call, so each call stays small. */
export const KEYWORD_CHUNK_SIZE = 5_000;
/** Longest keyword kept; a longer cell is no keyword (a pasted paragraph). */
export const MAX_KEYWORD_LENGTH = 200;

/** Headers naming the keyword column, lower case: rank trackers, Search Console, Ads. */
const KEYWORD_HEADERS = new Set([
  'keyword',
  'keywords',
  'query',
  'queries',
  'top queries',
  'search term',
  'search terms',
  'search query',
  'term',
  'anahtar kelime',
  'anahtar kelimeler',
  'sorgu',
  'en çok yapılan sorgular',
]);

/** Headers naming a volume column, best first: a search volume beats impressions or clicks. */
const VOLUME_HEADERS = [
  [
    'volume',
    'search volume',
    'avg. monthly searches',
    'avg monthly searches',
    'monthly searches',
    'msv',
    'arama hacmi',
    'ortalama aylık arama',
  ],
  ['impressions', 'gösterimler', 'gösterim'],
  ['clicks', 'tıklamalar', 'tıklama'],
];

export interface KeywordRow {
  text: string;
  /** Monthly searches (or impressions, clicks) from the volume column; null without one. */
  volume: number | null;
}

export interface KeywordFile {
  /** Unique keywords in file order; a repeat adds nothing, its volume the larger. */
  keywords: KeywordRow[];
  /** The keyword column's header, or null when the file has none. */
  keywordHeader: string | null;
  /** The volume column's header, or null without one. */
  volumeHeader: string | null;
  /** Data rows read (header aside), up to MAX_KEYWORD_ROWS. */
  rows: number;
  /** Rows repeating a keyword before them. */
  repeated: number;
  /** Rows with no keyword, or one longer than MAX_KEYWORD_LENGTH. */
  skipped: number;
  /** Rows past MAX_KEYWORD_ROWS, not read. */
  truncated: number;
}

// ─── Bytes ───────────────────────────────────────────────────────────────────

/**
 * A text file's bytes as text: by its byte-order mark (UTF-8, UTF-16 LE or
 * BE), else UTF-8 when the bytes are valid UTF-8, else Windows-1254 (Excel's
 * Turkish code page, which reads Western files the same but for six letters).
 */
export function decodeKeywordBytes(bytes: Uint8Array): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1254').decode(bytes);
  }
}

// ─── Cells ───────────────────────────────────────────────────────────────────

/**
 * Text as rows of cells: tab-separated when the first line has a tab (a TSV,
 * Search Console's or a spreadsheet's paste), else CSV with its delimiter
 * detected (parseCsv). A plain list is one cell a row either way.
 */
export function keywordCells(text: string): string[][] {
  const clean = text.replace(/^﻿/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? '';
  if (firstLine.includes('\t')) {
    return clean
      .split(/\r\n|\r|\n/)
      .map((line) => line.split('\t').map((c) => c.trim()))
      .filter((r) => r.some((c) => c !== ''));
  }
  return parseCsv(clean).map((r) => r.map((c) => c.trim()));
}

/**
 * A volume cell as a number: thousands separators (1,200 · 1.200 · 1 200),
 * a K or M suffix, "<10" and Google Ads' ranges ("1K – 10K": the lower end).
 * null for a cell that isn't one.
 */
export function parseVolume(cell: string): number | null {
  const first = cell.trim().split(/\s*[–—-]\s+|\s+[–—-]\s*/)[0] ?? '';
  const m = first
    .replace(/^[<>≤≥~]\s*/, '')
    .replace(/[\s  ]/g, '')
    .match(/^(\d+(?:[.,]\d+)*)([kKmM])?$/);
  if (!m) return null;
  let digits = m[1];
  const suffix = m[2]?.toLowerCase();
  if (suffix) {
    // "1.5K" / "1,5K": the separator is a decimal point.
    digits = digits.replace(',', '.');
    const n = Number(digits);
    if (!Number.isFinite(n)) return null;
    return Math.round(n * (suffix === 'k' ? 1_000 : 1_000_000));
  }
  // Without a suffix every separator groups thousands ("1,200", "1.200");
  // a lone "12.5" (a CTR-like decimal) is read as 12.
  const groups = digits.split(/[.,]/);
  const grouped = groups.length > 1 && groups.slice(1).every((g) => g.length === 3);
  const n = grouped ? Number(groups.join('')) : Math.floor(Number(digits.replace(',', '.')));
  return Number.isFinite(n) ? n : null;
}

const headerName = (cell: string) => cell.trim().toLowerCase().replace(/\s+/g, ' ');

/** A repeat is the same keyword in another case or spacing. */
export function keywordKey(text: string): string {
  return text.trim().toLocaleLowerCase('tr').replace(/\s+/g, ' ');
}

/**
 * The keywords in a sheet of cells. A first row naming a keyword column (or a
 * volume column) is a header; without one the first column holds the keywords
 * from the first row on.
 */
export function readKeywords(sheet: string[][]): KeywordFile {
  const header = (sheet[0] ?? []).map(headerName);
  let column = header.findIndex((c) => KEYWORD_HEADERS.has(c));
  let volume = -1;
  for (const names of VOLUME_HEADERS) {
    volume = header.findIndex((c, i) => i !== column && names.includes(c));
    if (volume >= 0) break;
  }
  const hasHeader = column >= 0 || volume >= 0;
  if (column < 0) column = 0;
  if (volume === column) volume = -1;

  const body = hasHeader ? sheet.slice(1) : sheet;
  const truncated = Math.max(0, body.length - MAX_KEYWORD_ROWS);
  const data = body.slice(0, MAX_KEYWORD_ROWS);

  const byKey = new Map<string, KeywordRow>();
  let repeated = 0;
  let skipped = 0;
  for (const row of data) {
    const text = (row[column] ?? '').trim().replace(/\s+/g, ' ');
    if (!text || text.length > MAX_KEYWORD_LENGTH) {
      skipped++;
      continue;
    }
    const v = volume >= 0 ? parseVolume(row[volume] ?? '') : null;
    const key = keywordKey(text);
    const seen = byKey.get(key);
    if (seen) {
      repeated++;
      if (v !== null && (seen.volume === null || v > seen.volume)) seen.volume = v;
      continue;
    }
    byKey.set(key, { text, volume: v });
  }

  return {
    keywords: [...byKey.values()],
    keywordHeader: hasHeader ? (sheet[0]?.[column]?.trim() ?? null) : null,
    volumeHeader: volume >= 0 ? (sheet[0]?.[volume]?.trim() ?? null) : null,
    rows: data.length,
    repeated,
    skipped,
    truncated,
  };
}

/** A text file's or a paste's keywords. */
export function readKeywordText(text: string): KeywordFile {
  return readKeywords(keywordCells(text));
}
