'use client';

import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { ExternalLink, Tag } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { AIProviderAvatar, resolveAIProvider } from '@/components/ai-provider-avatar';
import { CardImage } from '@/components/card-image';
import { InfoTip } from '@/components/settings/info-tip';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { PLATFORM_LABELS } from '@/config/platform-labels';
import { numberFormat } from '@/lib/number-format';
import {
  PRICE_DIFFERENCE_DAYS,
  differenceShare,
  type PriceDifference,
  type PriceDifferences,
} from '@/lib/shopping/price-differences';
import { formatPrice } from './reseller_price_alerts';

const LABEL = 'block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground';
const PRICE = 'block tabular-nums text-foreground';
const LINK =
  'inline-flex max-w-full items-center gap-0.5 text-xs text-muted-foreground transition-colors hover:text-primary';

function DifferenceRow({ row }: { row: PriceDifference }) {
  const t = useTranslations('shopping.priceDifferences');
  const locale = useLocale();
  const format = useFormatter();
  const f = numberFormat(locale);
  const seen = new Date(row.seenAt);
  return (
    <li className="space-y-2 p-3">
      <div className="flex items-start justify-between gap-3">
        <span className="line-clamp-2 text-sm font-medium text-foreground" title={row.title}>
          {row.title}
        </span>
        <span className="shrink-0 rounded-md bg-amber-50 px-1.5 py-0.5 text-xs font-medium tabular-nums text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          {t(row.answerPrice > row.catalogPrice ? 'higher' : 'lower', {
            amount: formatPrice(locale, Math.abs(row.answerPrice - row.catalogPrice), row.currency),
            percent: f.percent(differenceShare(row) * 100, 0),
          })}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="min-w-0">
          <span className={LABEL}>{t('inAnswer')}</span>
          <span className={`${PRICE} font-semibold`}>
            {formatPrice(locale, row.answerPrice, row.currency)}
          </span>
          <Link
            href={`/dashboard/insights/${row.resultId}`}
            aria-label={t('openAnswerLabel', { product: row.title })}
            className={LINK}
          >
            {t('openAnswer')}
          </Link>
        </div>
        <div className="min-w-0">
          <span className={LABEL}>{t('inCatalog')}</span>
          <span className={`${PRICE} font-medium`}>
            {formatPrice(locale, row.catalogPrice, row.currency)}{' '}
            {row.onSale && (
              <span className="ms-0.5 text-xs font-normal text-muted-foreground">{t('sale')}</span>
            )}
          </span>
          {row.url && (
            <a
              href={row.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t('openPageLabel', { product: row.title })}
              className={LINK}
            >
              <span className="truncate">{t('openPage')}</span>
              <ExternalLink className="h-3 w-3 shrink-0" aria-hidden />
            </a>
          )}
        </div>
      </div>
      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1 whitespace-nowrap">
          <AIProviderAvatar
            provider={resolveAIProvider(row.platform, row.platform)}
            className="h-3.5 w-3.5"
            plain
          />
          {PLATFORM_LABELS[row.platform] ?? row.platform}
        </span>
        <span aria-hidden>·</span>
        {!Number.isNaN(seen.getTime()) && (
          <>
            <time dateTime={row.seenAt}>
              {format.dateTime(seen, { day: 'numeric', month: 'short' })}
            </time>
            <span aria-hidden>·</span>
          </>
        )}
        <span>{t('days', { count: row.days, days: PRICE_DIFFERENCE_DAYS })}</span>
      </p>
    </li>
  );
}

/**
 * "Prices that differ from your catalog" (#4232): the products whose latest
 * price in AI answers isn't the brand's own. Drawn only for a brand with a
 * catalog (the page decides).
 */
export function PriceDifferencesCard({
  differences,
  loading,
}: {
  /** Null when they couldn't be read. */
  differences: PriceDifferences | null;
  loading: boolean;
}) {
  const t = useTranslations('shopping.priceDifferences');
  const rows = differences?.products ?? [];
  const more = (differences?.total ?? 0) - rows.length;
  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
            <Tag className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0">{t('title')}</span>
            <InfoTip label={t('infoLabel')} text={t('info')} />
          </CardTitle>
          {!loading && rows.length > 0 && <CardImage card="price-differences" range="" />}
        </div>
        <p className="text-xs text-muted-foreground">
          {t('description', { days: PRICE_DIFFERENCE_DAYS })}
        </p>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="space-y-2" aria-busy="true">
            {Array.from({ length: 2 }).map((_, i) => (
              <Skeleton key={i} className="h-24 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {t(!differences ? 'failed' : differences.compared > 0 ? 'empty' : 'nothingCompared', {
              days: PRICE_DIFFERENCE_DAYS,
            })}
          </p>
        ) : (
          <>
            <ul className="max-h-[360px] divide-y overflow-y-auto rounded-md border">
              {rows.map((row) => (
                <DifferenceRow key={row.productId} row={row} />
              ))}
            </ul>
            {more > 0 && (
              <p className="pt-2 text-xs text-muted-foreground">{t('more', { count: more })}</p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
