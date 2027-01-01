'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  listFocusCategories,
  listPickerProducts,
  type FocusCategory,
  type PickerProduct,
} from '@/lib/catalog-client';
import { formatNumber } from '@/lib/format';
import { listPickerPages, type PickerPage } from '@/lib/prompts/picker-pages';
import { MAX_PICKED, type SuggestionPicks } from '@/lib/prompts/suggestion-source';
import { priceText } from '@/lib/shopping/price';
import { cn } from '@/lib/utils';

/**
 * Picked items for Find New Prompts (owner, 2026-12-22, option A): the
 * store's categories and products, or a site's pages (from Analytics, else
 * the site's own list),
 * searched and scrolled, up to MAX_PICKED in all. Find writes the next list from those only, in the same model
 * calls as any list; Cancel keeps the picks as they were.
 */

const SEARCH_DELAY_MS = 300;
const NO_PICKS: SuggestionPicks = { categories: [], products: [], pages: [] };
export type PickTab = 'categories' | 'products' | 'pages';
type Tab = PickTab;
type Row = { id: string; name: string; detail: string; extra: string };
/** `site`: pages without Analytics, listed with their AI citations and titles. */
type Page = { rows: Row[]; total: number; site?: boolean };

const categoryRow = (c: FocusCategory): Row => ({
  id: c.id,
  name: c.name,
  detail: formatNumber(c.products),
  extra:
    c.priceLow === null || c.priceHigh === null
      ? '—'
      : c.priceLow === c.priceHigh
        ? priceText(c.priceLow, c.currency)
        : `${priceText(c.priceLow, c.currency)} – ${priceText(c.priceHigh, c.currency)}`,
});

const pageRow = (p: PickerPage): Row => ({
  id: p.path,
  name: p.path,
  detail: formatNumber(p.sessions),
  extra: formatNumber(p.aiSessions),
});

const listedPageRow = (p: PickerPage): Row => ({
  id: p.path,
  name: p.path,
  detail: formatNumber(p.citations ?? 0),
  extra: p.title ?? '—',
});

const productRow = (p: PickerProduct): Row => ({
  id: p.id,
  name: p.title,
  detail: p.price === null ? '—' : priceText(p.price, p.currency),
  extra: p.category ?? '—',
});

