'use client';

import { useLocale, useTranslations } from 'next-intl';
import { intlLocaleOf } from '@/lib/format';
import { numberFormat } from '@/lib/number-format';
import type { OrderNote } from '@/lib/one-order';
import { formatGoogleDays } from '@/lib/traffic-kpis';
import { useGaAmount } from '@/lib/use-ga-amount';

/** The sentence's key and figures, under traffic.ledger.summary. */
export function oneOrderFact(
  order: OrderNote,
  locale: string,
  amount: (value: number) => string,
): { key: 'oneOrder' | 'oneOrderBefore'; values: Record<string, string> } {
  return {
    key: order.period === 'current' ? 'oneOrder' : 'oneOrderBefore',
    values: {
      amount: amount(order.amount),
      day: formatGoogleDays(order.day, order.day, intlLocaleOf(locale)),
      share: numberFormat(locale).percent(order.share * 100, 0),
    },
  };
}

/** "One order of $900 on Dec 3 is 45% of the revenue": plain text for a card, null without one. */
export function useOneOrderLine() {
  const t = useTranslations('traffic.ledger.summary');
  const locale = useLocale();
  const gaAmount = useGaAmount();
  return (order: OrderNote | null | undefined, currency: string | null): string | null => {
    if (!order) return null;
    const fact = oneOrderFact(order, locale, (value) => gaAmount(value, currency));
    const text = t.markup(fact.key, { ...fact.values, b: (chunks) => chunks });
    // A line of its own on a card; after a dot in the ledger's sentence.
    return text.charAt(0).toLocaleUpperCase(intlLocaleOf(locale)) + text.slice(1);
  };
}
