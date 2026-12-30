import { listCatalogSources } from '@/lib/actions/catalog';
import { getMerchantCenterOffered } from '@/lib/actions/integrations';
import { timed } from '@/lib/perf/read-timing';
import {
  getResellerPriceAlerts,
  getShoppingMerchantSplit,
  getShoppingPriceDifferences,
  getShoppingSoldOutProducts,
  type ShoppingFilters,
} from '@/lib/actions/shopping';
import { getTrafficSources, type TrafficSources } from '@/lib/actions/traffic';
import type { CatalogSource } from '@/lib/catalog';
import type { ShoppingMerchantSplit } from '@/lib/shopping-merchant-split';
import type { PriceDifferences } from '@/lib/shopping/price-differences';
import type { SoldOutProducts } from '@/lib/shopping/sold-out';
import type { ResellerPriceAlert } from '@/lib/shopping-reseller-price-alert';

/**
 * Product Visibility's reads that its page always makes together, as one
 * read each (/api/visibility/read): one request instead of three or two,
 * their parts still read side by side on the server. Each part fails on its
 * own, as it did on the page: a part that can't be read comes back empty.
 */

/** What feeds Product Visibility: the brand's catalog sources, Google's, and whether Merchant Center connects here. */
export interface ProductSourcesRead {
  /** Null when it couldn't be read. */
  catalog: CatalogSource[] | null;
  google: TrafficSources | null;
  merchantCenterOffered: boolean;
}

export async function getProductSources(brandId: string): Promise<ProductSourcesRead> {
  const [catalog, google, merchantCenterOffered] = await Promise.all([
    listCatalogSources(brandId).catch(() => null),
    getTrafficSources(brandId).catch(() => null),
    getMerchantCenterOffered(),
  ]);
  return { catalog, google, merchantCenterOffered };
}

/**
 * Where AI sends shoppers, the resellers cheaper than the brand's store
 * (#1277), the prices in answers that differ from its catalog's (#4232),
 * and the sold-out products AI recommends (#4233).
 */
export interface ShoppingDestinationsRead {
  split: ShoppingMerchantSplit | null;
  priceAlerts: ResellerPriceAlert[];
  /** Null when they couldn't be read. */
  priceDifferences: PriceDifferences | null;
  soldOut: SoldOutProducts | null;
}

export async function getShoppingDestinations(
  brandId: string,
  filters: ShoppingFilters,
): Promise<ShoppingDestinationsRead> {
  const [split, priceAlerts, priceDifferences, soldOut] = await Promise.all([
    timed('merchantSplit', () => getShoppingMerchantSplit(brandId, filters)).catch(() => null),
    timed('priceAlerts', () => getResellerPriceAlerts(brandId, filters)).catch(
      () => [] as ResellerPriceAlert[],
    ),
    timed('priceDifferences', () => getShoppingPriceDifferences(brandId, filters)).catch(
      () => null,
    ),
    timed('soldOut', () => getShoppingSoldOutProducts(brandId, filters)).catch(() => null),
  ]);
  return { split, priceAlerts, priceDifferences, soldOut };
}
