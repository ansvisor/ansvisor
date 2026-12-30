'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { InfoTip } from '@/components/settings/info-tip';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Card } from '@/components/ui/card';
import { GOLD_BUTTON } from '@/components/ui/selected';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatNumber } from '@/lib/format';
import {
  BEST_SELLER_DAYS,
  BEST_SELLERS,
  onOwnSite,
  pathOnSite,
  type BestSeller,
  type BestSellers,
} from '@/lib/shopping/best-sellers';
import { formatMoneyIn } from '@/lib/traffic-ai-value';
import { INTEGRATIONS_SETTINGS_PATH } from '@/lib/traffic-sources';
import { cn } from '@/lib/utils';
import { ProductImage } from './_product-image';

/** What the Products table needs for its best sellers' view. */
export interface BestSellersView {
  /** Undefined while it's read. */
  read: BestSellers | 'failed' | undefined;
  /** Whether a source of sales is connected (salesSourceConnected). */
  connected: boolean;
  /** Whether the person connects sources and adds prompts. */
  canManage: boolean;
  /** The brand's sites, the primary one first. */
  domains: string[];
  /** Opens the product's page in the Content Editor's Start. */
  onImprove: (url: string) => void;
  /** Opens the prompts suggested for the product's page, by its path. */
  onAddPrompts: (path: string) => void;
}

const ACTION = 'h-7 text-xs';

function Message({
  title,
  text,
  children,
}: {
  title: string;
  text?: string;
  children?: React.ReactNode;
}) {
  return (
    <Card className="items-center gap-1.5 px-6 py-10 text-center">
      <p className="text-sm font-medium">{title}</p>
      {text && <p className="max-w-md text-sm text-muted-foreground">{text}</p>}
      {children}
    </Card>
  );
}

function Asked({ row }: { row: BestSeller }) {
  const t = useTranslations('shopping.products.bestSellers.asked');
  if (row.asked > 0) {
    return t.rich('never', {
      count: row.asked,
      b: (chunks) => <span className="font-medium">{chunks}</span>,
    });
  }
  return (
    <span className="text-muted-foreground">
      {row.waiting > 0 ? t('waiting', { count: row.waiting }) : t('none')}
    </span>
  );
}

/**
 * The row's one step: its page to improve when AI was asked, a prompt to add
 * when no prompt asks about it, and none while its prompts wait for their
 * first answers. A product whose page isn't on the brand's site (a
 * marketplace's listing, or none) can't be read for either: it opens its page
 * in Ansvisor, or Add prompt.
 */
function RowAction({ row, view }: { row: BestSeller; view: BestSellersView }) {
  const t = useTranslations('shopping.products.bestSellers');
  const tActions = useTranslations('readOnly.actions');
  const { guard } = useUpgradeGate();
  const { url } = row;
  const link = cn(buttonVariants({ variant: 'outline', size: 'sm' }), ACTION, GOLD_BUTTON);

  // Asked, with no answer yet: nothing to go by, so no step.
  if (row.asked === 0 && row.waiting > 0) return null;
  if (row.asked > 0) {
    return onOwnSite(url, view.domains) ? (
      <Button
        size="sm"
        variant="outline"
        className={cn(ACTION, GOLD_BUTTON)}
        aria-label={t('improveLabel', { product: row.title })}
        onClick={guard(() => view.onImprove(url), { action: tActions('optimizeContent') })}
      >
        {t('improve')}
      </Button>
    ) : (
      <Link
        href={`/dashboard/shopping/products/${row.productId}`}
        aria-label={t('improveLabel', { product: row.title })}
        className={link}
      >
        {t('improve')}
      </Link>
    );
  }
  if (!view.canManage) return null;
  const path = pathOnSite(url, view.domains[0]);
  return path ? (
    <Button
      size="sm"
      variant="outline"
      className={cn(ACTION, GOLD_BUTTON)}
      aria-label={t('addPromptLabel', { product: row.title })}
      onClick={guard(() => view.onAddPrompts(path), { action: tActions('addPrompts') })}
    >
      {t('addPrompt')}
    </Button>
  ) : (
    <Link
      href="/dashboard/prompts/tracked?add=bulk"
      aria-label={t('addPromptLabel', { product: row.title })}
      className={link}
    >
      {t('addPrompt')}
    </Link>
  );
}

