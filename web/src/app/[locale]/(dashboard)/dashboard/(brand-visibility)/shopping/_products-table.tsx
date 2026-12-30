'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { CardImage } from '@/components/card-image';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { ShoppingProducts } from '@/lib/actions/shopping';
import {
  PRODUCT_VIEWS,
  readinessPoints,
  viewCounts,
  viewRows,
  type ProductRow,
  type ProductView,
} from '@/lib/shopping/products';
import { BEST_SELLER_DAYS } from '@/lib/shopping/best-sellers';
import { priceText } from '@/lib/shopping/price';
import { viewRows as chatViewRows, type ChatPageView } from '@/lib/chat/page-view';
import { BestSellersPanel, type BestSellersView } from './_best-sellers';
import { ProductImage } from './_product-image';

/** The best sellers' view beside the catalog's (#4262): its own read, over its own period. */
type TableView = ProductView | 'bestSellers';
const TABLE_VIEWS: TableView[] = PRODUCT_VIEWS.flatMap((id) =>
  id === 'never' ? [id, 'bestSellers' as const] : [id],
);

/** Rows shown before "Show more". */
const ROWS_SHOWN = 50;

function readinessTone(score: number): string {
  if (score >= 80)
    return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400';
  if (score >= 50) return 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400';
  return 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-400';
}

function Readiness({ row }: { row: ProductRow }) {
  const t = useTranslations('shopping.products.readiness');
  return (
    <Tooltip>
      <TooltipTrigger
        delay={200}
        closeDelay={0}
        render={
          <button
            type="button"
            className={cn(
              'inline-flex h-6 min-w-9 items-center justify-center rounded-md border px-1.5 text-xs font-semibold tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
              readinessTone(row.readiness),
            )}
            aria-label={t('label', { score: row.readiness })}
          />
        }
      >
        {row.readiness}
      </TooltipTrigger>
      <TooltipContent className="max-w-72 space-y-1">
        <p className="font-medium">{t('label', { score: row.readiness })}</p>
        {row.missing.length ? (
          row.missing.map((check) => (
            <p key={check} className="opacity-90">
              {t('missing', {
                check: t(`checks.${check}`),
                points: readinessPoints(check, row.unknown),
              })}
            </p>
          ))
        ) : (
          <p className="opacity-90">{t('complete')}</p>
        )}
        {row.unknown?.map((check) => (
          <p key={check} className="opacity-90">
            {t('unknown', { check: t(`checks.${check}`) })}
          </p>
        ))}
      </TooltipContent>
    </Tooltip>
  );
}

