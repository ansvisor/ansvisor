/**
 * prompt-import.test.ts  (PROMPT-005)
 *
 * Tests reading a prompt file (a Prompt column, with optional Topic and Tags
 * columns) and the bulk-import preview: duplicates, errors and the plan limit
 * taken in file order; and the chunks a long import is sent in (scale plan
 * PR 10: 10,000 rows).
 */

import { describe, expect, test } from 'vitest';
import {
  FILE_HEADERS,
  IMPORT_CHUNK_SIZE,
  MAX_IMPORT_ROWS,
  buildPreview,
  cellsToText,
  chunks,
  importColumns,
  parseTagCell,
  parseCsv,
  parsePasted,
  promptColumn,
  promptKey,
  rowsForCsv,
  type PreviewContext,
} from './prompt-import';

const ctx = (over: Partial<PreviewContext> = {}): PreviewContext => ({
  existingTexts: [],
  freeSlots: -1,
  ...over,
});

describe('parseCsv', () => {
  test('reads quotes, doubled quotes, CRLF and a BOM', () => {
    expect(parseCsv('﻿Prompt\r\n"Best, cheapest coffee"\r\n"Say ""hi"""\r\n')).toEqual([
      ['Prompt'],
      ['Best, cheapest coffee'],
      ['Say "hi"'],
    ]);
  });

  test('keeps Turkish characters and drops blank lines', () => {
    expect(parseCsv('Prompt\n\nEn iyi kahve aboneliği hangisi?\n\n')).toEqual([
      ['Prompt'],
      ['En iyi kahve aboneliği hangisi?'],
    ]);
  });
});

describe('parsePasted', () => {
  test('reads one prompt per line, dropping blank lines and CRLF', () => {
    expect(parsePasted('Best coffee, cheapest?\r\n\n  Best tea  \n\n')).toEqual([
      ['Best coffee, cheapest?'],
      ['Best tea'],
    ]);
  });

  test('keeps the cells of lines copied from a spreadsheet', () => {
    const rows = parsePasted('id\tPrompt\n1\tBest coffee\n2\tBest tea');
    expect(rows).toEqual([
      ['id', 'Prompt'],
      ['1', 'Best coffee'],
      ['2', 'Best tea'],
    ]);
    expect(buildPreview(rows, ctx()).importable.map((r) => r.text)).toEqual([
      'Best coffee',
      'Best tea',
    ]);
  });

  test('reads at most MAX_IMPORT_ROWS lines, like a file', () => {
    const text = Array.from({ length: MAX_IMPORT_ROWS + 5 }, (_, i) => `Prompt number ${i}`).join(
      '\n',
    );
    const preview = buildPreview(parsePasted(text), ctx());
    expect(preview.counts.valid).toBe(MAX_IMPORT_ROWS);
    expect(preview.truncated).toBe(5);
  });
});

describe('cellsToText', () => {
  test('stringifies spreadsheet cells and drops empty rows', () => {
    expect(
      cellsToText([
        ['A', 3],
        [null, undefined],
        [' B ', true],
      ]),
    ).toEqual([
      ['A', '3'],
      ['B', 'true'],
    ]);
  });
});

describe('promptColumn', () => {
  test('a "Prompt" header, in any column and case, picks that column', () => {
    expect(
      promptColumn([
        ['id', 'PROMPT'],
        ['1', 'x'],
      ]),
    ).toEqual({ column: 1, hasHeader: true });
  });

  test('without a header the first column is prompts from the first row on', () => {
    expect(promptColumn([['Best coffee'], ['Best tea']])).toEqual({ column: 0, hasHeader: false });
  });
});

