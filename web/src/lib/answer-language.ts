import { LOW_SAMPLE_ANSWERS } from '@/lib/insights-summary';
import type { DayWindow } from '@/lib/insights-windows';
import type { MentionsQuery } from '@/lib/mentions-filters';

/**
 * Answers that came in another language than their prompt (#4237), read from
 * the text when an answer is saved (server lib/answer-language.js). A label
 * only: no score reads it. An answer whose language isn't clear isn't marked.
 */

/** The answers lists' choice: only the answers in another language. */
export const OTHER_LANGUAGE = 'other';
export type LanguageChoice = typeof OTHER_LANGUAGE | '';

/** A marked answer's language code; null for an answer that isn't marked. */
export function parseOtherLanguage(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

export interface LanguageRow {
  platform: string;
  /** The market it was asked in; null when none was set. */
  region: string | null;
  /** Answers whose language was read, and those in another than their prompt's. */
  read: number;
  other: number;
}

export interface AnswerLanguages {
  /** The first UTC day whose languages were read, when the window has days that weren't. */
  countedFrom: string | null;
  read: number;
  other: number;
  /** Per platform and market, most in another language first. */
  rows: LanguageRow[];
}

type Raw = Record<string, unknown>;
const num = (r: Raw, key: string): number => Number(r[key] ?? 0) || 0;

/** mentions_answer_language's jsonb (00794); null when there is nothing to read. */
export function parseAnswerLanguages(raw: unknown): AnswerLanguages | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Raw;
  return {
    countedFrom: typeof r.counted_from === 'string' ? r.counted_from : null,
    read: num(r, 'read'),
    other: num(r, 'other'),
    rows: (Array.isArray(r.rows) ? (r.rows as Raw[]) : []).map((row) => ({
      platform: String(row.platform ?? ''),
      region: typeof row.region === 'string' && row.region !== '' ? row.region : null,
      read: num(row, 'read'),
      other: num(row, 'other'),
    })),
  };
}

/** At least this many answers and this share (%) in another language make a row worth a look. */
const MIN_OTHER = 3;
const MIN_SHARE = 5;

export const otherShare = (row: Pick<LanguageRow, 'read' | 'other'>): number =>
  row.read === 0 ? 0 : (row.other * 100) / row.read;

/** The platforms and markets worth a look: enough answers, and more than a stray few. */
export const languageRowsToShow = (rows: LanguageRow[]): LanguageRow[] =>
  rows.filter(
    (r) => r.read >= LOW_SAMPLE_ANSWERS && r.other >= MIN_OTHER && otherShare(r) >= MIN_SHARE,
  );

const DAY_MS = 86_400_000;
const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * The window mentions_answer_language counts for a query, for the list of the
 * same answers: whole UTC days, or the bare range under two days.
 */
export function languageListWindow(
  query: MentionsQuery,
  now: number = Date.now(),
): { days: DayWindow } | { dateFrom: string; dateTo?: string } {
  const to = query.to ? Date.parse(query.to) : now;
  const days = Math.max(1, Math.ceil((to - Date.parse(query.from)) / DAY_MS - 1 / 24));
  if (days < 2) return { dateFrom: query.from, ...(query.to ? { dateTo: query.to } : {}) };
  return { days: { dayFrom: utcDay(to - (days - 1) * DAY_MS), dayTo: utcDay(to) } };
}
