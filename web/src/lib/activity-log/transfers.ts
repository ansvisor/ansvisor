/**
 * What the activity log says of data taken out of the app or brought in
 * (#3891): its kind, its format and how many rows, never a file's name or
 * what is in it. A plain module: the browser, the server and the page share
 * it. The API server's own (server/src/lib/activity-usage.js) uses the same keys.
 */

/** What an export held. */
export const EXPORT_KINDS = [
  'prompts',
  'suggestions',
  'topics',
  'fanouts',
  'answers',
  'citations',
  'mentions',
  'competitors',
  'products',
  'traffic',
  'audit',
  'opportunities',
  'content',
  'signals',
  'actions',
  'reports',
  'dashboards',
  'simulation',
  'ads',
  'chat',
  'activity_log',
] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

/**
 * What an import brought in. Prompts from a file aren't here: "Added 120
 * prompts" (prompt.bulk_added) says so already.
 */
export const IMPORT_KINDS = [
  'competitors',
  'keywords',
  'business_hub',
  'bot_logs',
  'search_console',
] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

/** Every kind the page has a name for. */
export const TRANSFER_KINDS = [...new Set([...EXPORT_KINDS, ...IMPORT_KINDS])];

/** The file formats, as the row says them. */
export const EXPORT_FORMATS = {
  csv: 'CSV',
  xlsx: 'Excel',
  docx: 'Word',
  pdf: 'PDF',
  html: 'HTML',
  md: 'Markdown',
  pptx: 'PowerPoint',
  ndjson: 'NDJSON',
  ics: 'ICS',
  zip: 'ZIP',
  png: 'PNG',
  jpg: 'JPG',
  webp: 'WebP',
} as const;
export type ExportFormat = keyof typeof EXPORT_FORMATS;

export const isExportFormat = (value: unknown): value is ExportFormat =>
  typeof value === 'string' && Object.hasOwn(EXPORT_FORMATS, value);

/** The apps the API server sends an export to, in the person's own account. */
export const EXPORT_APPS = {
  'google-sheets': 'Google Sheets',
  'google-docs': 'Google Docs',
  notion: 'Notion',
} as const;

/** The most rows a browser may report: past any file it can build. */
export const TRANSFER_ROWS_MAX = 10_000_000;