describe('buildPreview', () => {
  test('a file without a header imports every row', () => {
    const p = buildPreview([['Best coffee'], ['Best tea']], ctx());
    expect(p.importable.map((r) => r.text)).toEqual(['Best coffee', 'Best tea']);
  });

  test('marks duplicates (case and whitespace insensitive) and errors', () => {
    const p = buildPreview(
      [
        ['Prompt'],
        ['Best  Coffee'],
        ['best coffee'],
        ['Already here'],
        [''],
        ['x'.repeat(501)],
        ['Tea'],
      ],
      ctx({ existingTexts: ['already HERE'] }),
    );
    expect(p.rows.map((r) => r.status)).toEqual([
      'valid',
      'duplicate',
      'duplicate',
      'error',
      'error',
      'valid',
    ]);
    expect(p.rows[0].text).toBe('Best Coffee');
    expect(p.counts).toEqual({ valid: 2, duplicates: 2, errors: 2, overLimit: 0 });
  });

  test('Growth 200 with 50 used and a 250-row file: rows 1–150 in, 151–250 out', () => {
    const sheet = [['Prompt'], ...Array.from({ length: 250 }, (_, i) => [`Prompt ${i + 1}`])];
    const p = buildPreview(sheet, ctx({ freeSlots: 200 - 50 }));
    expect(p.counts).toEqual({ valid: 150, duplicates: 0, errors: 0, overLimit: 100 });
    expect(p.importable[149].row).toBe(150);
    expect(p.rows[150]).toMatchObject({ row: 151, status: 'over_limit' });
  });

  test('duplicates and errors after the limit still read as what they are', () => {
    const p = buildPreview([['Prompt'], ['A'], ['B'], ['a'], ['']], ctx({ freeSlots: 1 }));
    expect(p.rows.map((r) => r.status)).toEqual(['valid', 'over_limit', 'duplicate', 'error']);
  });

  test('zero free slots imports nothing', () => {
    const p = buildPreview([['Prompt'], ['A']], ctx({ freeSlots: 0 }));
    expect(p.counts).toMatchObject({ valid: 0, overLimit: 1 });
  });

  test('notes other columns, which are not read', () => {
    expect(
      buildPreview(
        [
          ['Prompt', 'Notes'],
          ['A', 'x'],
        ],
        ctx(),
      ).extraColumns,
    ).toBe(true);
    expect(
      buildPreview(
        [
          ['Prompt', 'Topic', 'Tags'],
          ['A', 'x', 'y'],
        ],
        ctx(),
      ).extraColumns,
    ).toBe(false);
    expect(buildPreview([['Prompt'], ['A']], ctx()).extraColumns).toBe(false);
  });

  test('reads at most MAX_IMPORT_ROWS rows and reports the rest', () => {
    const sheet = [['Prompt'], ...Array.from({ length: MAX_IMPORT_ROWS + 5 }, (_, i) => [`P${i}`])];
    const p = buildPreview(sheet, ctx());
    expect(p.rows).toHaveLength(MAX_IMPORT_ROWS);
    expect(p.truncated).toBe(5);
  });

  test('promptKey ignores case and inner whitespace', () => {
    expect(promptKey('  Best   COFFEE ')).toBe(promptKey('best coffee'));
  });
});

describe('Topic and Tags columns', () => {
  test('a header names them beside the Prompt column, in any order and case', () => {
    expect(importColumns([['TAGS', 'prompt', 'Category']])).toEqual({
      column: 1,
      hasHeader: true,
      topic: 2,
      tags: 0,
    });
    expect(importColumns([['Best coffee', 'Topic']])).toEqual({
      column: 0,
      hasHeader: false,
      topic: null,
      tags: null,
    });
  });

  test('each row keeps its topic and its tags, split and cleaned', () => {
    const p = buildPreview(
      [
        ['Prompt', 'Topic', 'Tags'],
        ['Best coffee', '  Coffee   beans ', 'brand, comparison;  brand | tr'],
        ['Best tea', '', ''],
      ],
      ctx(),
    );
    expect(p.importable.map((r) => [r.topic, r.tags])).toEqual([
      ['Coffee beans', ['brand', 'comparison', 'tr']],
      [null, []],
    ]);
  });

  test('a long topic is cut to 60 characters and tags stop at 10', () => {
    const p = buildPreview(
      [
        ['Prompt', 'Topic', 'Tags'],
        ['A', 't'.repeat(80), Array.from({ length: 12 }, (_, i) => `tag${i}`).join(',')],
      ],
      ctx(),
    );
    expect(p.rows[0].topic).toHaveLength(60);
    expect(p.rows[0].tags).toHaveLength(10);
    expect(parseTagCell(' , ;')).toEqual([]);
  });

  test('the downloads keep a row’s topic and tags, so the file imports again as it is', () => {
    const p = buildPreview(
      [
        ['Prompt', 'Topic', 'Tags'],
        ['', 'Coffee', 'a, b'],
      ],
      ctx(),
    );
    expect(FILE_HEADERS).toEqual(['Prompt', 'Topic', 'Tags']);
    expect(rowsForCsv(p.rows, true)).toEqual([
      { Prompt: '', Topic: 'Coffee', Tags: 'a, b', reason: 'Empty prompt' },
    ]);
  });
});

describe('10,000 rows', () => {
  test('a 10,000-row file is read whole, with duplicates of tracked texts skipped', () => {
    const sheet = [
      ['Prompt', 'Topic'],
      ...Array.from({ length: 10_000 }, (_, i) => [`Prompt number ${i}`, `Topic ${i % 40}`]),
    ];
    const existingTexts = Array.from({ length: 1_500 }, (_, i) => `PROMPT   number ${i}`);
    const p = buildPreview(sheet, ctx({ existingTexts }));
    expect(MAX_IMPORT_ROWS).toBe(10_000);
    expect(p.truncated).toBe(0);
    expect(p.counts).toEqual({ valid: 8_500, duplicates: 1_500, errors: 0, overLimit: 0 });
  });

  test('is sent in chunks of 500, in order', () => {
    const items = Array.from({ length: 1_201 }, (_, i) => i);
    const parts = chunks(items, IMPORT_CHUNK_SIZE);
    expect(IMPORT_CHUNK_SIZE).toBe(500);
    expect(parts.map((part) => part.length)).toEqual([500, 500, 201]);
    expect(parts.flat()).toEqual(items);
    expect(chunks([], 500)).toEqual([]);
  });
});
