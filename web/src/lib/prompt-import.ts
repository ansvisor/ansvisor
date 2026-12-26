/**
 * Bulk import of prompts from a spreadsheet or pasted text (PROMPT-005):
 * reading the rows, and the preview that decides, before anything is written,
 * which rows are imported, skipped or left out by the plan limit.
 *
 * The file is one column of prompts, one per row, with an optional "Prompt"
 * header — the shape a list exported from another tool already has. With a
 * header, optional "Topic" and "Tags" columns go with each prompt (scale plan
 * PR 10): a row's topic wins over the one picked for the batch, and its tags
 * are split on commas, semicolons or "|". Pasted text is one prompt per line
 * (spreadsheet cells pasted keep their columns). Imported prompts get the
 * dialog's platforms and the brand's location, like a single add; each
 * prompt's Edit changes them afterwards.
 *
 * Pure on purpose. The dialog runs it to show the preview; the server action
 * re-runs the limit inside one locked database call, so the preview is a
 * promise the write keeps rather than a second definition that can drift.
 *
 * The limit is counted in tracked prompt locations, the unit the plan cap is
 * enforced in (prompt-locations.ts). Every imported row tracks one location.
 */

import { normalizeTags } from '@/lib/prompt-tags';

/** Rows a single file may carry; larger files are split by the user. */
export const MAX_IMPORT_ROWS = 10_000;
/**
 * Rows sent to the server per call. A long file goes in chunks, one after
 * another, so each call stays small and quick; one that fails leaves the
 * chunks before it saved, and importing the file again skips them as
 * duplicates.
 */
export const IMPORT_CHUNK_SIZE = 500;
/** Longest prompt text accepted. */
export const MAX_PROMPT_LENGTH = 500;
/** Longest topic name kept, as the server keeps it. */
export const MAX_TOPIC_LENGTH = 60;

export const TEMPLATE_HEADER = 'Prompt';
export const TOPIC_HEADER = 'Topic';
export const TAGS_HEADER = 'Tags';

export type ImportRowStatus = 'valid' | 'duplicate' | 'error' | 'over_limit';

export interface ImportRow {
  /** 1-based row number in the file, header excluded. */
  row: number;
  text: string;
  /** The row's Topic cell; null when the file has none or the cell is empty. */
  topic: string | null;
  /** The row's Tags cell, split and cleaned (at most 10). */
  tags: string[];
  /** Countries another tool's file asks it in (lib/tool-import); none: the brand's location. */
  regions?: string[];
  status: ImportRowStatus;
  /** Why a row is skipped; null for valid rows. */
  reason: string | null;
}

export interface ImportPreview {
  rows: ImportRow[];
  /** Rows that will be imported, in file order. */
  importable: ImportRow[];
  counts: { valid: number; duplicates: number; errors: number; overLimit: number };
  /** Rows beyond MAX_IMPORT_ROWS, not read at all. */
  truncated: number;
  /** The file had more columns than the prompt one; they were not read. */
  extraColumns: boolean;
}

// ─── Reading ──────────────────────────────────────────────────────────────────

/**
 * CSV with the delimiter detected from the first line (comma, semicolon —
 * Excel in many European locales saves with semicolons — or tab), quoted fields with
 * doubled quotes, CRLF, and a UTF-8 BOM.
 */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const count = (ch: string) => firstLine.split(ch).length - 1;
  let delimiter = count(';') > count(',') ? ';' : ',';
  if (count('\t') > count(delimiter)) delimiter = '\t';

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

/**
 * Pasted text as rows: one prompt per line, blank lines dropped. Lines copied
 * from a spreadsheet keep their cells (tab-separated), so a pasted "Prompt"
 * column is read as a file's would be.
 */
export function parsePasted(text: string): string[][] {
  return text
    .replace(/^\uFEFF/, '')
    .split(/\r\n|\r|\n/)
    .map((line) => line.split('\t').map((c) => c.trim()))
    .filter((r) => r.some((c) => c !== ''));
}

/** Spreadsheet cells (numbers, dates, booleans, nulls) as trimmed text. */
export function cellsToText(rows: unknown[][]): string[][] {
  return rows
    .map((r) => r.map((c) => (c === null || c === undefined ? '' : String(c).trim())))
    .filter((r) => r.some((c) => c !== ''));
}

const PROMPT_HEADERS = new Set(['prompt', 'prompts']);
const TOPIC_HEADERS = new Set(['topic', 'topics', 'category']);
const TAGS_HEADERS = new Set(['tag', 'tags']);

/**
 * Where the prompts are. A first row naming a "Prompt" column is a header and
 * picks that column; without one, the first column holds the prompts from the
 * first row on.
 */
export function promptColumn(sheet: string[][]): { column: number; hasHeader: boolean } {
  const first = sheet[0] ?? [];
  const i = first.findIndex((c) => PROMPT_HEADERS.has(c.trim().toLowerCase()));
  return i >= 0 ? { column: i, hasHeader: true } : { column: 0, hasHeader: false };
}

export interface ImportColumns {
  column: number;
  hasHeader: boolean;
  /** The Topic column, when the header names one. */
  topic: number | null;
  /** The Tags column, when the header names one. */
  tags: number | null;
}

/** The prompt column, and the Topic and Tags columns a header may name beside it. */
export function importColumns(sheet: string[][]): ImportColumns {
  const { column, hasHeader } = promptColumn(sheet);
  if (!hasHeader) return { column, hasHeader, topic: null, tags: null };
  const header = (sheet[0] ?? []).map((c) => c.trim().toLowerCase());
  const find = (names: Set<string>) => {
    const i = header.findIndex((c, idx) => idx !== column && names.has(c));
    return i >= 0 ? i : null;
  };
  return { column, hasHeader, topic: find(TOPIC_HEADERS), tags: find(TAGS_HEADERS) };
}

