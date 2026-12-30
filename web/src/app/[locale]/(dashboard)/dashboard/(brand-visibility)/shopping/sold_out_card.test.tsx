import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import type { SoldOutProducts } from '@/lib/shopping/sold-out';
import messages from '../../../../../../../messages/en.json';
import { SoldOutCard } from './sold_out_card';

const row = {
  productId: 'p1',
  title: 'Down Coat',
  url: 'https://shop.example/coat',
  answers: 9,
  platforms: ['chatgpt-shopping', 'google-ai-mode'],
  prompts: ['best down coat', 'warm coat'],
  promptCount: 5,
  alternatives: [{ title: 'Parka', url: 'https://shop.example/parka' }],
  stockAsOf: new Date().toISOString(),
};

const html = (soldOut: SoldOutProducts | null) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      <SoldOutCard soldOut={soldOut} loading={false} />
    </NextIntlClientProvider>,
  );

describe('SoldOutCard', () => {
  it('shows the answers, the questions and what is in stock instead', () => {
    const out = html({ shown: 5, total: 2, products: [row] });
    expect(out).toContain('9 answers');
    expect(out).toContain('“best down coat” · “warm coat”');
    expect(out).toContain('3 more questions');
    expect(out).toContain('https://shop.example/parka');
    expect(out).toContain('1 more product is sold out.');
    expect(out).not.toContain('Stock as of');
  });

  it('dates old stock, and says when nothing similar is in stock', () => {
    const old = { ...row, stockAsOf: '2026-01-12T03:00:00Z', alternatives: [] };
    const out = html({ shown: 5, total: 1, products: [old] });
    expect(out).toContain('Stock as of January 12');
    expect(out).toContain('No other product of its category is in stock.');
  });

  it('says all are in stock only when some were shown', () => {
    expect(html({ shown: 5, total: 0, products: [] })).toContain(
      'No AI answer showed a product after it sold out.',
    );
    expect(html({ shown: 0, total: 0, products: [] })).toContain('No AI answer showed a product');
    expect(html(null)).toContain('read the stock right now');
  });
});
