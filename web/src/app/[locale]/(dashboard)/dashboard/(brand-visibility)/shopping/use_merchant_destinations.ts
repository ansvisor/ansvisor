'use client';

import type { ShoppingFilters } from '@/lib/actions/shopping';
import type { ShoppingMerchantSplit } from '@/lib/shopping-merchant-split';
import type { PriceDifferences } from '@/lib/shopping/price-differences';
import type { ResellerPriceAlert } from '@/lib/shopping-reseller-price-alert';
import type { SoldOutProducts } from '@/lib/shopping/sold-out';
import { getShoppingDestinations } from '@/lib/visibility-reads';
import { useKeyedRead } from './use_keyed_read';

/**
 * The Shelf's destination reads (#1277): where AI sends shoppers, the
 * resellers cheaper than the brand's store, the prices that differ from
 * its catalog's (#4232) and the sold-out products AI recommends (#4233),
 * for the KPIs' filters, in one read (its parts read
 * side by side on the server).
 * Read in the page, rather than in the cards, so switching views doesn't
 * read them again. All are supplemental: a part that can't be read leaves
 * its card empty instead of breaking Product Visibility.
 */
export function useMerchantDestinations(
  brandId: string | null,
  filters: ShoppingFilters,
  enabled: boolean,
): {
  split: ShoppingMerchantSplit | null;
  priceAlerts: ResellerPriceAlert[];
  priceDifferences: PriceDifferences | null;
  soldOut: SoldOutProducts | null;
  loading: boolean;
} {
  const wanted = enabled && !!brandId;
  const read = useKeyedRead(
    wanted,
    'destinations',
    `${brandId}|${JSON.stringify(filters)}`,
    () => getShoppingDestinations(brandId!, filters),
    'where AI sends shoppers',
  );
  const current = read && read !== 'failed' ? read : null;
  return {
    split: current?.split ?? null,
    priceAlerts: current?.priceAlerts ?? [],
    priceDifferences: current?.priceDifferences ?? null,
    soldOut: current?.soldOut ?? null,
    loading: wanted && read === undefined,
  };
}
