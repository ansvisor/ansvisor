'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  needsMoves,
  needsVolumes,
  type PromptTablePage,
  type PromptTableQuery,
} from '@/lib/prompt-table-page';
import {
  readMatchingPrompts,
  readPromptTablePage,
  readPromptTexts,
  type PromptsReadOptions,
} from '@/lib/prompts-reads';
import type { Prompt } from '@/types';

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
  /**
   * The first page, read with the summary for the query the page sent
   * (its key, tableQueryKey): shown without a read of its own.
   */
  seed?: { key: string; page: PromptTablePage } | null;
}

/** A query's key: the first page read with the summary is matched by it. */
export function tableQueryKey(query: Query): string {
  return JSON.stringify(query);
}

/** How long typing in the search waits before it asks the server. */
export const SEARCH_WAIT_MS = 300;
/** How long a page waits for its volumes before its rows are asked for without them. */
export const FULL_WAIT_MS = 400;
/** The most pages kept in this browser for a source: the ones read ahead. */
const KEPT_PAGES = 20;

export type Query = PromptTableQuery & { volumes: boolean };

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
    kept.current = new Map(source?.seed ? [[source.seed.key, source.seed.page]] : []);
  }

  // The source as last rendered: the reads follow its key, not each new object.
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const fetchPage = useCallback(
    (q: Query) => {
      const source = sourceRef.current;
      if (!source) return Promise.reject(new Error('no source'));
      const key = tableQueryKey(q);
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

  // The page with its volumes, and without them when they keep it waiting:
  // the rows show first, their Demand and the menus' counts a moment later.
  const lightTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const load = useCallback(
    (q: Query) => {
      const mine = ++seq.current;
      const current = () => mine === seq.current;
      const light: Query | null =
        needsVolumes(q) || needsMoves(q) ? null : { ...q, volumes: false };
      let shown: PromptTablePage | null = null;
      let done = false;
      const show = (read: PromptTablePage) => {
        shown = read;
        setPage(read);
        setFailed(false);
        setReading(false);
      };
      clearTimeout(lightTimer.current);
      setReading(true);
      if (light && !kept.current.has(tableQueryKey(q))) {
        const seeded = kept.current.get(tableQueryKey(light));
        if (seeded) show(seeded);
        else {
          lightTimer.current = setTimeout(() => {
            if (!current() || done) return;
            fetchPage(light)
              .then((read) => {
                if (current() && !done) show(read);
              })
              // The page with its volumes says whether the read failed.
              .catch(() => {});
          }, FULL_WAIT_MS);
        }
      }
      fetchPage(q)
        .then((read) => {
          done = true;
          if (!current()) return;
          show(read);
          // The next page, read ahead.
          const next = { ...q, page: read.page + 1 };
          if ((read.page + 1) * read.pageSize < read.total) void fetchPage(next).catch(() => {});
        })
        .catch((err) => {
          done = true;
          if (!current()) return;
          console.error('Failed to read the prompts table page:', err);
          // The rows already up stay, without their volumes.
          if (shown) show({ ...shown, partial: false, volumesDegraded: true });
          else {
            setFailed(true);
            setReading(false);
          }
        });
    },
    [fetchPage],
  );

  const queryKey = query ? JSON.stringify(query) : '';
  useEffect(() => {
    if (!source || !query) return undefined;
    // Typing waits; any other change (a filter, a sort, a page) asks at once.
    const typing = lastSearch.current !== null && lastSearch.current !== query.search;
    lastSearch.current = query.search;
    // A read the person has moved past is dropped, also while typing waits.
    seq.current += 1;
    const timer = setTimeout(() => load(query), typing ? SEARCH_WAIT_MS : 0);
    return () => {
      clearTimeout(timer);
      clearTimeout(lightTimer.current);
    };
    // queryKey stands for query.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, queryKey]);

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
    if (query) load(query);
    // queryKey stands for query.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, queryKey]);

  return { page: source ? page : null, failed, reading, retry };
}

/**
 * Every prompt matching a large brand's search and filters, for "Select all
 * matching": the browser has one page of them. Read when asked for (`read`),
 * and again after a change (the source's version) while the selection the
 * rows were read for (`key`) stands, so a bulk action always sees them as
 * they are now.
 */
export function useServerMatching(
  source: ServerTableSource | null,
  query: Query | null,
  key: string,
  selected: boolean,
) {
  const [matching, setMatching] = useState<{ key: string; version: number; rows: Prompt[] } | null>(
    null,
  );
  const [reading, setReading] = useState(false);
  const latest = useRef({ source, query, key });
  useEffect(() => {
    latest.current = { source, query, key };
  });

  /** The rows, or null when the filters changed while they were read. */
  const read = useCallback(async (): Promise<Prompt[] | null> => {
    const { source, query, key } = latest.current;
    if (!source || !query) return null;
    setReading(true);
    try {
      const rows = await readMatchingPrompts(source.brandId, source.options, query);
      if (latest.current.key !== key) return null;
      setMatching({ key, version: source.version, rows });
      return rows;
    } finally {
      setReading(false);
    }
  }, []);

  const version = source?.version;
  const stale = selected && matching?.key === key && matching.version !== version;
  useEffect(() => {
    if (!stale) return;
    // The rows read before stand in until these are back, or if they fail.
    read().catch((err) => console.error('Failed to read the matching prompts again:', err));
  }, [stale, version, read]);

  return { rows: selected && matching?.key === key ? matching.rows : null, reading, read };
}

const NO_TEXTS: string[] = [];

/**
 * Every prompt's text, for the duplicate checks of a large brand's dialogs:
 * read once one is open (`wanted`), as they grow with the brand.
 */
export function useServerPromptTexts(source: ServerTableSource | null, wanted: boolean): string[] {
  const [read, setRead] = useState<{ key: string; texts: string[] } | null>(null);
  const key = source && wanted ? JSON.stringify([source.brandId, source.version]) : null;
  const sourceRef = useRef(source);
  useEffect(() => {
    sourceRef.current = source;
  });
  useEffect(() => {
    const source = sourceRef.current;
    if (!key || !source) return undefined;
    let cancelled = false;
    readPromptTexts(source.brandId, source.options).then(
      (texts) => {
        if (!cancelled) setRead({ key, texts });
      },
      (err) => console.error("Failed to read the prompts' texts:", err),
    );
    return () => {
      cancelled = true;
    };
  }, [key]);
  return key !== null && read?.key === key ? read.texts : NO_TEXTS;
}

// The brands this browser last saw paged on the server: their next read asks
// for the table's first page with the summary. A wrong guess costs a volumes
// read the page makes anyway; no guess costs one read after the other.
const SERVER_BRANDS_KEY = 'ansvisor.prompts.serverBrands';
const KEPT_BRANDS = 50;

function serverBrands(): string[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(SERVER_BRANDS_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

/** Whether a brand's table paged on the server when this browser last read it. */
export function expectsServerPaging(brandId: string): boolean {
  return serverBrands().includes(brandId);
}

/** Notes whether a brand's table pages on the server, for its next read. */
export function rememberServerPaging(brandId: string, paged: boolean) {
  const brands = serverBrands().filter((id) => id !== brandId);
  if (paged) brands.unshift(brandId);
  try {
    window.localStorage.setItem(SERVER_BRANDS_KEY, JSON.stringify(brands.slice(0, KEPT_BRANDS)));
  } catch {
    // Storage full or off: the next read just takes one read after the other.
  }
}
