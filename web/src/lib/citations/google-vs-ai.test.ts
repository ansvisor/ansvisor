import { describe, expect, it } from 'vitest';
import {
  compareGoogleVsAi,
  googleVsAiTotals,
  labelOf,
  mergeGoogleVsAi,
  type GoogleVsAiCitedRow,
  type GoogleVsAiGoogleRow,
} from './google-vs-ai';

const g = (key: string, clicks: number, position: number | null, impressions = 1000) =>
  ({
    key,
    page: `https://acme.com${key}`,
    clicks,
    impressions,
    position,
  }) satisfies GoogleVsAiGoogleRow;

const c = (url: string, citations: number, extra: Partial<GoogleVsAiCitedRow> = {}) =>
  ({
    url,
    title: null,
    citations,
    answers: citations,
    platforms: 1,
    ...extra,
  }) satisfies GoogleVsAiCitedRow;

const ai = (citations: number) => ({ citations, answers: citations, platforms: 1 });
const google = (clicks: number, position: number | null) => ({
  clicks,
  impressions: 1000,
  position,
});

describe('labelOf', () => {
  it('is strong on Google from position 10 and 10 clicks', () => {
    expect(labelOf({ google: google(10, 10), ai: ai(0) })).toBe('googleOnly');
    expect(labelOf({ google: google(10, 10.1), ai: ai(0) })).toBe('neither');
    expect(labelOf({ google: google(9, 1), ai: ai(0) })).toBe('neither');
    expect(labelOf({ google: google(500, null), ai: ai(0) })).toBe('neither');
  });

  it('is strong on AI from one citation', () => {
    expect(labelOf({ google: null, ai: ai(1) })).toBe('aiOnly');
    expect(labelOf({ google: google(3, 40), ai: ai(1) })).toBe('aiOnly');
    expect(labelOf({ google: null, ai: ai(0) })).toBe('neither');
  });

  it('is strong on both when both hold', () => {
    expect(labelOf({ google: google(120, 2.4), ai: ai(5) })).toBe('both');
  });
});

describe('mergeGoogleVsAi', () => {
  it('matches a cited address to its Search Console page as normalize_page_path does', () => {
    const pages = mergeGoogleVsAi(
      [g('/guides/boots', 200, 3.1), g('/café', 50, 4)],
      [
        c('https://www.acme.com/Guides/Boots/?utm_source=chatgpt.com#top', 3),
        c('https://acme.com/guides/boots', 2),
        c('https://acme.com/caf%C3%A9/', 1),
      ],
    );
    expect(pages).toHaveLength(2);
    const boots = pages.find((p) => p.key === '/guides/boots')!;
    expect(boots.ai.citations).toBe(5);
    expect(boots.url).toBe('https://acme.com/guides/boots');
    expect(boots.label).toBe('both');
    expect(pages.find((p) => p.key === '/café')!.ai.citations).toBe(1);
  });

  it('keeps a cited page Search Console has no row for, with its most cited address', () => {
    const [page] = mergeGoogleVsAi(
      [],
      [
        c('https://acme.com/ratings?ref=a', 2, { title: 'Ratings', platforms: 2 }),
        c('https://acme.com/ratings/', 7, { title: 'Waterproof ratings', platforms: 3 }),
      ],
    );
    expect(page).toMatchObject({
      key: '/ratings',
      url: 'https://acme.com/ratings/',
      title: 'Waterproof ratings',
      google: null,
      ai: { citations: 9, answers: 9, platforms: 3 },
      label: 'aiOnly',
    });
  });

  it('keeps a Google page no answer cites as not cited', () => {
    const [page] = mergeGoogleVsAi([g('/tent-footprint', 960, 2.4)], []);
    expect(page.ai).toEqual({ citations: 0, answers: 0, platforms: 0 });
    expect(page.label).toBe('googleOnly');
  });

  it('adds up two Search Console keys that name one page, weighting the position', () => {
    const [page] = mergeGoogleVsAi(
      [
        { key: '/a', page: 'https://acme.com/a', clicks: 30, impressions: 300, position: 2 },
        { key: '/a', page: 'https://acme.com/A/', clicks: 10, impressions: 100, position: 6 },
      ],
      [],
    );
    expect(page.google).toEqual({ clicks: 40, impressions: 400, position: 3 });
  });
});

describe('order and totals', () => {
  const pages = mergeGoogleVsAi(
    [
      g('/both', 900, 2),
      g('/g-small', 20, 5),
      g('/g-big', 2000, 3),
      g('/ai-ranks-low', 64, 18.4),
      g('/weak', 4, 30),
    ],
    [
      c('https://acme.com/both', 4),
      c('https://acme.com/ai-ranks-low', 31),
      c('https://acme.com/ai-big', 40),
    ],
  );

  it('lists Google only first by clicks, then AI only by citations, then both', () => {
    const order = pages
      .filter((p) => p.label !== 'neither')
      .sort(compareGoogleVsAi)
      .map((p) => p.key);
    expect(order).toEqual(['/g-big', '/g-small', '/ai-big', '/ai-ranks-low', '/both']);
  });

  it('counts each label and the Google-only clicks; weak-on-both pages are counted, not listed', () => {
    expect(googleVsAiTotals(pages)).toEqual({
      pages: 5,
      googleOnly: 2,
      aiOnly: 2,
      both: 1,
      neither: 1,
      googleOnlyClicks: 2020,
    });
  });
});
