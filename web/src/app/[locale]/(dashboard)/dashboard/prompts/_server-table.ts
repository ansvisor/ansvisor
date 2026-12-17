'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PromptTablePage, PromptTableQuery } from '@/lib/prompt-table-page';
import { readPromptTablePage, type PromptsReadOptions } from '@/lib/prompts-reads';

/**
 * A large brand's table, one page at a time from the server (Scale PR 5):
 * the rows the table shows, their figures and the menus' counts, for the
 * search, filters, sort and page picked. Small brands never call it.
 *
 * The last page stays on screen while the next is read, so nothing blinks;
 * typing waits a moment before it asks; and the page after the one shown is
 * read ahead, so Next is instant. A read the person has moved past is dropped.
 */

export interface ServerTableSource {
  brandId: string;
  /** The page read's window and location. */
  options: PromptsReadOptions;
  /** Bumped with each read of the page: the rows are read again. */
  version: number;
}

/** How long typing in the search waits before it asks the server. */
export const SEARCH_WAIT_MS = 300;
/** The most pages kept in this browser for a source: the ones read ahead. */
const KEPT_PAGES = 20;

type Query = PromptTableQuery & { volumes: boolean };

export function useServerTablePage(source: ServerTableSource | null, query: Query | null) {
  const [page, setPage] = useState<PromptTablePage | null>(null);
  const [failed, setFailed] = useState(false);
  const [reading, setReading] = useState(false);
  const kept = useRef(new Map<string, PromptTablePage>());
  const keptFor = useRef('');
  const seq = useRef(0);
  const lastSearch = useRef<string | null>(null);

  const sourceKey = source ? JSON.stringify([source.brandId, source.options, source.version]) : '';
  if (keptFor.current !== sourceKey) {
    keptFor.current = sourceKey;
    kept.current = new Map();
  }

  // The source as last rendered: the reads follow its key, not each new object.
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const fetchPage = useCallback(
    (q: Query) => {
      const source = sourceRef.current;
      if (!source) return Promise.reject(new Error('no source'));
      const key = JSON.stringify(q);
      const hit = kept.current.get(key);
      if (hit) return Promise.resolve(hit);
      return readPromptTablePage(source.brandId, source.options, q).then((read) => {
        if (keptFor.current === sourceKey) {
          kept.current.set(key, read);
          while (kept.current.size > KEPT_PAGES) {
            kept.current.delete(kept.current.keys().next().value as string);
          }
        }
        return read;
      });
    },
    [sourceKey],
  );

  const queryKey = query ? JSON.stringify(query) : '';
  useEffect(() => {
    if (!source || !query) return undefined;
    const mine = ++seq.current;
    // Typing waits; any other change (a filter, a sort, a page) asks at once.
    const typing = lastSearch.current !== null && lastSearch.current !== query.search;
    lastSearch.current = query.search;
    const timer = setTimeout(
      () => {
        setReading(true);
        fetchPage(query)
          .then((read) => {
            if (mine !== seq.current) return;
            setPage(read);
            setFailed(false);
            setReading(false);
            // The next page, read ahead.
            const next = { ...query, page: read.page + 1 };
            if ((read.page + 1) * read.pageSize < read.total) void fetchPage(next).catch(() => {});
          })
          .catch((err) => {
            if (mine !== seq.current) return;
            console.error('Failed to read the prompts table page:', err);
            setFailed(true);
            setReading(false);
          });
      },
      typing ? SEARCH_WAIT_MS : 0,
    );
    return () => clearTimeout(timer);
    // queryKey stands for query.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchPage, queryKey]);

  // Another brand: nothing of the last one's shows.
  const brandId = source?.brandId ?? null;
  const [pageBrand, setPageBrand] = useState(brandId);
  if (pageBrand !== brandId) {
    setPageBrand(brandId);
    setPage(null);
    setFailed(false);
  }

  const retry = useCallback(() => {
    kept.current = new Map();
    setFailed(false);
    if (query) {
      const mine = ++seq.current;
      setReading(true);
      fetchPage(query)
        .then((read) => {
          if (mine !== seq.current) return;
          setPage(read);
          setReading(false);
        })
        .catch(() => {
          if (mine !== seq.current) return;
          setFailed(true);
          setReading(false);
        });
    }
    // queryKey stands for query.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchPage, queryKey]);

  return { page: source ? page : null, failed, reading, retry };
}
