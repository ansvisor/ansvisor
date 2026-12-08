import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContentOpportunity } from '@/types';
import {
  pageUnreadReason,
  similarPages,
  writeThisNewPage,
  writeThisPrompts,
  writeThisStart,
} from './write-this';

const opp = (over: Partial<ContentOpportunity> = {}) =>
  ({
    id: 'o1',
    title: 'Compare office coffee subscriptions for 2025',
    decision: 'create',
    sourceData: {},
    ...over,
  }) as ContentOpportunity;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-01T12:00:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('writeThisStart', () => {
  it('starts a new page with the brief’s title, else the opportunity’s, this year’s', () => {
    expect(writeThisStart(opp(), 'b2b')).toMatchObject({
      method: 'create',
      title: 'Compare office coffee subscriptions for 2026',
      page: null,
    });
    expect(
      writeThisStart(
        opp({ brief: { suggestedTitle: '  Office coffee for teams  ' } as never }),
        'b2b',
      ).title,
    ).toBe('Office coffee for teams');
  });

  it('takes the page type the opportunity names, else the one its title reads as', () => {
    expect(
      writeThisStart(opp({ sourceData: { assets: [{ type: 'comparison_page' }] } as never }), 'b2b')
        .pageType,
    ).toBe('comparison');
    // A type this kind of site doesn't write: Start's own pick.
    expect(writeThisStart(opp({ title: 'Why teams drink better coffee' }), 'b2b').pageType).toBe(
      'blog_post',
    );
  });

  it('works on the existing page an opportunity names, with its title and type', () => {
    const start = writeThisStart(
      opp({
        decision: 'refresh',
        sourceData: {
          assets: [{ type: 'comparison_page' }],
          targetPages: [{ url: 'https://acme.example/blog/espresso-tips', title: null }],
        } as never,
      }),
      'b2b',
    );
    expect(start).toMatchObject({
      method: 'optimize',
      title: '/blog/espresso-tips',
      page: { url: 'https://acme.example/blog/espresso-tips', title: null },
    });
    // Its address says a blog post; one that says nothing keeps the opportunity's.
    expect(start.pageType).toBe('blog_post');
    expect(
      writeThisStart(
        opp({
          decision: 'refresh',
          sourceData: {
            assets: [{ type: 'comparison_page' }],
            targetPages: [{ url: 'https://acme.example/x', title: 'Ours' }],
          } as never,
        }),
        'b2b',
      ),
    ).toMatchObject({ title: 'Ours', pageType: 'comparison' });
  });
});

describe('similarPages', () => {
  const considered = [
    {
      url: 'https://acme.example/guides/office-coffee',
      title: 'Office coffee',
      reason: 'Covers teams',
    },
    { url: 'https://acme.example/blog/beans', title: null, reason: null },
    { url: 'https://acme.example/guides/office-coffee', title: 'Again', reason: null },
    { url: 'https://acme.example/a', title: 'A', reason: null },
    { url: 'https://acme.example/b', title: 'B', reason: null },
  ];

  it('offers the pages a new page weighed, each once, at most three', () => {
    const pages = similarPages(opp({ sourceData: { consideredPages: considered } as never }));
    expect(pages.map((p) => p.url)).toEqual([
      'https://acme.example/guides/office-coffee',
      'https://acme.example/blog/beans',
      'https://acme.example/a',
    ]);
    expect(pages[0]).toEqual({
      url: 'https://acme.example/guides/office-coffee',
      title: 'Office coffee',
      reason: 'Covers teams',
    });
  });

  it('offers none on an existing page, or with none weighed', () => {
    expect(similarPages(opp())).toEqual([]);
    expect(
      similarPages(
        opp({
          decision: 'expand',
          sourceData: {
            consideredPages: considered,
            targetPages: [{ url: 'https://acme.example/x', title: 'X' }],
          } as never,
        }),
      ),
    ).toEqual([]);
  });

  it('starts on the picked page, to expand it, in place of the new page', () => {
    const start = writeThisStart(opp(), 'b2b', {
      url: 'https://acme.example/guides/office-coffee',
      title: 'Office coffee',
    });
    expect(start).toMatchObject({
      method: 'optimize',
      title: 'Office coffee',
      page: { url: 'https://acme.example/guides/office-coffee' },
    });
  });
});

describe('writeThisPrompts', () => {
  it('counts a group’s prompts, one for a single prompt, and none it can’t say', () => {
    expect(
      writeThisPrompts({ clusterId: 'c1', sourceData: { prompts: [{}, {}, {}] } as never }),
    ).toBe(3);
    expect(writeThisPrompts({ clusterId: null, sourceData: {} as never })).toBe(1);
    expect(writeThisPrompts({ clusterId: 'c1', sourceData: {} as never })).toBeNull();
    expect(
      writeThisPrompts({ clusterId: null, sourceData: { fromAction: { actionNo: 4 } } as never }),
    ).toBeNull();
  });
});

describe('when the page Write this works on can’t be read', () => {
  it('names why: a bot wall, a slow answer, a missing page, or anything else', () => {
    expect(pageUnreadReason('http_error', 403)).toBe('blocked');
    expect(pageUnreadReason('http_error', 429)).toBe('blocked');
    expect(pageUnreadReason('timeout')).toBe('timeout');
    expect(pageUnreadReason('http_error', 404)).toBe('missing');
    expect(pageUnreadReason('http_error', 500)).toBe('other');
    expect(pageUnreadReason('failed')).toBe('other');
    expect(pageUnreadReason('off_site')).toBe('offSite');
    expect(pageUnreadReason('not_html')).toBe('notPage');
    expect(pageUnreadReason('too_large')).toBe('tooLarge');
    expect(pageUnreadReason('unreachable')).toBe('other');
  });

  it('writes the new page the opportunity would, from its brief’s title', () => {
    const start = writeThisNewPage(
      opp({ decision: 'optimize', brief: { suggestedTitle: 'Office coffee, compared' } as never }),
      'b2b',
    );
    expect(start).toMatchObject({ method: 'create', title: 'Office coffee, compared', page: null });
  });
});
