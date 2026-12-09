// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { classifyDomain, type SourceCategory } from './classify';
import { MARKET_UGC, SOURCE_CLASSES, classShares, marketUgc, sourceClass } from './classes';

const row = (domain: string, category: SourceCategory, totalCitations: number) => ({
  domain,
  category,
  totalCitations,
});

describe('sourceClass (development plan, item 05)', () => {
  it('groups the eight source types under five classes', () => {
    expect(
      (
        [
          'you',
          'competitor',
          'forum',
          'social',
          'editorial',
          'review',
          'institutional',
          'other',
        ] as const
      ).map((category) => sourceClass(category, false)),
    ).toEqual(['yours', 'competitor', 'social', 'social', 'earned', 'earned', 'earned', 'earned']);
  });

  it('puts a site on Competitor Gaps under Gap, a forum too, as that tab counts it', () => {
    expect(sourceClass('editorial', true)).toBe('gap');
    expect(sourceClass('forum', true)).toBe('gap');
    expect(sourceClass('other', true)).toBe('gap');
  });
});

describe('classShares', () => {
  const rows = [
    row('acme.example', 'you', 9),
    row('news.example', 'editorial', 31),
    row('reddit.com', 'forum', 19),
    row('rival.example', 'competitor', 17),
    row('cupcompare.example', 'review', 24),
  ];

  it("gives each class its domains, citations and share, in the classes' order", () => {
    expect(classShares(rows, new Set(['cupcompare.example']))).toEqual([
      { sourceClass: 'yours', domains: 1, citations: 9, pct: 9 },
      { sourceClass: 'earned', domains: 1, citations: 31, pct: 31 },
      { sourceClass: 'social', domains: 1, citations: 19, pct: 19 },
      { sourceClass: 'competitor', domains: 1, citations: 17, pct: 17 },
      { sourceClass: 'gap', domains: 1, citations: 24, pct: 24 },
    ]);
  });

  it('rounds the shares so the five always add up to 100', () => {
    const thirds = [
      row('a.example', 'you', 1),
      row('b.example', 'editorial', 1),
      row('c.example', 'forum', 1),
    ];
    const shares = classShares(thirds, new Set());
    expect(shares.map((s) => s.pct)).toEqual([34, 33, 33, 0, 0]);
    expect(shares.reduce((sum, s) => sum + s.pct, 0)).toBe(100);
  });

  it('gives every class nothing when nothing was cited', () => {
    expect(classShares([], new Set()).map((s) => [s.sourceClass, s.pct])).toEqual(
      SOURCE_CLASSES.map((c) => [c, 0]),
    );
  });
});

describe('User content in your markets', () => {
  it("lists only domains classify.ts reads as each market's forums and review sites", () => {
    const ctx = { brandDomains: [], competitorDomains: [] };
    for (const [market, { forums, reviews }] of Object.entries(MARKET_UGC)) {
      for (const domain of forums) {
        expect([market, domain, classifyDomain(domain, ctx)]).toEqual([market, domain, 'forum']);
      }
      for (const domain of reviews) {
        expect([market, domain, classifyDomain(domain, ctx)]).toEqual([market, domain, 'review']);
      }
    }
  });

  it('finds the market of every tracked location: a state, a city, a country with two languages', () => {
    const markets = marketUgc(['US-CA', 'TR~ISTANBUL', 'BE', 'GB', 'SA'], []);
    expect(markets.map((m) => [m.market, m.countries])).toEqual([
      ['en', ['US', 'GB']],
      ['tr', ['TR']],
      ['nl', ['BE']],
      ['fr', ['BE']],
    ]);
  });

  it("counts a site's citations with its subdomains'", () => {
    const [tr] = marketUgc(
      ['TR'],
      [
        row('eksisozluk.com', 'forum', 5),
        row('m.eksisozluk.com', 'forum', 2),
        row('noteksisozluk.com', 'other', 40),
        row('sikayetvar.com', 'review', 3),
      ],
    );
    expect(tr.sites).toEqual([
      { domain: 'eksisozluk.com', kind: 'forum', citations: 7 },
      { domain: 'forum.donanimhaber.com', kind: 'forum', citations: 0 },
      { domain: 'kizlarsoruyor.com', kind: 'forum', citations: 0 },
      { domain: 'sikayetvar.com', kind: 'review', citations: 3 },
    ]);
  });
});
