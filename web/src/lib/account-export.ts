/**
 * Settings › Organization › Export your data (00642, scale plan PR 20): what
 * the page, its server actions and their tests share. A plain module: the
 * actions file ('use server') exports async functions only.
 *
 * Owner, 2026-12-17: Admins only; every plan, a read-only workspace too
 * (taking your data is a right); one export at a time, three in seven days;
 * at most 4 GB; the file kept seven days.
 */

import { EXPORT_BYTES_PER_ANSWER } from '@/lib/answer-export';

export const ACCOUNT_EXPORT_SCOPES = ['workspace', 'brands'] as const;
export type AccountExportScope = (typeof ACCOUNT_EXPORT_SCOPES)[number];

export const ACCOUNT_EXPORT_FORMATS = ['csv', 'ndjson'] as const;
export type AccountExportFormat = (typeof ACCOUNT_EXPORT_FORMATS)[number];

export const ACCOUNT_EXPORT_STATUSES = [
  'queued',
  'running',
  'ready',
  'failed',
  'expired',
  'cancelled',
] as const;
export type AccountExportStatus = (typeof ACCOUNT_EXPORT_STATUSES)[number];

/** Exports a workspace may have queued or running at once. */
export const ACCOUNT_EXPORT_MAX_OPEN = 1;
/** Exports a workspace may start in ACCOUNT_EXPORT_WINDOW_DAYS days. */
export const ACCOUNT_EXPORT_MAX_PER_WINDOW = 3;
export const ACCOUNT_EXPORT_WINDOW_DAYS = 7;
/** How long a ready file is kept (server: EXPORT_KEEP_DAYS). */
export const ACCOUNT_EXPORT_KEEP_DAYS = 7;
/** The package's most bytes (server: EXPORT_MAX_BYTES, its parts' compressed size). */
export const ACCOUNT_EXPORT_MAX_BYTES = 3.75 * 1024 ** 3;
/** How far back the list goes. */
export const ACCOUNT_EXPORT_LIST_DAYS = 90;
/** The answers make the package's size: the answer export's estimate, and a little for the rest. */
export const ACCOUNT_EXPORT_BYTES_PER_ANSWER = EXPORT_BYTES_PER_ANSWER;
export const ACCOUNT_EXPORT_BYTES_BASE = 1024 * 1024;

export interface AccountExport {
  id: string;
  status: AccountExportStatus;
  scope: AccountExportScope;
  format: AccountExportFormat;
  /** The package's brands' names (a 'workspace' export: known once it started). */
  brands: string[];
  sectionsDone: number;
  sectionsTotal: number | null;
  rowCount: number;
  byteSize: number;
  /** Why it failed: 'forbidden', 'too_large', 'not_found' or 'error'. */
  error: string | null;
  createdAt: string;
  readyAt: string | null;
  expiresAt: string | null;
  /** Who started it: their name now, or null once they left. */
  requestedBy: string | null;
}

/** A queued or running export: the list reads again while one is. */
export const isOpenAccountExport = (status: AccountExportStatus) =>
  status === 'queued' || status === 'running';

/** About how big a package of this many answers is. */
export const estimateBytes = (answers: number) =>
  ACCOUNT_EXPORT_BYTES_BASE + Math.max(0, answers) * ACCOUNT_EXPORT_BYTES_PER_ANSWER;
