'use client';

import { useTranslations } from 'next-intl';
import { formatMoney, formatNumber } from '@/lib/format';

/**
 * The staff Accounts page's usage figures (00623): counts as numbers, and a
 * cost in whole dollars, "<$1" for a few cents, so a small spend never reads
 * as nothing.
 */

export function useUsd() {
  const t = useTranslations('staffAccounts.usage');
  return (amount: number) =>
    amount > 0 && amount < 1 ? t('lessThanOneDollar') : formatMoney(amount, 'USD');
}

/** A count, aligned to the cell's end by the table. */
export function Count({ value }: { value: number }) {
  return <span className="tabular-nums">{formatNumber(value)}</span>;
}

/**
 * The estimate in dollars; without an answer rate on the server, a dash that
 * says why.
 */
export function EstCost({ value, strong = false }: { value: number | null; strong?: boolean }) {
  const t = useTranslations('staffAccounts.usage');
  const usd = useUsd();
  if (value === null) {
    return (
      <span className="text-muted-foreground" title={t('noRate')}>
        —
      </span>
    );
  }
  return (
    <span className={strong ? 'font-semibold tabular-nums' : 'tabular-nums'}>{usd(value)}</span>
  );
}