export function SuggestionPicksDialog({
  brandId,
  tabs,
  initial,
  single,
  onCancel,
  onFind,
}: {
  brandId: string;
  /** The tabs this brand has: a store's catalog, a site's pages, or both. */
  tabs: readonly PickTab[];
  initial: SuggestionPicks;
  /** One item is picked, a new one in place of the last; the words that go with it. */
  single?: { title: string; description: string; action: string };
  onCancel: () => void;
  onFind: (picks: SuggestionPicks) => void;
}) {
  const t = useTranslations('prompts.suggestions.picks');
  const [tab, setTab] = useState<Tab>(tabs[0] ?? 'categories');
  const [picks, setPicks] = useState<SuggestionPicks>(initial);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  // The page read for a tab and a search (`key`): another key's is still loading.
  const [loaded, setLoaded] = useState<{ key: string; page: Page | null } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(
    async (offset: number): Promise<Page | null> => {
      if (tab === 'pages') {
        const result = await listPickerPages(brandId, { search: query, offset });
        if (!result) return null;
        const site = result.from === 'site';
        return {
          rows: result.pages.map(site ? listedPageRow : pageRow),
          total: result.total,
          site,
        };
      }
      if (tab === 'categories') {
        const result = await listFocusCategories(brandId, {
          search: query,
          order: 'best_selling',
          offset,
          exclude: [],
        });
        return result.ok
          ? { rows: result.value.categories.map(categoryRow), total: result.value.total }
          : null;
      }
      const result = await listPickerProducts(brandId, { search: query, offset });
      return result.ok
        ? { rows: result.value.products.map(productRow), total: result.value.total }
        : null;
    },
    [brandId, tab, query],
  );

  const key = `${tab}|${query}`;
  useEffect(() => {
    let cancelled = false;
    void load(0).then((page) => {
      if (!cancelled) setLoaded({ key, page });
    });
    return () => {
      cancelled = true;
    };
  }, [load, key]);
  const current = loaded?.key === key ? loaded : null;
  const page = current?.page ?? null;
  const failed = current !== null && current.page === null;
  const columns = tab === 'pages' && page?.site ? 'sitePages' : tab;

  const more = async () => {
    if (!page) return;
    setLoadingMore(true);
    const next = await load(page.rows.length);
    setLoadingMore(false);
    if (next) setLoaded({ key, page: { ...next, rows: [...page.rows, ...next.rows] } });
  };

  const count = picks.categories.length + picks.products.length + picks.pages.length;
  const full = !single && count >= MAX_PICKED;
  const pickedIds = useMemo(
    () =>
      new Set([
        ...picks.categories.map((c) => c.id),
        ...picks.products.map((p) => p.id),
        ...picks.pages.map((p) => p.path),
      ]),
    [picks],
  );

  const toggle = (row: Row, on: boolean) =>
    setPicks((prev) => {
      const has = pickedIds.has(row.id);
      if (on && (has || full)) return prev;
      if (single && on) prev = NO_PICKS;
      if (tab === 'pages') {
        return {
          ...prev,
          pages: on
            ? [...prev.pages, { path: row.id }]
            : prev.pages.filter((p) => p.path !== row.id),
        };
      }
      if (tab === 'categories') {
        return {
          ...prev,
          categories: on
            ? [...prev.categories, { id: row.id, name: row.name }]
            : prev.categories.filter((c) => c.id !== row.id),
        };
      }
      return {
        ...prev,
        products: on
          ? [...prev.products, { id: row.id, title: row.name }]
          : prev.products.filter((p) => p.id !== row.id),
      };
    });

  const grid =
    'grid grid-cols-[1.25rem_minmax(0,1fr)_5rem] items-center gap-2 sm:grid-cols-[1.25rem_minmax(0,1fr)_5rem_10rem]';

  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent
        className="flex max-h-[calc(100dvh-2rem)] flex-col gap-4 sm:max-w-2xl"
        data-slot="suggestion-picks"
      >
        <DialogHeader>
          <DialogTitle>{single?.title ?? t('title')}</DialogTitle>
          <DialogDescription>
            {single?.description ??
              (tabs.includes('pages') && tabs.length === 1
                ? t('descriptionPages')
                : t('description'))}
          </DialogDescription>
        </DialogHeader>

        <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
          <TabsList variant="line" aria-label={t('title')}>
            {tabs.map((value) => (
              <TabsTrigger key={value} value={value}>
                {t(`tabs.${value}`, { count: picks[value].length })}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 start-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t(`search.${tab}`)}
            aria-label={t(`search.${tab}`)}
            className="ps-8"
          />
        </div>

        <div className="min-h-0 flex-1 overflow-auto" data-slot="suggestion-picks-list">
          <div
            className={cn(
              grid,
              'sticky top-0 z-10 border-b bg-popover px-2 pb-1.5 text-xs font-medium text-muted-foreground',
            )}
          >
            <span />
            <span>{t(`columns.${columns}.name`)}</span>
            <span className="text-end">{t(`columns.${columns}.detail`)}</span>
            <span className="hidden text-end sm:block">{t(`columns.${columns}.extra`)}</span>
          </div>
          <div className="space-y-0.5 pt-1.5">
            {page === null && !failed ? (
              <div className="flex justify-center py-6">
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              </div>
            ) : failed ? (
              <p className="py-6 text-center text-sm text-muted-foreground">{t('loadFailed')}</p>
            ) : page!.rows.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                {t(tab === 'pages' && !query.trim() ? 'noPages' : 'empty')}
              </p>
            ) : (
              page!.rows.map((row) => {
                const checked = pickedIds.has(row.id);
                return (
                  <label
                    key={row.id}
                    data-pick={row.id}
                    className={cn(
                      grid,
                      'cursor-pointer rounded-md px-2 py-1.5 text-sm hover:bg-muted/50',
                      checked && 'bg-muted',
                      !checked && full && 'cursor-not-allowed opacity-60',
                    )}
                  >
                    <Checkbox
                      checked={checked}
                      disabled={!checked && full}
                      onCheckedChange={(on) => toggle(row, on === true)}
                      aria-label={row.name}
                    />
                    <span className="block min-w-0 truncate font-medium" title={row.name}>
                      {row.name}
                    </span>
                    <span className="text-end tabular-nums">{row.detail}</span>
                    <span
                      className="hidden truncate text-end text-muted-foreground sm:block"
                      title={row.extra}
                    >
                      {row.extra}
                    </span>
                  </label>
                );
              })
            )}
          </div>
          {page && page.rows.length > 0 && (
            <div className="flex items-center justify-between gap-2 border-t px-2 pt-2 text-xs text-muted-foreground">
              <span>{t('shown', { shown: page.rows.length, total: page.total })}</span>
              {page.rows.length < page.total && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={loadingMore}
                  onClick={() => void more()}
                >
                  {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {t('more')}
                </Button>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="items-center gap-2 sm:justify-between">
          <span className="text-xs text-muted-foreground" data-slot="suggestion-picks-count">
            {full
              ? t('full', { max: MAX_PICKED })
              : t('count', { count, max: single ? 1 : MAX_PICKED })}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onCancel}>
              {t('cancel')}
            </Button>
            <Button disabled={count === 0} onClick={() => onFind(picks)}>
              {single?.action ?? t('find')}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
