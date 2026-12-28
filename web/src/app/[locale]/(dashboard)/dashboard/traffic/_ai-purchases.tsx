'use client';

import { useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { TrafficDateWindow } from '@/lib/actions/traffic';
import type { AiLedger } from '@/lib/ai-ledger';
import { formatNumber } from '@/lib/format';
import { formatMoneyIn } from '@/lib/traffic-ai-value';
import { purchaseList } from '@/lib/traffic-purchases';
import { getPlatformName } from '@/lib/traffic-platforms';
import { fromKeptRead } from '@/lib/traffic-read-cache';
import { getTrafficLedger } from '@/lib/traffic-reads';

/** The rows shown before Show all. */
export const PURCHASES_SHOWN = 5;

/**
 * "Sales from AI" › Purchases: the purchases behind the total, newest first,
 * each with its assistant, the page the visit started on and its amount. The
 * Revenue ledger's own records (ai_revenue_ledger), so the two always agree;
 * the ledger adds the last change on each page.
 */
export function AiPurchases({
  brandId,
  dateWindow,
  fromAnalytics,
}: {
  brandId: string;
  dateWindow: TrafficDateWindow;
  /** The section's total is Google Analytics': said when the list isn't. */
  fromAnalytics: boolean;
}) {
  const t = useTranslations('traffic.aiValue.section');
  const format = useFormatter();
  const key = `${brandId}|${dateWindow.dateFrom ?? ''}|${dateWindow.dateTo ?? ''}`;
  const [loaded, setLoaded] = useState<{ key: string; ledger: AiLedger | null } | null>(() =>
    fromKeptRead('ledger', [brandId, dateWindow], (ledger: AiLedger | null) => ({ key, ledger })),
  );
  const [all, setAll] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getTrafficLedger(brandId, dateWindow)
      .then((ledger) => {
        if (!cancelled) setLoaded({ key, ledger });
      })
      .catch((err) => {
        // Best effort: the other tabs and the page don't depend on it.
        console.error('Failed to load the purchases from AI:', err);
        if (!cancelled) setLoaded({ key, ledger: null });
      });
    return () => {
      cancelled = true;
    };
  }, [brandId, dateWindow, key]);

  if (loaded?.key !== key) return <Skeleton className="h-40 w-full" />;
  if (!loaded.ledger) {
    return <p className="text-sm text-muted-foreground">{t('purchasesFailed')}</p>;
  }
  const { rows, purchases, listed, source } = purchaseList(loaded.ledger);
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('purchasesNone')}</p>;
  }
  const thisYear = new Date().getUTCFullYear();
  const shown = all ? rows : rows.slice(0, PURCHASES_SHOWN);

  return (
    <div data-slot="ai-purchases">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('columns.day')}</TableHead>
            <TableHead>{t('columns.assistant')}</TableHead>
            <TableHead>{t('columns.page')}</TableHead>
            <TableHead className="text-end">{t('columns.purchases')}</TableHead>
            <TableHead className="text-end">{t('columns.amount')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map((r) => (
            <TableRow key={r.id}>
              <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">
                {format.dateTime(new Date(r.at), {
                  month: 'short',
                  day: 'numeric',
                  // As the ledger: the year only when it isn't this one.
                  ...(new Date(r.at).getUTCFullYear() === thisYear ? {} : { year: 'numeric' }),
                  // Analytics' days are dates; an order has its own time.
                  ...(source === 'ga' ? { timeZone: 'UTC' } : {}),
                })}
              </TableCell>
              <TableCell className="whitespace-nowrap">
                {r.aiSource ? getPlatformName(r.aiSource) : '—'}
              </TableCell>
              <TableCell className="max-w-[20rem]">
                {r.landing ? (
                  <span className="line-clamp-1 font-mono text-xs" title={r.landing}>
                    {r.landing}
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">{t('pageNotNamed')}</span>
                )}
              </TableCell>
              <TableCell className="text-end tabular-nums">{formatNumber(r.purchases)}</TableCell>
              <TableCell className="text-end whitespace-nowrap tabular-nums">
                {r.value === null ? '—' : formatMoneyIn(r.value, r.currency)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {rows.length > PURCHASES_SHOWN && (
        <Button
          variant="ghost"
          size="sm"
          className="mt-2 h-7 text-xs"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all ? t('showFewer') : t('showAll')}
        </Button>
      )}
      {listed < purchases && (
        <p className="mt-2 text-xs text-muted-foreground">
          {t('purchasesCapped', { shown: listed, total: purchases })}
        </p>
      )}
      {fromAnalytics && source === 'orders' && (
        <p className="mt-2 text-xs text-muted-foreground">
          {t('purchasesFromOrders', { count: purchases })}
        </p>
      )}
    </div>
  );
}
