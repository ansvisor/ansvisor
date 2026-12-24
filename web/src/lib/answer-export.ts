/**
 * Answer exports (00633, scale plan PR 9): Visibility › Export › All
 * answers. A person picks a range and a format; the API's worker writes
 * every answer of it, with its full text, as one gzipped file, and e-mails
 * them when it is ready (server/src/lib/answer-export-worker.js). The rules
 * the dialog and the server actions share live here: a plain module, as a
 * 'use server' file exports async functions only.
 */

import type { FunnelStage } from '@/lib/funnel-stages';

export const EXPORT_FORMATS = ['csv', 'ndjson'] as const;
export type AnswerExportFormat = (typeof EXPORT_FORMATS)[number];

/**
 * The download: one gzip file of every day, or a .zip of one file per day,
 * each with its own header (a spreadsheet takes 1,048,576 rows; a large
 * brand's month is more).
 */
export const EXPORT_LAYOUTS = ['single', 'daily'] as const;
export type AnswerExportLayout = (typeof EXPORT_LAYOUTS)[number];

/** The rows a spreadsheet's sheet takes (Excel): more go in a file per day. */
export const SHEET_MAX_ROWS = 1_048_576;

export const EXPORT_STATUSES = [
  'queued',
  'running',
  'ready',
  'failed',
  'expired',
  'cancelled',
] as const;
export type AnswerExportStatus = (typeof EXPORT_STATUSES)[number];

/** The longest range one export takes, in days (00633's check). */
export const EXPORT_MAX_DAYS = 92;
/** Exports a workspace may have queued or running at once. */
export const EXPORT_MAX_OPEN = 2;
/** Exports a workspace may start in a day. */
export const EXPORT_MAX_PER_DAY = 10;
/** How long a ready file is kept (server: EXPORT_KEEP_DAYS). */
export const EXPORT_KEEP_DAYS = 7;
/** How far back the list goes. */
export const EXPORT_LIST_DAYS = 90;
/** Compressed bytes an answer takes in the file, about (1 GB for 1.2M answers). */
export const EXPORT_BYTES_PER_ANSWER = 900;

export const EXPORT_RANGES = ['7d', '30d', 'lastMonth', '90d', 'custom'] as const;
export type AnswerExportRange = (typeof EXPORT_RANGES)[number];

/** The page's filters an export keeps (the API applies them as Visibility does). */
export interface AnswerExportFilters {
  model?: string;
  region?: string;
  topicId?: string;
  stage?: FunnelStage;
}

export interface AnswerExport {
  id: string;
  status: AnswerExportStatus;
  format: AnswerExportFormat;
  layout: AnswerExportLayout;
  dayFrom: string;
  dayTo: string;
  daysDone: number;
  daysTotal: number;
  rowCount: number;
  byteSize: number;
  error: string | null;
  createdAt: string;
  readyAt: string | null;
  expiresAt: string | null;
  /** Who started it: their name now, or null once they left. */
  requestedBy: string | null;
  /** Exports ahead of a queued one in the queue. */
  ahead: number;
}

const DAY_MS = 86_400_000;
const day = (t: number) => new Date(t).toISOString().slice(0, 10);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Days from `from` to `to`, both included; NaN for a day that isn't one. */
export function daysBetween(from: string, to: string): number {
  if (!DAY.test(from) || !DAY.test(to)) return NaN;
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;
}

/**
 * A range's first and last UTC day (as Visibility's own ranges): the last
 * 7, 30 or 90 days up to today, last calendar month, or the days picked.
 * Null for a custom range not picked yet.
 */
export function exportRangeDays(
  range: AnswerExportRange,
  custom: { from: string; to: string },
  now: Date = new Date(),
): { dayFrom: string; dayTo: string } | null {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  if (range === 'custom') {
    return DAY.test(custom.from) && DAY.test(custom.to)
      ? { dayFrom: custom.from, dayTo: custom.to }
      : null;
  }
  if (range === 'lastMonth') {
    const first = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1);
    const last = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0);
    return { dayFrom: day(first), dayTo: day(last) };
  }
  const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
  return { dayFrom: day(today - (days - 1) * DAY_MS), dayTo: day(today) };
}

export type RangeProblem = 'empty' | 'order' | 'tooLong' | 'future';

/** Why a range can't be exported, or null when it can. */
export function rangeProblem(
  range: { dayFrom: string; dayTo: string } | null,
  now: Date = new Date(),
): RangeProblem | null {
  if (!range) return 'empty';
  const days = daysBetween(range.dayFrom, range.dayTo);
  if (!Number.isFinite(days)) return 'empty';
  if (days < 1) return 'order';
  if (days > EXPORT_MAX_DAYS) return 'tooLong';
  if (range.dayFrom > now.toISOString().slice(0, 10)) return 'future';
  return null;
}

/** A queued or running export: the list reads again while one is. */
export const isOpenExport = (status: AnswerExportStatus) =>
  status === 'queued' || status === 'running';
