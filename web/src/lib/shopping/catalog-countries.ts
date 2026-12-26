import { catalogSourceKey, isStoreSource, type CatalogSource } from '@/lib/catalog';
import { feedCountries, type FeedCountries } from './feed-countries';
import type { CatalogProductRow } from './products';

/**
 * The feed's country rules (feed-countries.ts) over a brand's catalog. Only
 * a feed or an uploaded file says where a product is sold: a store's
 * products, and Google Merchant Center's (whose feed label is a label, not a
 * country), are counted as not checked, never as missing one.
 */
export function catalogCountries(
  products: readonly CatalogProductRow[],
  sources: readonly Pick<CatalogSource, 'id' | 'kind' | 'lastCounts'>[],
): FeedCountries {
  const bySource = new Map(sources.map((source) => [catalogSourceKey(source.id), source]));
  return feedCountries(
    products.map((product) => {
      const { id, title, offers = [] } = product;
      const source = bySource.get(product.source ?? '');
      if (source && isStoreSource(source.kind)) {
        return { id, title, offers: null, unchecked: 'source' as const };
      }
      // A feed read before countries were: its products say nothing about them yet.
      const read = source?.lastCounts?.countriesRead || offers.some((offer) => offer.countries);
      if (!read) return { id, title, offers: null, unchecked: 'unread' as const };
      return {
        id,
        title,
        offers: offers.map((offer) => ({ ...offer, countries: offer.countries ?? [] })),
      };
    }),
  );
}
