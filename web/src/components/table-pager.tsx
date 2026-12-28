'use client';

/**
 * Client-side table pagination shared by the citations page and the prompt
 * detail Top Sources card: a fixed page size, a state hook that resets on
 * filter changes, and the Previous/Next footer row. A table may let people
 * pick its rows per page (usePageSize), as Search Console does.
 */

import { useCallback, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export const PAGE_SIZE = 100;

export { PAGE_SIZE_OPTIONS, SHORT_PAGE_SIZE_OPTIONS, parsePageSize } from '@/lib/page-size';
import { PAGE_SIZE_OPTIONS, parsePageSize } from '@/lib/page-size';

/**
 * Rows per page, remembered in this browser under `storageKey`. Starts at
 * `initial` when nothing (or nothing valid, one of `options`) is stored.
 */
export function usePageSize(
  storageKey: string,
  initial: number = PAGE_SIZE,
  options: readonly number[] = PAGE_SIZE_OPTIONS,
): [number, (size: number) => void] {
  const [size, setSize] = useState<number>(() => {
    if (typeof window === 'undefined') return initial;
    try {
      return parsePageSize(window.localStorage.getItem(storageKey), options) ?? initial;
    } catch {
      return initial;
    }
  });
  const choose = useCallback(
    (next: number) => {
      setSize(next);
      try {
        window.localStorage.setItem(storageKey, String(next));
      } catch {
        // Private mode or storage full: the choice lasts for this visit.
      }
    },
    [storageKey],
  );
  return [size, choose];
}

/**
 * Per-table pagination state.
 * resetKey — pass a JSON.stringify of the active filters so the pager
 * automatically jumps back to page 0 whenever any filter changes.
 */
export function usePagination(totalRows: number, resetKey: unknown, pageSize: number = PAGE_SIZE) {
  const [page, setPage] = useState(0);

  // Adjust-state-during-render pattern: jump back to page 0 when the key changes.
  const [prevResetKey, setPrevResetKey] = useState(resetKey);
  if (prevResetKey !== resetKey) {
    setPrevResetKey(resetKey);
    setPage(0);
  }

  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
  const clampedPage = Math.min(page, totalPages - 1);

  return {
    page: clampedPage,
    setPage,
    totalPages,
    start: clampedPage * pageSize,
    end: Math.min((clampedPage + 1) * pageSize, totalRows),
  };
}

export function TablePager({
  page,
  totalPages,
  total,
  allRows = total,
  start,
  end,
  onPage,
  pageSize,
  onPageSize,
  pageSizes = PAGE_SIZE_OPTIONS,
}: {
  page: number;
  totalPages: number;
  total: number;
  /** Every row there is, where only the first ones are read; for the card's picture. */
  allRows?: number;
  start: number;
  end: number;
  onPage: (p: number) => void;
  /** With onPageSize, a "Rows per page" choice shows beside the pages. */
  pageSize?: number;
  onPageSize?: (size: number) => void;
  /** The rows per page to choose from, the fewest first. */
  pageSizes?: readonly number[];
}) {
  const t = useTranslations('common.pager');
  const sizes = onPageSize !== undefined && pageSize !== undefined;
  // The choice stays while there are more rows than its smallest option, so
  // someone who picked 1,000 can come back down.
  if (totalPages <= 1 && !(sizes && total > pageSizes[0])) return null;

  return (
    // Which rows these are, for the card's picture (lib/card-image.ts).
    <div
      data-slot="table-pager"
      data-start={start}
      data-total={allRows}
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t px-4 py-3"
    >
      <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
        {/* Strings, so the numbers read exactly as before (no grouping). */}
        {t('range', { start: String(start + 1), end: String(end), total: String(total) })}
      </span>
      <div className="flex flex-wrap items-center gap-2">
        {sizes && (
          <>
            <span className="text-xs whitespace-nowrap text-muted-foreground">
              {t('rowsPerPage')}
            </span>
            <Select
              value={String(pageSize)}
              onValueChange={(v) => {
                const next = parsePageSize(v as string | null, pageSizes);
                if (next) onPageSize(next);
              }}
              items={pageSizes.map((n) => ({ value: String(n), label: String(n) }))}
            >
              <SelectTrigger className="h-7 text-xs tabular-nums" aria-label={t('rowsPerPage')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {pageSizes.map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        )}
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-7 px-3 text-xs"
            disabled={page === 0}
            onClick={() => onPage(page - 1)}
          >
            {t('previous')}
          </Button>
          <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
            {page + 1} / {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            className="h-7 px-3 text-xs"
            disabled={page >= totalPages - 1}
            onClick={() => onPage(page + 1)}
          >
            {t('next')}
          </Button>
        </div>
      </div>
    </div>
  );
}
