import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { proxyRequest } from './composio.js';

const spreadsheetId = z.string().regex(/^[a-zA-Z0-9_-]{1,200}$/);
export const sheetExportBody = z
  .object({
    // The caller's own Composio connected account (routes/integrations.js checks it).
    accountId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
    spreadsheetId: spreadsheetId.optional(),
    // The new spreadsheet's name, in the person's language (web/messages: sheets.titles).
    // Google caps a tab's name at 100 characters; the first tab takes it too.
    title: z.string().trim().min(1).max(100),
    values: z
      .array(
        z
          .array(z.union([z.string().max(50000), z.number(), z.boolean()]))
          .min(1)
          .max(100),
      )
      .min(1)
      .max(10_001), // A header and up to 10,000 report rows.
    // Each column's kind and its width in pixels (web/src/lib/sheets-table.ts);
    // `text` is a long column, whose cells wrap.
    // A web app deployed before this sends none: plain cells, Google's own width.
    columns: z
      .array(
        z.object({
          kind: z.enum(['plain', 'text', 'date', 'datetime']),
          width: z.number().int().min(20).max(1000),
        }),
      )
      .max(100)
      .optional(),
  })
  .refine(({ values }) => values.every((row) => row.length === values[0].length))
  .refine(({ values, columns }) => !columns || columns.length === values[0].length);

const api = 'https://sheets.googleapis.com/v4/spreadsheets';

const DAY_MS = 86_400_000;
/** Day 0 of a spreadsheet's dates. */
const EPOCH = Date.UTC(1899, 11, 30);
const DATE = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?$/;

/**
 * `2026-12-26` or `2026-12-26 14:05` as a date cell, which Google shows the way
 * the spreadsheet's language writes dates; null for anything else.
 */
function dateCell(value, kind) {
  const parts = typeof value === 'string' && DATE.exec(value);
  if (!parts) return null;
  const [year, month, day, hour = 0, minute = 0] = parts.slice(1).map((part) => Number(part ?? 0));
  const at = Date.UTC(year, month - 1, day, hour, minute);
  return {
    userEnteredValue: { numberValue: (at - EPOCH) / DAY_MS },
    userEnteredFormat: { numberFormat: { type: kind === 'datetime' ? 'DATE_TIME' : 'DATE' } },
  };
}

const headerCell = (value) => ({
  ...cell(value),
  userEnteredFormat: { textFormat: { bold: true } },
});

function cell(value, kind = 'plain') {
  const date = kind === 'date' || kind === 'datetime' ? dateCell(value, kind) : null;
  if (date) return date;
  if (typeof value === 'number') return { userEnteredValue: { numberValue: value } };
  if (typeof value === 'boolean') return { userEnteredValue: { boolValue: value } };
  return {
    userEnteredValue: { stringValue: value },
    ...(kind === 'text' ? { userEnteredFormat: { wrapStrategy: 'WRAP' } } : {}),
  };
}

/**
 * Writes a report to a new spreadsheet, or a new tab of one: its column names
 * in bold and kept in view, dates as dates, each column as wide as asked.
 */
export async function exportSheet(accountId, { title, values, columns, spreadsheetId: existing }) {
  const sheetId = randomInt(1, 2147483647);
  const properties = {
    sheetId,
    gridProperties: {
      rowCount: values.length,
      columnCount: values[0].length,
      // Google refuses a tab with every row frozen.
      ...(values.length > 1 ? { frozenRowCount: 1 } : {}),
    },
  };
  const rows = values.map((row, index) => ({
    values: row.map((value, column) =>
      index === 0 ? headerCell(value) : cell(value, columns?.[column].kind),
    ),
  }));
  const widths = columns?.map(({ width }) => ({ pixelSize: width }));
  // Both forms write the entire snapshot atomically. Google names the new tab
  // in an existing file, so repeated exports cannot overwrite someone's work.
  const body = existing
    ? {
        requests: [
          { addSheet: { properties } },
          {
            updateCells: {
              start: { sheetId, rowIndex: 0, columnIndex: 0 },
              rows,
              fields: 'userEnteredValue,userEnteredFormat',
            },
          },
          ...(widths ?? []).map((size, index) => ({
            updateDimensionProperties: {
              range: { sheetId, dimension: 'COLUMNS', startIndex: index, endIndex: index + 1 },
              properties: size,
              fields: 'pixelSize',
            },
          })),
        ],
      }
    : {
        properties: { title },
        sheets: [
          {
            properties: { ...properties, title },
            data: [{ rowData: rows, ...(widths ? { columnMetadata: widths } : {}) }],
          },
        ],
      };
  const result = await proxyRequest(accountId, {
    method: 'POST',
    endpoint: existing ? api + '/' + existing + ':batchUpdate' : api,
    query: { fields: 'spreadsheetId' },
    body,
  });
  if (
    result.status < 200 ||
    result.status >= 300 ||
    !spreadsheetId.safeParse(result.data?.spreadsheetId).success
  ) {
    throw new Error('Google Sheets write failed.');
  }
  return (
    'https://docs.google.com/spreadsheets/d/' + result.data.spreadsheetId + '/edit#gid=' + sheetId
  );
}