/** A Tags cell as tags: split on commas, semicolons or "|", cleaned as the tag editor cleans them. */
export function parseTagCell(cell: string): string[] {
  return normalizeTags(cell.split(/[,;|]/));
}

// ─── Preview ──────────────────────────────────────────────────────────────────

/** Duplicates ignore case and whitespace. */
export function promptKey(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

export interface PreviewContext {
  /** Prompt texts the brand already tracks. */
  existingTexts: string[];
  /** Free tracked-location slots under the plan; -1 = unlimited. */
  freeSlots: number;
}

/** A row as read, before its fate is known. */
export type ReadRow = Omit<ImportRow, 'status' | 'reason'>;

/**
 * Every row's fate. Duplicates and errors are skipped and use no slot. Valid
 * rows are taken in file order until the limit is reached; from there on
 * every valid row is "over limit".
 */
export function previewRows(
  read: readonly ReadRow[],
  ctx: PreviewContext,
  file: { truncated: number; extraColumns: boolean },
): ImportPreview {
  const seen = new Set(ctx.existingTexts.map(promptKey));
  let used = 0;
  const rows: ImportRow[] = read.map((cells) => {
    if (!cells.text) return { ...cells, status: 'error', reason: 'Empty prompt' };
    if (cells.text.length > MAX_PROMPT_LENGTH) {
      return {
        ...cells,
        status: 'error',
        reason: `Longer than ${MAX_PROMPT_LENGTH} characters`,
      };
    }
    const key = promptKey(cells.text);
    if (seen.has(key)) {
      return { ...cells, status: 'duplicate', reason: 'Already tracked or repeated in the file' };
    }
    seen.add(key);
    if (ctx.freeSlots === -1 || used < ctx.freeSlots) {
      used += 1;
      return { ...cells, status: 'valid', reason: null };
    }
    return { ...cells, status: 'over_limit', reason: 'Over plan limit' };
  });

  const importable = rows.filter((r) => r.status === 'valid');
  return {
    rows,
    importable,
    counts: {
      valid: importable.length,
      duplicates: rows.filter((r) => r.status === 'duplicate').length,
      errors: rows.filter((r) => r.status === 'error').length,
      overLimit: rows.filter((r) => r.status === 'over_limit').length,
    },
    ...file,
  };
}

/** A file's or the paste box's rows, read by its Prompt, Topic and Tags columns, each with its fate. */
export function buildPreview(sheet: string[][], ctx: PreviewContext): ImportPreview {
  const columns = importColumns(sheet);
  const { column, hasHeader } = columns;
  const body = hasHeader ? sheet.slice(1) : sheet;
  const truncated = Math.max(0, body.length - MAX_IMPORT_ROWS);
  const read = new Set([column, columns.topic, columns.tags]);
  const extraColumns = sheet.some((r) => r.some((c, i) => !read.has(i) && c.trim() !== ''));

  const rows = body.slice(0, MAX_IMPORT_ROWS).map((r, i): ReadRow => {
    const topicCell =
      columns.topic === null ? '' : (r[columns.topic] ?? '').trim().replace(/\s+/g, ' ');
    return {
      row: i + 1,
      text: (r[column] ?? '').trim().replace(/\s+/g, ' '),
      topic: topicCell ? topicCell.slice(0, MAX_TOPIC_LENGTH) : null,
      tags: columns.tags === null ? [] : parseTagCell(r[columns.tags] ?? ''),
    };
  });
  return previewRows(rows, ctx, { truncated, extraColumns });
}

/**
 * The rows that will wait for a spot, by their row number: each takes one
 * location per country (one without any), and once one doesn't fit, it and
 * every one after it wait, as import_prompts saves them.
 */
export function waitingRowsOf(rows: readonly ImportRow[], freeSlots: number): Set<number> {
  if (freeSlots === -1) return new Set();
  let used = 0;
  const first = rows.findIndex((r) => (used += Math.max(1, r.regions?.length ?? 0)) > freeSlots);
  return new Set(first === -1 ? [] : rows.slice(first).map((r) => r.row));
}

/** The columns a file of prompts is written with: the template's, and the downloads'. */
export const FILE_HEADERS = [TEMPLATE_HEADER, TOPIC_HEADER, TAGS_HEADER];

/**
 * Rows as a file in the template's shape, for the "not imported" and error
 * downloads, so a fixed file can be imported again as it is.
 */
export function rowsForCsv(rows: ImportRow[], withReason: boolean): Record<string, string>[] {
  return rows.map((r) => ({
    [TEMPLATE_HEADER]: r.text,
    [TOPIC_HEADER]: r.topic ?? '',
    [TAGS_HEADER]: r.tags.join(', '),
    ...(withReason ? { reason: r.reason ?? '' } : {}),
  }));
}

/** Items in groups of `size`, in order: a long import's server calls. */
export function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** The downloadable template: the headers and a few example prompts. */
export const TEMPLATE_ROWS: Record<string, string>[] = [
  {
    [TEMPLATE_HEADER]: 'Best project management tools for startups',
    [TOPIC_HEADER]: 'Project management',
    [TAGS_HEADER]: 'startups, comparison',
  },
  {
    [TEMPLATE_HEADER]: 'En iyi proje yönetim araçları hangileri?',
    [TOPIC_HEADER]: 'Project management',
    [TAGS_HEADER]: 'tr',
  },
  {
    [TEMPLATE_HEADER]: 'Which CRM is best for small businesses?',
    [TOPIC_HEADER]: 'CRM',
    [TAGS_HEADER]: '',
  },
];
