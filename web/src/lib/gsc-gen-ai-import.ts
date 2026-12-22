import { unzipSync, strFromU8 } from 'fflate';
import { parseCsv } from '@/lib/prompt-import';

/**
 * Reading Search Console's Generative AI report export (00583). The Search
 * Analytics API can't return AI Overviews and AI Mode numbers, so a person
 * exports the report (Performance › Generative AI › Export › CSV) and uploads
 * it on AI Traffic › Google Search. The export is a zip of CSV files, one per
 * tab: the chart (by day), pages, countries, devices and the filters.
 *
 * File and column names follow Search Console's language ("Tarih",
 * "Tıklamalar" in Turkish), so the files are told apart by what they hold:
 * the chart's first column is a day (2026-09-03), the pages table's a URL.
 * The columns after it are always clicks, then impressions.
 */

/** The largest upload: an export is a few hundred KB at most. */
export const GSC_GEN_AI_MAX_BYTES = 5 * 1024 * 1024;

/** Days and pages one upload may hold (as import_gsc_gen_ai takes them). */
export const GSC_GEN_AI_MAX_DAYS = 1000;
export const GSC_GEN_AI_MAX_PAGES = 5000;

/** The files the picker offers: the export's zip, or its CSV files. */
export const GSC_GEN_AI_ACCEPT = '.zip,.csv,application/zip,text/csv';

export interface GscGenAiDay {
  /** YYYY-MM-DD, as Search Console reports it (Pacific time). */
  date: string;
  clicks: number;
  impressions: number;
}

export interface GscGenAiPage {
  page: string;
  clicks: number;
  impressions: number;
}

export type GscGenAiReadError =
  /** Not a zip or CSV we can open. */
  | 'unreadable'
  /** Search Console's other Performance report: its file names say so. */
  | 'not_gen_ai'
  /** No file with days in it. */
  | 'no_days'
  | 'too_large';

export type GscGenAiRead =
  | {
      ok: true;
      days: GscGenAiDay[];
      pages: GscGenAiPage[];
      /** The first and last day the export covers. */
      periodStart: string;
      periodEnd: string;
    }
  | { ok: false; code: GscGenAiReadError };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const URL_START = /^https?:\/\//i;

/** A count as the export writes it ("5010"); stray separators are dropped. */
function count(cell: string | undefined): number {
  const digits = (cell ?? '').replace(/[^\d]/g, '');
  const n = digits === '' ? 0 : Number(digits);
  return Number.isSafeInteger(n) ? n : 0;
}

/** The rows of one CSV file whose first cell matches `first`, header and blank rows left out. */
function rowsWhere(rows: string[][], first: RegExp): string[][] {
  return rows.filter((r) => first.test((r[0] ?? '').trim()));
}

/** A file is the export's chart when most of its rows start with a day. */
function isDays(rows: string[][]): boolean {
  const data = rows.slice(1);
  return data.length > 0 && rowsWhere(data, DAY).length * 2 >= data.length;
}

function isPages(rows: string[][]): boolean {
  const data = rows.slice(1);
  return data.length > 0 && rowsWhere(data, URL_START).length * 2 >= data.length;
}

/**
 * The name of a Search Console Performance export that isn't the Generative
 * AI one: its zip is named "<site>-Performance-on-Search-<date>". The
 * Generative AI export's is "<site>-Performance-on-Search-Generative-AI-Features-<date>".
 */
function isOtherPerformanceExport(name: string): boolean {
  const n = name.toLowerCase();
  return n.includes('performance-on-') && !n.includes('generative-ai');
}

/**
 * Reads the export from its files: the zip's entries, or CSV files picked
 * one by one. `names` are the uploaded files' own names (the zip's), checked
 * for Search Console's other report.
 */
export function readGscGenAiCsvFiles(
  files: { name: string; text: string }[],
  names: string[] = [],
): GscGenAiRead {
  if ([...names, ...files.map((f) => f.name)].some(isOtherPerformanceExport)) {
    return { ok: false, code: 'not_gen_ai' };
  }
  const byDay = new Map<string, GscGenAiDay>();
  const byPage = new Map<string, GscGenAiPage>();
  for (const file of files) {
    const rows = parseCsv(file.text);
    if (isDays(rows)) {
      for (const r of rowsWhere(rows.slice(1), DAY)) {
        const date = r[0].trim();
        byDay.set(date, { date, clicks: count(r[1]), impressions: count(r[2]) });
      }
    } else if (isPages(rows)) {
      for (const r of rowsWhere(rows.slice(1), URL_START)) {
        const page = r[0].trim().slice(0, 2048);
        const prev = byPage.get(page);
        byPage.set(page, {
          page,
          clicks: (prev?.clicks ?? 0) + count(r[1]),
          impressions: (prev?.impressions ?? 0) + count(r[2]),
        });
      }
    }
  }
  const days = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
  if (days.length === 0) return { ok: false, code: 'no_days' };
  if (days.length > GSC_GEN_AI_MAX_DAYS) return { ok: false, code: 'too_large' };
  const pages = [...byPage.values()]
    .sort((a, b) => b.impressions - a.impressions || b.clicks - a.clicks)
    .slice(0, GSC_GEN_AI_MAX_PAGES);
  return {
    ok: true,
    days,
    pages,
    periodStart: days[0].date,
    periodEnd: days[days.length - 1].date,
  };
}

const isZip = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b;

/**
 * Reads uploaded files (the export's zip, or its CSV files) in the browser.
 * A zip's CSV entries are read; anything else in it is skipped.
 */
export function readGscGenAiUpload(uploads: { name: string; bytes: Uint8Array }[]): GscGenAiRead {
  const total = uploads.reduce((sum, u) => sum + u.bytes.length, 0);
  if (total === 0) return { ok: false, code: 'unreadable' };
  if (total > GSC_GEN_AI_MAX_BYTES) return { ok: false, code: 'too_large' };
  const files: { name: string; text: string }[] = [];
  try {
    for (const u of uploads) {
      if (isZip(u.bytes)) {
        let unpacked = 0;
        const entries = unzipSync(u.bytes, {
          filter: (f) => {
            if (!/\.csv$/i.test(f.name)) return false;
            unpacked += f.originalSize;
            return unpacked <= GSC_GEN_AI_MAX_BYTES * 4;
          },
        });
        for (const [name, data] of Object.entries(entries)) {
          files.push({ name, text: strFromU8(data) });
        }
      } else {
        files.push({ name: u.name, text: strFromU8(u.bytes) });
      }
    }
  } catch {
    return { ok: false, code: 'unreadable' };
  }
  if (files.length === 0) return { ok: false, code: 'unreadable' };
  return readGscGenAiCsvFiles(
    files,
    uploads.map((u) => u.name),
  );
}
