import { describe, expect, it } from 'vitest';
import {
  TEST_SHOWN_MS,
  conversionTestUrl,
  parseConversionStatus,
  type ConversionStatusRows,
} from './conversion-status';

/**
 * The conversions card's status (00615) from its rows, and the address its
 * Test link opens.
 */

const NOW = Date.parse('2026-12-13T12:00:00Z');

const rows = (over: Partial<ConversionStatusRows> = {}): ConversionStatusRows => ({
  brand: {
    conversion_tag_seen_at: '2026-12-13T10:42:00Z',
    conversion_test_at: '2026-12-13T11:00:00Z',
    conversion_test_goal: 'demo',
    conversion_test_path: '/thanks',
  },
  latest: {
    occurred_at: '2026-12-12T08:00:00Z',
    goal: 'signup',
    url: 'https://acme.example/welcome',
    first_source: 'chatgpt.com',
  },
  count: 3,
  ...over,
});

describe('parseConversionStatus', () => {
  it('reads the tag, the latest conversion as a path, the count and the test', () => {
    expect(parseConversionStatus(rows(), NOW)).toEqual({
      tagSeenAt: '2026-12-13T10:42:00Z',
      lastConversion: {
        at: '2026-12-12T08:00:00Z',
        goal: 'signup',
        path: '/welcome',
        source: 'chatgpt.com',
      },
      conversionCount: 3,
      test: { at: '2026-12-13T11:00:00Z', goal: 'demo', path: '/thanks' },
    });
  });

  it('shows a test for a day only', () => {
    const at = (ms: number) =>
      rows({
        brand: { ...rows().brand!, conversion_test_at: new Date(NOW - ms).toISOString() },
      });
    expect(parseConversionStatus(at(TEST_SHOWN_MS - 1000), NOW).test).not.toBeNull();
    expect(parseConversionStatus(at(TEST_SHOWN_MS), NOW).test).toBeNull();
  });

  it('reads a test or a conversion with a goal off the list as none', () => {
    const read = parseConversionStatus(
      rows({
        brand: { ...rows().brand!, conversion_test_goal: 'lunch' },
        latest: { ...rows().latest!, goal: null },
      }),
      NOW,
    );
    expect(read.test).toBeNull();
    expect(read.lastConversion).toBeNull();
  });

  it('reads nothing as not seen, none and zero', () => {
    expect(parseConversionStatus({ brand: null, latest: null, count: null }, NOW)).toEqual({
      tagSeenAt: null,
      lastConversion: null,
      conversionCount: 0,
      test: null,
    });
  });

  it('gives a test without its path the home page, and the root as "/"', () => {
    const read = parseConversionStatus(
      rows({
        brand: { ...rows().brand!, conversion_test_path: null },
        latest: { ...rows().latest!, url: 'https://acme.example' },
      }),
      NOW,
    );
    expect(read.test?.path).toBe('/');
    expect(read.lastConversion?.path).toBe('/');
  });
});

describe('conversionTestUrl', () => {
  it('opens the site with ansvisor_test=1', () => {
    expect(conversionTestUrl('example.com')).toBe('https://example.com/?ansvisor_test=1');
    expect(conversionTestUrl(' www.example.com ')).toBe('https://www.example.com/?ansvisor_test=1');
  });

  it('keeps a scheme, a path and a query the domain was added with, without its fragment', () => {
    expect(conversionTestUrl('http://example.com/shop?lang=de#top')).toBe(
      'http://example.com/shop?lang=de&ansvisor_test=1',
    );
  });

  it('is null without a domain, or with one that isn’t a web address', () => {
    expect(conversionTestUrl(undefined)).toBeNull();
    expect(conversionTestUrl(null)).toBeNull();
    expect(conversionTestUrl('  ')).toBeNull();
    expect(conversionTestUrl('exa mple.com')).toBeNull();
  });
});