function ProductCell({ row }: { row: ProductRow }) {
  const { product } = row;
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <ProductImage
        src={product.image}
        title={product.title}
        className="h-10 w-10 rounded-md border"
        imgClassName="p-0.5"
      />
      <div className="min-w-0">
        <Link
          href={`/dashboard/shopping/products/${product.id}`}
          className="block truncate text-sm font-medium hover:underline"
          title={product.title}
        >
          {product.title}
        </Link>
        <p className="truncate text-xs text-muted-foreground">
          {[
            product.category?.split('>').at(-1)?.trim(),
            product.price !== null ? priceText(product.price, product.currency) : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
    </div>
  );
}

/**
 * The Products table (ECOM-007): the brand's catalog, each product with the
 * shelves it was on, its win rate (#1 or #2) and average place, the AI
 * visits its page got, the orders they led to and their revenue, and its
 * readiness. Views: never shown, shown but not clicked, clicked but not
 * bought, and the top sellers from AI. Beside them, the store's best sellers
 * AI never shows (_best-sellers.tsx).
 */
export function ProductsTable({
  products,
  loading,
  bestSellers,
  onChatView,
}: {
  products: ShoppingProducts | null;
  loading: boolean;
  /** The store's best sellers AI never shows; without it, the table has no such view. */
  bestSellers?: BestSellersView;
  /**
   * What Chat's side panel sees of the table (the owner's plan of 2026-11-16, step 9): once
   * read, the products on screen by their catalog id, with how many the view has.
   */
  onChatView?: (view: ChatPageView | null) => void;
}) {
  const t = useTranslations('shopping.products');
  const [view, setView] = useState<TableView>('all');
  const [shown, setShown] = useState(ROWS_SHOWN);

  const sellers =
    bestSellers?.read && bestSellers.read !== 'failed' ? bestSellers.read.products : null;
  const chatPage = (): ChatPageView | null => {
    if (loading || !products) return null;
    if (view === 'bestSellers') {
      return (
        sellers && {
          rows: chatViewRows(sellers, (row) => ({ ref: row.productId, label: row.title })),
          total: sellers.length,
        }
      );
    }
    return {
      rows: chatViewRows(viewRows(products.rows, view).slice(0, shown), (row) => ({
        ref: row.product.id,
        label: row.product.title,
      })),
      total: viewCounts(products.rows, products.total)[view],
    };
  };
  const chatPageView = chatPage();
  const chatView = chatPageView && JSON.stringify(chatPageView);
  useEffect(() => {
    onChatView?.(chatView ? (JSON.parse(chatView) as ChatPageView) : null);
  }, [onChatView, chatView]);
  useEffect(() => () => onChatView?.(null), [onChatView]);

  if (loading || !products) {
    return <Skeleton className="h-[320px] w-full" />;
  }
  const onSellers = view === 'bestSellers';
  const rows = onSellers ? [] : viewRows(products.rows, view);
  const counts = viewCounts(products.rows, products.total);
  // The best sellers' own once read with sales; none is shown before, or without any.
  const sellersCount =
    bestSellers?.read && bestSellers.read !== 'failed' && bestSellers.read.best > 0
      ? bestSellers.read.products.length
      : null;

  return (
    <section data-card="box" className="space-y-3" aria-label={t('label')}>
      <div className="flex items-start justify-between gap-2">
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label={t('viewsLabel')}
        >
          {TABLE_VIEWS.filter((id) => id !== 'bestSellers' || bestSellers).map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={view === id}
              onClick={() => {
                setView(id);
                setShown(ROWS_SHOWN);
              }}
              className={cn(
                'inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                view === id
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {t(`views.${id}`)}
              {id !== 'bestSellers' ? (
                <span className="tabular-nums opacity-70">{formatNumber(counts[id])}</span>
              ) : sellersCount !== null ? (
                <span className="min-w-[2ch] tabular-nums opacity-70">
                  {formatNumber(sellersCount)}
                </span>
              ) : (
                // Its place is kept while it's read, so the views don't move.
                bestSellers?.read === undefined && <span className="min-w-[2ch]" aria-hidden />
              )}
            </button>
          ))}
        </div>
        {onSellers
          ? !!sellersCount && (
              <CardImage
                card="shopping-best-sellers"
                title={t('views.bestSellers')}
                range={t('bestSellers.period', { days: BEST_SELLER_DAYS })}
              />
            )
          : rows.length > 0 && <CardImage card="shopping-products" title={t('label')} />}
      </div>
      {!onSellers && products.total > products.rows.length && (
        <p data-card-image="skip" className="text-xs text-muted-foreground">
          {t('capped', {
            shown: formatNumber(products.rows.length),
            total: formatNumber(products.total),
          })}
        </p>
      )}
      {view === 'bestSellers' ? (
        bestSellers && <BestSellersPanel view={bestSellers} />
      ) : (
        <Card className="py-0">
          {rows.length === 0 ? (
            <p className="px-6 py-10 text-center text-sm text-muted-foreground">
              {t(`empty.${view}`)}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="ps-4">{t('columns.product')}</TableHead>
                  <TableHead className="text-end">{t('columns.shelves')}</TableHead>
                  <TableHead className="text-end">{t('columns.winRate')}</TableHead>
                  <TableHead className="text-end">{t('columns.avgRank')}</TableHead>
                  <TableHead className="text-end">{t('columns.aiVisits')}</TableHead>
                  <TableHead className="text-end">{t('columns.orders')}</TableHead>
                  <TableHead className="text-end">{t('columns.revenue')}</TableHead>
                  <TableHead className="pe-4 text-end">{t('columns.readiness')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.slice(0, shown).map((row) => (
                  <TableRow key={row.product.id}>
                    <TableCell className="max-w-[180px] ps-4 xl:max-w-[360px]">
                      <ProductCell row={row} />
                    </TableCell>
                    <TableCell className="text-end tabular-nums">
                      {formatNumber(row.shelves)}
                    </TableCell>
                    <TableCell className="text-end tabular-nums">
                      {row.winRate === null ? '—' : `${Math.round(row.winRate * 100)}%`}
                    </TableCell>
                    <TableCell className="text-end tabular-nums">
                      {row.avgRank === null ? '—' : row.avgRank.toFixed(1)}
                    </TableCell>
                    <TableCell className="text-end tabular-nums">
                      {formatNumber(row.aiVisits)}
                    </TableCell>
                    <TableCell className="text-end tabular-nums">
                      {formatNumber(row.orders)}
                    </TableCell>
                    <TableCell className="text-end tabular-nums">
                      {row.orders && row.revenue !== null
                        ? priceText(Math.round(row.revenue), row.currency)
                        : '—'}
                    </TableCell>
                    <TableCell className="pe-4 text-end">
                      <Readiness row={row} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>
      )}
      {rows.length > shown && (
        <div
          data-slot="table-count"
          data-total={view === 'bestSellers' ? undefined : counts[view]}
          className="flex justify-center text-xs text-muted-foreground"
        >
          <Button variant="outline" size="sm" onClick={() => setShown((n) => n + ROWS_SHOWN)}>
            {t('more', { count: rows.length - shown })}
          </Button>
        </div>
      )}
    </section>
  );
}
