import { parseAnswerForms, type AnswerForm } from '@/lib/answer-forms';
import { parseOtherLanguage, type LanguageChoice } from '@/lib/answer-language';
import { parseAnswerPlace, type AnswerPlace } from '@/lib/answer-place';
import { mentionExcerpt } from '@/lib/mention-match';
import type { BreakdownMetric } from '@/lib/insights-breakdown';
import type { MetricWindow } from '@/lib/insights-windows';

/**
 * The answers behind an Insights card (the breakdown panel's Answers tab):
 * the prompt_results the card's number is read from, for the same window and
 * filters, a page at a time (keyset, no total). Shared by the server action and its tests; the
 * action file only exports async functions ('use server').
 */

export const ANSWERS_PAGE_SIZE = 25;

/** About this many characters of the answer, cut on whole words. */
export const ANSWER_EXCERPT_CHARS = 200;

/**
 * What an answer says about the brand. An answer with no text is "noAnswer":
 * nothing was tracked, so it is never read as "not mentioned".
 */
export type AnswerStatus = 'mentioned' | 'notMentioned' | 'noAnswer';

export interface InsightsAnswer {
  id: string;
  promptId: string;
  promptText: string;
  platform: string;
  model: string | null;
  region: string | null;
  createdAt: string;
  status: AnswerStatus;
  /** The brand's place among the brands the answer names; null when it isn't placed. */
  position: number | null;
  /** Where in the answer your name first appears; null for a short answer, or one not read yet. */
  place: AnswerPlace | null;
  /** How it names you, every form it uses; none when unknown or not read yet. */
  forms: AnswerForm[];
  /** The answer's language when it isn't its prompt's, else null. */
  otherLanguage: string | null;
  excerpt: string;
  /** Sources the answer cited, and how many of them are the brand's own domains. */
  sources: number;
  ownSources: number;
}

/**
 * One page, newest first. There is no total: counting every answer of a big
 * brand's topic over All time walks all of them, past the statement timeout
 * (review on #2737), so a page reads one answer more than it shows and says
 * whether there is a next one.
 */
export interface InsightsAnswersPage {
  answers: InsightsAnswer[];
  /** Where the next page starts (the last answer shown), or null on the last page. */
  nextCursor: string | null;
  pageSize: number;
}

export const emptyAnswersPage = (): InsightsAnswersPage => ({
  answers: [],
  nextCursor: null,
  pageSize: ANSWERS_PAGE_SIZE,
});

/**
 * Keyset paging over (created_at, id), the order the answers are listed in:
 * a page starts after the last answer of the one before, so a later page is
 * as cheap as the first (no OFFSET over prompt_results).
 */
export interface AnswersCursor {
  createdAt: string;
  id: string;
}

export function encodeAnswersCursor(row: { created_at: string; id: string }): string {
  return `${row.created_at}|${row.id}`;
}

const CURSOR_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CURSOR_AT = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}(:?\d{2})?)?$/;

/** A cursor from the caller, or null (the first page) when it is absent or malformed. */
export function parseAnswersCursor(cursor: unknown): AnswersCursor | null {
  if (typeof cursor !== 'string' || cursor.length > 80) return null;
  const at = cursor.lastIndexOf('|');
  if (at < 0) return null;
  const createdAt = cursor.slice(0, at);
  const id = cursor.slice(at + 1);
  return CURSOR_AT.test(createdAt) && CURSOR_ID.test(id) ? { createdAt, id } : null;
}

/**
 * Prompt ids per request when a read is narrowed to a funnel stage's prompts:
 * a stage can hold thousands, and every id goes into the request's URL.
 */
export const STAGE_PROMPT_CHUNK = 300;

export function chunkIds(ids: readonly string[], size = STAGE_PROMPT_CHUNK): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += size) chunks.push(ids.slice(i, i + size));
  return chunks;
}

/**
 * Newest first by (created_at, id), the order the answers are listed in, to
 * merge pages read in parts. Within a millisecond the text decides: Postgres
 * writes the fraction without trailing zeros, and a shorter one sorts first.
 */
export function newestFirst(
  a: { created_at: string; id: string },
  b: { created_at: string; id: string },
): number {
  const byTime = Date.parse(b.created_at) - Date.parse(a.created_at);
  if (byTime !== 0) return byTime;
  if (a.created_at !== b.created_at) return a.created_at < b.created_at ? 1 : -1;
  return a.id === b.id ? 0 : a.id < b.id ? 1 : -1;
}

/** The PostgREST `or` filter for "listed after the cursor", newest first. */
export function afterCursorFilter(c: AnswersCursor): string {
  return `created_at.lt."${c.createdAt}",and(created_at.eq."${c.createdAt}",id.lt.${c.id})`;
}

