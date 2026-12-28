'use client';

import { useTranslations } from 'next-intl';
import { formatAmount, formatMoneyIn } from '@/lib/traffic-ai-value';

/**
 * Writes a Google Analytics amount in its currency ("₺12,400"), or as
 * "12,400 (currency not known yet)" until the sync has read it (00755):
 * never a bare number that could be in any currency.
 */
export function useGaAmount() {
  const t = useTranslations('traffic.currency');
  return (amount: number, currency: string | null | undefined, decimals = 0): string =>
    currency
      ? formatMoneyIn(amount, currency, decimals)
      : t('amountUnknown', { amount: formatAmount(amount, decimals) });
}
