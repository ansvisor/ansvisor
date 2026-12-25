import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import { feedCountries, type CountryProduct } from '@/lib/shopping/feed-countries';

/** Readiness's card on the countries a feed names (#3856). */

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const { FeedCountriesCard } = await import('./_feed-countries');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const product = (id: string, countries: string[], currency = 'USD'): CountryProduct => ({
  id,
  title: `Boot ${id}`,
  offers: [{ countries, currency, price: 79 }],
});

function show(products: CountryProduct[], capped?: number): string {
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <FeedCountriesCard read={feedCountries(products)} capped={capped} />
      </NextIntlClientProvider>,
    ),
  );
  return container.textContent ?? '';
}

describe('FeedCountriesCard', () => {
  it('says how many products of a feed with no country column miss one', () => {
    const text = show([product('a', []), product('b', []), product('c', []), product('d', [])]);
    expect(text).toContain('Your feed names no country on any of its 4 products.');
    expect(text).toContain('No country · 4 products');
    expect(text).toContain('target_countries');
    expect(text).toContain('and 1 more product');
  });

  it('shows UK and us with the right code beside them', () => {
    const text = show([product('a', ['UK']), product('b', ['us']), product('c', ['EU'])]);
    expect(text).toContain('UK → GB · 1 product');
    expect(text).toContain('us → US · 1 product');
    expect(text).toContain("EU isn't a country code · 1 product");
  });

  it('flags a product for Germany priced in USD as something to check, not an error', () => {
    const text = show([product('a', ['DE'])]);
    expect(text).toContain("Currency doesn't match the country · 1 product");
    expect(text).toContain('This may be fine, so check it');
    expect(text).toContain('Germany · 79.00 USD');
    expect(container.querySelector('.text-red-600')).toBeNull();
    expect(container.querySelector('.text-amber-600')).not.toBeNull();
  });

  it("says OpenAI's standard upload targets the US only, and what part of a big catalog it read", () => {
    const text = show([product('a', ['US'])], 2000);
    expect(text).toContain('targets only the US for now');
    expect(text).toContain('first 2,000 products');
    expect(text).not.toContain('Examples');
  });

  it('says a store’s products are not checked, with no word of a missing country', () => {
    const text = show([{ id: 'a', title: 'Boot', offers: null, unchecked: 'source' }]);
    expect(text).toContain('Not checked · 1 product');
    expect(text).not.toContain('No country');
    expect(text).not.toContain('targets only the US');
  });

  it('is not there for a brand with no catalog', () => {
    expect(show([])).toBe('');
  });
});