function Rows({ products, view }: { products: BestSeller[]; view: BestSellersView }) {
  const t = useTranslations('shopping.products.bestSellers');
  const tProducts = useTranslations('shopping.products');
  // Where the page is narrow (Chat's panel open), Revenue and Stock give way.
  return (
    <Card className="@container py-0">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="ps-4">{tProducts('columns.product')}</TableHead>
            <TableHead className="text-end">
              {t('columns.units', { days: BEST_SELLER_DAYS })}
            </TableHead>
            <TableHead className="hidden text-end @2xl:table-cell">
              {t('columns.revenue')}
            </TableHead>
            <TableHead className="hidden @3xl:table-cell">{t('columns.stock')}</TableHead>
            <TableHead>{t('columns.asked')}</TableHead>
            <TableHead className="pe-4" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {products.map((row) => (
            <TableRow key={row.productId}>
              <TableCell className="max-w-[160px] ps-4 @2xl:max-w-[220px] @4xl:max-w-[340px]">
                <div className="flex min-w-0 items-center gap-2.5">
                  <ProductImage
                    src={row.image}
                    title={row.title}
                    className="h-10 w-10 shrink-0 rounded-md border"
                    imgClassName="p-0.5"
                  />
                  <Link
                    href={`/dashboard/shopping/products/${row.productId}`}
                    className="block min-w-0 truncate text-sm font-medium hover:underline"
                    title={row.title}
                  >
                    {row.title}
                  </Link>
                </div>
              </TableCell>
              <TableCell className="text-end tabular-nums">{formatNumber(row.units)}</TableCell>
              <TableCell className="hidden text-end tabular-nums @2xl:table-cell">
                {row.revenue === null ? '—' : formatMoneyIn(row.revenue, row.currency)}
              </TableCell>
              <TableCell className="hidden @3xl:table-cell">
                {row.stock === null ? (
                  '—'
                ) : (
                  <Badge
                    variant="outline"
                    className={
                      row.stock === 'low'
                        ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400'
                        : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                    }
                  >
                    {t(`stock.${row.stock}`)}
                  </Badge>
                )}
              </TableCell>
              <TableCell className="min-w-[150px] text-sm whitespace-normal">
                <Asked row={row} />
              </TableCell>
              <TableCell className="pe-4 text-end">
                <RowAction row={row} view={view} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}

/** The state the view is in, when it has no products to list. */
function Empty({ read, view }: { read: BestSellers; view: BestSellersView }) {
  const t = useTranslations('shopping.products.bestSellers');
  if (read.source === null) {
    return view.connected ? (
      <Message title={t('noSales.title', { days: BEST_SELLER_DAYS })} text={t('noSales.text')} />
    ) : (
      <Message title={t('connect.title')} text={t('connect.text')}>
        {view.canManage && (
          <Link
            href={INTEGRATIONS_SETTINGS_PATH}
            className={cn(buttonVariants({ size: 'sm' }), 'mt-2')}
          >
            {t('connect.button')}
          </Link>
        )}
      </Message>
    );
  }
  if (read.best === 0) {
    return (
      <Message
        title={t('noMatch.title')}
        text={t('noMatch.text', { count: read.unmatched, days: BEST_SELLER_DAYS })}
      />
    );
  }
  return (
    <Message
      title={t('allShown.title')}
      text={t(read.soldOut > 0 ? 'allShown.inStock' : 'allShown.text', {
        count: read.best,
        days: BEST_SELLER_DAYS,
      })}
    />
  );
}

/**
 * "Best sellers AI never shows" (#4262), under the Products table's views:
 * its period, which the page's filters don't change, the products, and what
 * was left out of them.
 */
export function BestSellersPanel({ view }: { view: BestSellersView }) {
  const t = useTranslations('shopping.products.bestSellers');
  const { read } = view;
  if (read === undefined) return <Skeleton className="h-[320px] w-full" />;
  if (read === 'failed') return <Message title={t('failed')} />;
  const { products, source } = read;
  return (
    <>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span>
          {t('period', { days: BEST_SELLER_DAYS })}
          {source && ` · ${t(`source.${source}`)}`}
        </span>
        <InfoTip label={t('aboutLabel')} text={[t('about', { count: BEST_SELLERS }), t('match')]} />
      </p>
      {products.length > 0 ? (
        <Rows products={products} view={view} />
      ) : (
        <Empty read={read} view={view} />
      )}
      {read.best > 0 && (products.length > 0 || read.unmatched > 0 || read.soldOut > 0) && (
        <p className="text-xs text-muted-foreground">
          {[
            products.length > 0 && t('foot.listed', { listed: products.length, count: read.best }),
            read.soldOut > 0 && t('foot.soldOut', { count: read.soldOut }),
            read.unmatched > 0 && t('foot.unmatched', { count: read.unmatched }),
          ]
            .filter(Boolean)
            .join(' ')}
        </p>
      )}
    </>
  );
}