/**
 * The created_at bounds of the card's window, as insights_breakdown_groups
 * (00129) reads them: whole UTC days from the first day's midnight to before
 * the midnight after the last, or a timestamp range inclusive on both ends.
 * An absent bound is open (All time).
 */
export function answersCreatedAtBounds(win: MetricWindow): {
  gte?: string;
  lt?: string;
  lte?: string;
} {
  if (win.kind === 'days') {
    const { dayFrom, dayTo } = win.days;
    return {
      ...(dayFrom ? { gte: `${dayFrom}T00:00:00.000Z` } : {}),
      ...(dayTo ? { lt: nextDay(dayTo) } : {}),
    };
  }
  return {
    ...(win.from ? { gte: win.from } : {}),
    ...(win.to ? { lte: win.to } : {}),
  };
}

function nextDay(day: string): string {
  const d = new Date(`${day}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString();
}

/**
 * Which answers a card counts: Visibility reads every answer; Mentions'
 * total comes from the answers that name the brand.
 */
export const mentionedOnly = (metric: BreakdownMetric) => metric === 'mentions';

/**
 * One answer a day (00609): the UTC days a page of answers falls on, first
 * and last, as prompt_results_superseded takes them, to leave out an answer
 * a later one replaced on its day, as Visibility's counts do. Null for no
 * answers.
 */
export function answersUtcDays(
  rows: readonly { created_at: string }[],
): { from: string; to: string } | null {
  const days = rows.map((row) => new Date(row.created_at).toISOString().slice(0, 10)).sort();
  return days.length > 0 ? { from: days[0], to: days[days.length - 1] } : null;
}

/** The Answers tab's own filter, on how an answer names you and its language. */
export interface AnswerNaming {
  /** Where in the answer your name first appears (#4241). */
  place?: AnswerPlace | '';
  /** In a list, a sentence or a table (#4242). */
  form?: AnswerForm | '';
  /** Only the answers in another language than their prompt (#4237). */
  language?: LanguageChoice;
  /** One platform's answers (`platform`, not a model as the filters' `model`). */
  platform?: string;
  /** With `language`: only the prompts whose text has this. */
  search?: string;
}

/** One prompt_results row as the action reads it. */
export interface AnswerRow {
  id: string;
  prompt_id: string;
  platform: string;
  model_used: string | null;
  region: string | null;
  created_at: string;
  response: string | null;
  citations: unknown;
  mention_count: number | null;
  mention_position: number | null;
  mention_place?: string | null;
  mention_forms?: string[] | null;
  answer_language?: string | null;
  language_mismatch?: boolean | null;
  citation_count: number | null;
  prompts?: { text?: string | null } | { text?: string | null }[] | null;
}

/** A row as the Answers tab shows it, its excerpt around the brand's first mention. */
export function mapAnswerRow(row: AnswerRow, brandTerms: string[]): InsightsAnswer {
  const response = row.response ?? '';
  const prompt = Array.isArray(row.prompts) ? row.prompts[0] : row.prompts;
  const status: AnswerStatus = !response.trim()
    ? 'noAnswer'
    : (row.mention_count ?? 0) > 0
      ? 'mentioned'
      : 'notMentioned';
  return {
    id: row.id,
    promptId: row.prompt_id,
    promptText: prompt?.text ?? '',
    platform: row.platform,
    model: row.model_used ?? null,
    region: row.region ?? null,
    createdAt: row.created_at,
    status,
    position: status === 'mentioned' ? (row.mention_position ?? null) : null,
    place: status === 'mentioned' ? parseAnswerPlace(row.mention_place) : null,
    forms: status === 'mentioned' ? parseAnswerForms(row.mention_forms) : [],
    otherLanguage: row.language_mismatch ? parseOtherLanguage(row.answer_language) : null,
    excerpt: status === 'noAnswer' ? '' : answerExcerpt(response, brandTerms),
    sources: Array.isArray(row.citations) ? row.citations.length : 0,
    ownSources: row.citation_count ?? 0,
  };
}

/** About 200 characters of the answer as prose, around the brand's name when it has one. */
export function answerExcerpt(response: string, brandTerms: string[]): string {
  const excerpt = mentionExcerpt(response, brandTerms);
  if (excerpt.length <= ANSWER_EXCERPT_CHARS + 2) return excerpt;
  // mentionExcerpt keeps ~110 characters each side of the name; trim the end.
  const end = excerpt.lastIndexOf(' ', ANSWER_EXCERPT_CHARS);
  return `${excerpt.slice(0, end > 0 ? end : ANSWER_EXCERPT_CHARS).trimEnd()}…`;
}
