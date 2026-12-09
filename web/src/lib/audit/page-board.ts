import type { AuditedPage, AuditPageWorkStatus } from '@/lib/actions/audits';

/**
 * Site Audit › Pages' Board (?tab=pages&view=board): the audited pages in one
 * column per work status (00597), as Tracked Prompts' Board shows prompts.
 * The pages with no status come first. Each column is read from the server
 * a page at a time, most recently audited first, as the list is.
 */

/** The Pages tab's views: the list, or the Board. */
export const AUDIT_PAGE_VIEWS = ['list', 'board'] as const;
export type AuditPageView = (typeof AUDIT_PAGE_VIEWS)[number];

/** The view an address asks for (`?view=board`); the list otherwise. */
export function parseAuditPageView(value: string | null): AuditPageView {
  return value === 'board' ? 'board' : 'list';
}

/** The Board's columns, left to right; `none` holds the pages with no work status. */
export const AUDIT_BOARD_COLUMNS = ['none', 'todo', 'in_progress', 'done'] as const;
export type AuditBoardColumn = (typeof AUDIT_BOARD_COLUMNS)[number];

/** The cards a column reads at a time: its first ones, then each "Show more". */
export const AUDIT_BOARD_CARDS = 20;

/** The most cards a column reads again after the list changed: one read's most (LIST_MAX_LIMIT). */
const REREAD_MAX = 100;

/** A page's column. */
export function auditBoardColumn(status: AuditPageWorkStatus | null | undefined): AuditBoardColumn {
  return status ?? 'none';
}

/** Each column's cards read so far, and how many it holds in all. */
export type AuditBoardColumns = Record<AuditBoardColumn, { items: AuditedPage[]; total: number }>;

/**
 * How many cards a column reads again after the list changed: as many as it
 * showed, in whole pages, so the cards it showed stay on screen.
 */
export function auditBoardRereadLimit(shown: number): number {
  const pages = Math.max(1, Math.ceil(shown / AUDIT_BOARD_CARDS));
  return Math.min(REREAD_MAX, pages * AUDIT_BOARD_CARDS);
}

/**
 * A column's next cards after the ones read so far. A page read twice (one
 * audited between the two reads moves up and shifts the rest) is kept once,
 * where it was first.
 */
export function appendAuditBoardPage(
  read: readonly AuditedPage[],
  next: readonly AuditedPage[],
): AuditedPage[] {
  const seen = new Set(read.map((page) => page.key));
  return [...read, ...next.filter((page) => !seen.has(page.key))];
}

/**
 * The columns with a page moved to the status given, before the server says
 * so: out of its column, into the new one where its last audit places it
 * among the cards read (most recent first), each count following.
 */
export function moveAuditBoardCard(
  columns: AuditBoardColumns,
  page: AuditedPage,
  status: AuditPageWorkStatus | null,
): AuditBoardColumns {
  const from = auditBoardColumn(page.workStatus);
  const to = auditBoardColumn(status);
  if (from === to) return columns;
  const moved = { ...page, workStatus: status };
  const source = columns[from];
  const target = columns[to];
  const items = target.items.filter((p) => p.key !== page.key);
  const at = items.findIndex((p) => p.lastAuditedAt < moved.lastAuditedAt);
  if (at === -1) items.push(moved);
  else items.splice(at, 0, moved);
  return {
    ...columns,
    [from]: {
      items: source.items.filter((p) => p.key !== page.key),
      total: Math.max(0, source.total - 1),
    },
    [to]: { items, total: target.total + 1 },
  };
}
