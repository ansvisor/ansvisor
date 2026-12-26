'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { CardImage } from '@/components/card-image';
import { Card, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { getFaviconUrl } from '@/lib/favicon';
import { formatNumber } from '@/lib/format';
import { priceText } from '@/lib/shopping/price';
import { cn } from '@/lib/utils';
import { categoryPlan } from '@/lib/shopping/action-plan';
import type { CategoryRow } from '@/lib/shopping/categories';
import { resultKey, type ActionResult } from '@/lib/shopping/recheck';
import { ActionPlan } from './_action-plan';
import { ActionResultLine } from './_action-result';

/**
 * The Categories table (ECOM-008): one row per catalog category, with its
 * shopping questions, the brand's share of their shelves, its products on
 * them, the rival with the most slots there and its products' AI revenue.
 * A category the brand barely shows in is marked "needs attention". Its
 * Plan actions sends the category's work to the Action Center (ECOM-013);
 * its last done one shows under its name, 7 days on (ECOM-018).
 */
export function CategoriesTable({
  categories,
  loading,
  failed,
  brandId,
  results = {},
}: {
  /** Null for a catalog without categories. */
  categories: CategoryRow[] | null;
  loading: boolean;
  failed: boolean;
  /** The brand, to send a category's actions with; none, no Plan actions. */
  brandId?: string;
  /** Each category's last done action, 7 days on, by "category:<id>". */
  results?: Record<string, ActionResult>;
}) {
  const t = useTranslations('shopping.categories');
  const tShopping = useTranslations('shopping');
  const [planning, setPlanning] = useState<CategoryRow | null>(null);
  if (loading) return <Skeleton className="h-[240px] w-full" />;
  if (failed || !categories?.length) {
    return (
      <p className="rounded-lg border border-dashed px-4 py-10 text-center text-sm text-muted-foreground">
        {failed ? t('failed') : t('empty')}
      </p>
    );
  }
  return (
    <Card className="gap-0 py-0">
      <div className="flex items-center justify-between gap-2 border-b px-4 py-2">
        <CardTitle className="text-sm">{tShopping('tabCategories')}</CardTitle>
        <CardImage card="shopping-categories" />
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="ps-4">{t('columns.category')}</TableHead>
            <TableHead className="text-end">{t('columns.share')}</TableHead>
            <TableHead className="text-end">{t('columns.onShelf')}</TableHead>
            <TableHead>{t('columns.rival')}</TableHead>
            <TableHead className={cn('text-end', !brandId && 'pe-4')}>
              {t('columns.revenue')}
            </TableHead>
            {brandId && (
              <TableHead className="w-0 pe-4">
                <span className="sr-only">{t('columns.plan')}</span>
              </TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {categories.map((row) => (
            <TableRow
              key={row.id}
              className={cn(row.needsAttention && 'bg-amber-500/5 hover:bg-amber-500/10')}
            >
              <TableCell className="max-w-[260px] ps-4">
                <p className="truncate text-sm font-medium" title={row.name}>
                  {row.leaf}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t('prompts', { count: row.prompts })}
                  {row.needsAttention && (
                    <span className="font-medium text-amber-700 dark:text-amber-400">
                      {' · '}
                      {t('attention')}
                    </span>
                  )}
                </p>
                <ActionResultLine result={results[resultKey({ type: 'category', id: row.id })]} />
              </TableCell>
              <TableCell className="text-end">
                {row.shelfShare === null ? (
                  <span className="text-muted-foreground">—</span>
                ) : (
                  <span className="inline-flex items-center justify-end gap-2">
                    <span
                      aria-hidden
                      className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-muted sm:inline-block"
                    >
                      <span
                        className={cn(
                          'block h-full rounded-full',
                          row.needsAttention ? 'bg-amber-500' : 'bg-primary',
                        )}
                        style={{ width: `${Math.round(row.shelfShare * 100)}%` }}
                      />
                    </span>
                    <span className="tabular-nums">{Math.round(row.shelfShare * 100)}%</span>
                  </span>
                )}
              </TableCell>
              <TableCell className="text-end tabular-nums">
                {formatNumber(row.productsOnShelf)} / {formatNumber(row.products)}
              </TableCell>
              <TableCell className="max-w-[180px]">
                {row.topRival ? (
                  <span className="flex min-w-0 items-center gap-1.5">
                    {row.topRival.domain && (
                      // eslint-disable-next-line @next/next/no-img-element -- a rival's favicon
                      <img
                        src={getFaviconUrl(row.topRival.domain, 32)}
                        alt=""
                        className="h-3.5 w-3.5 shrink-0 rounded-sm"
                        loading="lazy"
                      />
                    )}
                    <span className="truncate text-sm">{row.topRival.name}</span>
                  </span>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </TableCell>
              <TableCell className={cn('text-end tabular-nums', !brandId && 'pe-4')}>
                {row.revenue ? priceText(Math.round(row.revenue.value), row.revenue.currency) : '—'}
              </TableCell>
              {brandId && (
                <TableCell className="pe-4 text-end">
                  <Button
                    variant={row.needsAttention ? 'default' : 'outline'}
                    size="sm"
                    className="h-7 text-xs"
                    aria-label={t('planFor', { category: row.leaf })}
                    onClick={() => setPlanning(row)}
                  >
                    {t('plan')}
                  </Button>
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {brandId && (
        <Dialog open={!!planning} onOpenChange={(open) => !open && setPlanning(null)}>
          <DialogContent className="sm:max-w-2xl">
            {planning && (
              <>
                <DialogHeader>
                  <DialogTitle>{t('planTitle', { category: planning.leaf })}</DialogTitle>
                  <DialogDescription>
                    {t('planLead', {
                      share: Math.round((planning.shelfShare ?? 0) * 100),
                      onShelf: planning.productsOnShelf,
                      products: planning.products,
                      prompts: planning.prompts,
                    })}
                  </DialogDescription>
                </DialogHeader>
                <ActionPlan
                  key={planning.id}
                  brandId={brandId}
                  target={{ type: 'category', id: planning.id }}
                  plan={categoryPlan(planning)}
                  promptIds={planning.promptIds}
                  onSent={() => setPlanning(null)}
                />
              </>
            )}
          </DialogContent>
        </Dialog>
      )}
    </Card>
  );
}
