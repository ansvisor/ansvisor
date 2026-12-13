import { describe, expect, it } from 'vitest';
import {
  cleanUrlContains,
  needsAmount,
  parseFixedValue,
  parseThankYouPages,
  thankYouPageKey,
  thankYouPageOf,
  urlContainsLabel,
} from './thank-you-pages';

describe('thankYouPageKey', () => {
  it('compares decoded and lowercased, without a fragment or the path’s trailing slash', () => {
    expect(thankYouPageKey(' /Thank-You/ ')).toBe('/thank-you');
    expect(thankYouPageKey('/te%C5%9Fekk%C3%BCrler#top')).toBe('/teşekkürler');
    expect(thankYouPageKey('/order/complete/?Status=Paid')).toBe('/order/complete?status=paid');
    // A malformed escape stays as typed, as url_decode_safe keeps it.
    expect(thankYouPageKey('/100%')).toBe('/100%');
  });
});

describe('cleanUrlContains', () => {
  it('keeps a whole address to its path and query string, never the host', () => {
    expect(cleanUrlContains('https://shop.example/thank-you?sent=1#top')).toEqual({
      value: '/thank-you?sent=1',
    });
    expect(cleanUrlContains('  /thank-you  ')).toEqual({ value: '/thank-you' });
  });

  it('refuses empty, too long and too broad parts', () => {
    expect(cleanUrlContains('   ')).toEqual({ error: 'empty' });
    expect(cleanUrlContains(`/${'a'.repeat(200)}`)).toEqual({ error: 'tooLong' });
    expect(cleanUrlContains('/')).toEqual({ error: 'tooBroad' });
    expect(cleanUrlContains('/?')).toEqual({ error: 'tooBroad' });
    expect(cleanUrlContains('https://shop.example/')).toEqual({ error: 'tooBroad' });
    expect(cleanUrlContains('a')).toEqual({ error: 'tooBroad' });
    expect(cleanUrlContains('ok')).toEqual({ value: 'ok' });
  });
});

describe('parseFixedValue', () => {
  it('reads empty as none and an amount with its currency', () => {
    expect(parseFixedValue('', 'EUR')).toEqual({ value: null, currency: null });
    expect(parseFixedValue(null, null)).toEqual({ value: null, currency: null });
    expect(parseFixedValue('49,90', 'eur')).toEqual({ value: 49.9, currency: 'EUR' });
    expect(parseFixedValue(120, 'USD')).toEqual({ value: 120, currency: 'USD' });
  });

  it('refuses an amount it can’t read, too big, or without a currency', () => {
    expect(parseFixedValue('-5', 'EUR')).toBeUndefined();
    expect(parseFixedValue('1.234', 'EUR')).toBeUndefined();
    expect(parseFixedValue('2000000000', 'EUR')).toBeUndefined();
    expect(parseFixedValue('50', '')).toBeUndefined();
    expect(parseFixedValue('50', 'EURO')).toBeUndefined();
  });
});

describe('the card’s pages', () => {
  const row = {
    id: 'p1',
    url_contains: '/te%C5%9Fekk%C3%BCrler',
    goal: 'order',
    value: null,
    currency: null,
  };

  it('reads rows with their counts, in their order, and leaves out what it can’t read', () => {
    const pages = parseThankYouPages(
      [
        row,
        { id: 'p2', url_contains: '/welcome', goal: 'signup', value: '25.50', currency: 'EUR' },
        { id: 'p3', url_contains: '/odd', goal: 'refund', value: null, currency: null },
      ],
      [{ rule_id: 'p2', conversions: '7' }],
    );
    expect(pages).toEqual([
      {
        id: 'p1',
        urlContains: '/te%C5%9Fekk%C3%BCrler',
        goal: 'order',
        value: null,
        currency: null,
        conversions: 0,
      },
      {
        id: 'p2',
        urlContains: '/welcome',
        goal: 'signup',
        value: 25.5,
        currency: 'EUR',
        conversions: 7,
      },
    ]);
    expect(urlContainsLabel(pages[0].urlContains)).toBe('/teşekkürler');
  });

  it('says an order page without a fixed value carries no amount', () => {
    expect(needsAmount(thankYouPageOf(row)!)).toBe(true);
    expect(needsAmount({ goal: 'order', value: 50 })).toBe(false);
    expect(needsAmount({ goal: 'signup', value: null })).toBe(false);
  });
});
