/**
 * The rows per page a table may offer (TablePager), apart from the client
 * component so the server can check a page size too (/api/prompts/read).
 */

/** The rows per page a person can pick (owner, 17 Dec 2026). */
export const PAGE_SIZE_OPTIONS = [50, 100, 250, 500, 1000] as const;

/** The same after 10, for a list that opens with ten rows (owner, 28 Dec 2026): Fan-outs. */
export const SHORT_PAGE_SIZE_OPTIONS = [10, ...PAGE_SIZE_OPTIONS] as const;

/** A stored rows-per-page choice, when it is one of the options. */
export function parsePageSize(
  value: string | null,
  options: readonly number[] = PAGE_SIZE_OPTIONS,
): number | null {
  const n = Number(value);
  return options.includes(n) ? n : null;
}
