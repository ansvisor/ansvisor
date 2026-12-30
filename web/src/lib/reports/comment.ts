/**
 * The team's own comment on a report (#4266), kept beside the report's
 * snapshot (00809): plain text shown above the executive summary.
 */

/** The most characters a comment holds (00809's check). */
export const REPORT_COMMENT_MAX = 1500;

export interface ReportComment {
  text: string;
  /** When it was last written (ISO). */
  updatedAt: string;
  /** The workspace it comes from; a white label's company name goes first. */
  workspace: string | null;
}

/** The columns a read needs, the workspace's name with them. */
export const REPORT_COMMENT_COLUMNS =
  'comment, comment_updated_at, brands(organizations(name))' as const;

/** Text as it is saved: one kind of line break, no more than one empty line in a row. */
export function cleanReportComment(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Characters as Postgres counts them (char_length): an emoji is one, not two. */
export function commentLength(text: string): number {
  return [...text].length;
}

interface CommentRow {
  comment?: string | null;
  comment_updated_at?: string | null;
  brands?: unknown;
}

const first = (value: unknown): unknown => (Array.isArray(value) ? value[0] : value);

/** A report row's comment; null for none. */
export function reportCommentOf(row: CommentRow): ReportComment | null {
  if (!row.comment || !row.comment_updated_at) return null;
  const brand = first(row.brands) as { organizations?: unknown } | null | undefined;
  const organization = first(brand?.organizations) as { name?: string | null } | null | undefined;
  return {
    text: row.comment,
    updatedAt: row.comment_updated_at,
    workspace: organization?.name ?? null,
  };
}

/**
 * Letters the PDF's font (Inter) has no shapes for, which would print as
 * empty boxes: the PDF then points to the online report instead.
 */
const NOT_IN_PDF =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Thai}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Tamil}]/u;

export function pdfCanPrint(text: string): boolean {
  return !NOT_IN_PDF.test(text);
}
