import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import type { PriceDifferences } from '@/lib/shopping/price-differences';
import messages from '../../../../../../../messages/en.json';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

import { PriceDifferencesCard } from './price_differences_card';

const row = {
  productId: 'p1',
  title: 'Acme Runner',
  url: 'https://shop.example/runner',
  answerPrice: 1299,
  catalogPrice: 1099,
  onSale: true,
  currency: 'USD',
  platform: 'chatgpt-shopping',
  resultId: 'r1',
  seenAt: '2026-12-29T10:00:00Z',
  days: 4,
};

const html = (differences: PriceDifferences | null) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      <PriceDifferencesCard differences={differences} loading={false} />
    </NextIntlClientProvider>,
  );

describe('PriceDifferencesCard', () => {
  it('shows both prices, how far apart, the answer and the page', () => {
    const out = html({ compared: 5, total: 3, products: [row] });
    expect(out).toContain('$1,299.00');
    expect(out).toContain('$1,099.00');
    expect(out).toContain('$200.00 higher · 18%');
    expect(out).toContain('sale price');
    expect(out).toContain('on 4 days of the last 7');
    expect(out).toContain('/dashboard/insights/r1');
    expect(out).toContain('https://shop.example/runner');
    expect(out).toContain('2 more products differ.');
  });

  it('says they match only when some were compared', () => {
    expect(html({ compared: 5, total: 0, products: [] })).toContain('match your catalog');
    expect(html({ compared: 0, total: 0, products: [] })).toContain('No AI answer showed a price');
    expect(html(null)).toContain('read the prices right now');
  });
});
