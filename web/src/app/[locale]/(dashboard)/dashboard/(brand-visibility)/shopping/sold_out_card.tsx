'use client';

import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { PackageX } from 'lucide-react';
import { AIProviderAvatar, resolveAIProvider } from '@/components/ai-provider-avatar';
import { CardImage } from '@/components/card-image';
import { InfoTip } from '@/components/settings/info-tip';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { PLATFORM_LABELS } from '@/config/platform-labels';
import {
  SOLD_OUT_DAYS,
  staleStockDate,
  type SoldOutProduct,
  type SoldOutProducts,
} from '@/lib/shopping/sold-out';

const LINK = 'text-foreground underline-offset-2 hover:text-primary hover:underline';

function SoldOutRow({ row, now }: { row: SoldOutProduct; now: number }) {
  const t = useTranslations('shopping.soldOut');
  const format = useFormatter();
  const stale = staleStockDate(row, now);
  const more = row.promptCount - row.prompts.length;
  return (
    <li className="space-y-2 p-3">
      <div className="flex items-start justify-between gap-3">
        {row.url ? (
          <a
            href={row.url}
            target="_blank"
            rel="noopener noreferrer"
            title={row.title}
            aria-label={t('openPageLabel', { product: row.title })}
            className={`line-clamp-2 text-sm font-medium ${LINK}`}
          >
            {row.title}
          </a>
        ) : (
          <span className="line-clamp-2 text-sm font-medium text-foreground" title={row.title}>
            {row.title}
          </span>
        )}
        <span className="shrink-0 rounded-md bg-amber-50 px-1.5 py-0.5 text-xs font-medium tabular-nums text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          {t('answers', { count: row.answers })}
        </span>
      </div>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {row.platforms.map((platform) => (
          <span key={platform} className="inline-flex items-center gap-1 whitespace-nowrap">
            <AIProviderAvatar
              provider={resolveAIProvider(platform, platform)}
              className="h-3.5 w-3.5"
              plain
            />
            {PLATFORM_LABELS[platform] ?? platform}
          </span>
        ))}
      </p>
      {row.prompts.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {row.prompts.map((prompt) => t('prompt', { prompt })).join(' · ')}
          {more > 0 && <> · {t('morePrompts', { count: more })}</>}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {row.alternatives.length === 0 ? (
          t('noAlternatives')
        ) : (
          <>
            {t('alternatives')}{' '}
            {row.alternatives.map((a, i) => (
              <span key={a.url}>
                {i > 0 && ' · '}
                <a href={a.url} target="_blank" rel="noopener noreferrer" className={LINK}>
                  {a.title}
                </a>
              </span>
            ))}
          </>
        )}
      </p>
      {stale && (
        <p className="text-xs text-amber-900 dark:text-amber-200">
          {t('stockAsOf', {
            date: format.dateTime(stale, { day: 'numeric', month: 'long' }),
          })}
        </p>
      )}
    </li>
  );
}

/**
 * "Sold-out products AI recommends" (#4233): the products answers showed in
 * the last days that the catalog has no variant of in stock, with what to
 * link to instead. Drawn only for a brand with a catalog (the page decides).
 */
export function SoldOutCard({
  soldOut,
  loading,
}: {
  /** Null when they couldn't be read. */
  soldOut: SoldOutProducts | null;
  loading: boolean;
}) {
  const t = useTranslations('shopping.soldOut');
  const [now] = useState(() => Date.now());
  const rows = soldOut?.products ?? [];
  const more = (soldOut?.total ?? 0) - rows.length;
  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
            <PackageX className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0">{t('title')}</span>
            <InfoTip label={t('infoLabel')} text={t('info')} />
          </CardTitle>
          {!loading && rows.length > 0 && <CardImage card="sold-out" range="" />}
        </div>
        <p className="text-xs text-muted-foreground">{t('description', { days: SOLD_OUT_DAYS })}</p>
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
            {t(!soldOut ? 'failed' : soldOut.shown > 0 ? 'empty' : 'nothingShown', {
              days: SOLD_OUT_DAYS,
            })}
          </p>
        ) : (
          <>
            <ul className="max-h-[360px] divide-y overflow-y-auto rounded-md border">
              {rows.map((row) => (
                <SoldOutRow key={row.productId} row={row} now={now} />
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
