import { parseLocation } from '@/lib/region';
import type { SourceCategory } from './classify';

/**
 * Source classes (development plan, item 05): five headings over the ten
 * source types `classifyDomain` gives, not a third classification.
 *
 * - Yours: your own site.
 * - Competitor: your competitors' own sites.
 * - Gap: a site on Competitor Gaps, cited beside your competitors and never
 *   in an answer you're in. It is checked before Social, so its count is the
 *   Competitor Gaps tab's.
 * - Social: forums, communities and social networks.
 * - Earned: every other independent site: publications, reviews,
 *   institutions and the rest.
 */
export const SOURCE_CLASSES = ['yours', 'earned', 'social', 'competitor', 'gap'] as const;
export type SourceClass = (typeof SOURCE_CLASSES)[number];

export function sourceClass(category: SourceCategory, isGap: boolean): SourceClass {
  if (category === 'you') return 'yours';
  if (category === 'competitor') return 'competitor';
  if (isGap) return 'gap';
  if (category === 'forum' || category === 'social') return 'social';
  return 'earned';
}

export interface SourceClassShare {
  sourceClass: SourceClass;
  domains: number;
  citations: number;
  /** Of every citation in the rows, rounded so the five add up to 100. */
  pct: number;
}

/**
 * Each class's domains, citations and share of the citations, in
 * `SOURCE_CLASSES` order. The shares are rounded by largest remainder, so
 * the bar's five parts always add up to 100.
 */
export function classShares(
  rows: { domain: string; category: SourceCategory; totalCitations: number }[],
  gapDomains: ReadonlySet<string>,
): SourceClassShare[] {
  const counts = new Map(SOURCE_CLASSES.map((c) => [c, { domains: 0, citations: 0 }]));
  for (const row of rows) {
    const entry = counts.get(sourceClass(row.category, gapDomains.has(row.domain)))!;
    entry.domains += 1;
    entry.citations += row.totalCitations;
  }
  const total = [...counts.values()].reduce((sum, c) => sum + c.citations, 0);
  const exact = SOURCE_CLASSES.map((c) => (total ? (counts.get(c)!.citations / total) * 100 : 0));
  const pct = exact.map(Math.floor);
  const left = total ? 100 - pct.reduce((a, b) => a + b, 0) : 0;
  exact
    .map((value, i) => ({ i, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest || a.i - b.i)
    .slice(0, left)
    .forEach(({ i }) => (pct[i] += 1));
  return SOURCE_CLASSES.map((c, i) => ({ sourceClass: c, ...counts.get(c)!, pct: pct[i] }));
}

/**
 * The main forums and review sites of each market, for "User content in your
 * markets". Each is in `classify.ts`'s lists (a test checks), by the domain
 * or subdomain the citations carry.
 */
export const MARKET_UGC: Record<string, { forums: string[]; reviews: string[] }> = {
  en: { forums: ['reddit.com', 'quora.com'], reviews: ['trustpilot.com', 'yelp.com', 'g2.com'] },
  tr: {
    forums: ['eksisozluk.com', 'forum.donanimhaber.com', 'kizlarsoruyor.com'],
    reviews: ['sikayetvar.com'],
  },
  de: { forums: ['gutefrage.net', 'motor-talk.de'], reviews: ['trustedshops.de', 'test.de'] },
  fr: {
    forums: ['forum.doctissimo.fr', 'forum.hardware.fr', 'commentcamarche.net'],
    reviews: ['avis-verifies.com', 'quechoisir.org'],
  },
  es: { forums: ['forocoches.com', 'mediavida.com'], reviews: ['ocu.org'] },
  it: { forums: ['forumcommunity.net', 'forumfree.it'], reviews: ['altroconsumo.it'] },
  pt: { forums: ['brainly.com.br'], reviews: ['reclameaqui.com.br', 'proteste.org.br'] },
  nl: {
    forums: ['gathering.tweakers.net', 'forum.fok.nl'],
    reviews: ['kiyoh.com', 'kieskeurig.nl'],
  },
  pl: { forums: ['elektroda.pl', 'forum.gazeta.pl'], reviews: ['ceneo.pl', 'opineo.pl'] },
  ja: { forums: ['chiebukuro.yahoo.co.jp', '5ch.net'], reviews: ['kakaku.com', 'cosme.net'] },
  zh: { forums: ['zhihu.com', 'tieba.baidu.com'], reviews: ['dianping.com', 'smzdm.com'] },
  ko: { forums: ['cafe.naver.com', 'kin.naver.com', 'dcinside.com'], reviews: ['danawa.com'] },
};

/** The markets a tracked country belongs to; a country with two languages has both. */
const COUNTRY_MARKETS: Record<string, string[]> = {
  US: ['en'],
  GB: ['en'],
  CA: ['en'],
  AU: ['en'],
  NZ: ['en'],
  IE: ['en'],
  IN: ['en'],
  SG: ['en'],
  ZA: ['en'],
  TR: ['tr'],
  DE: ['de'],
  AT: ['de'],
  CH: ['de', 'fr'],
  FR: ['fr'],
  BE: ['nl', 'fr'],
  LU: ['fr'],
  ES: ['es'],
  MX: ['es'],
  AR: ['es'],
  CO: ['es'],
  CL: ['es'],
  PE: ['es'],
  IT: ['it'],
  BR: ['pt'],
  NL: ['nl'],
  PL: ['pl'],
  JP: ['ja'],
  CN: ['zh'],
  KR: ['ko'],
};

export interface MarketSite {
  domain: string;
  kind: 'forum' | 'review';
  /** Citations of the domain and its subdomains in the rows. */
  citations: number;
}

export interface MarketUgc {
  market: string;
  /** The tracked countries in it, as the location codes give them. */
  countries: string[];
  sites: MarketSite[];
}

function citationsOf(domain: string, rows: { domain: string; totalCitations: number }[]): number {
  return rows
    .filter((row) => row.domain === domain || row.domain.endsWith(`.${domain}`))
    .reduce((sum, row) => sum + row.totalCitations, 0);
}

/**
 * The forums and review sites of each market the brand is tracked in, with
 * how often they were cited. A market with no list (Arabic, so far) is left out.
 */
export function marketUgc(
  locations: string[],
  rows: { domain: string; totalCitations: number }[],
): MarketUgc[] {
  const markets = new Map<string, Set<string>>();
  for (const code of locations) {
    const country = parseLocation(code)?.country;
    for (const market of (country && COUNTRY_MARKETS[country]) || []) {
      if (!markets.has(market)) markets.set(market, new Set());
      markets.get(market)!.add(country!);
    }
  }
  return [...markets].map(([market, countries]) => ({
    market,
    countries: [...countries],
    sites: [
      ...MARKET_UGC[market].forums.map((domain) => ({ domain, kind: 'forum' as const })),
      ...MARKET_UGC[market].reviews.map((domain) => ({ domain, kind: 'review' as const })),
    ].map((site) => ({ ...site, citations: citationsOf(site.domain, rows) })),
  }));
}

/**
 * The domains the Source classes trend (00651) sends for four classes, as
 * `sourceClass` puts them; every other domain is Earned there too.
 */
export function classDomains(
  rows: { domain: string; category: SourceCategory }[],
  gapDomains: ReadonlySet<string>,
): Record<Exclude<SourceClass, 'earned'>, string[]> {
  const out = {
    yours: [] as string[],
    competitor: [] as string[],
    gap: [] as string[],
    social: [] as string[],
  };
  for (const row of rows) {
    const c = sourceClass(row.category, gapDomains.has(row.domain));
    if (c !== 'earned') out[c].push(row.domain);
  }
  for (const list of Object.values(out)) list.sort();
  return out;
}

export interface ClassTrendDay {
  day: string;
  /** The day's citations over every class. */
  total: number;
  /** Each class's share of the day's citations, 0–100, rounded to add up to 100 (all 0 on a day without). */
  pct: Record<SourceClass, number>;
}

/**
 * Every day of the trend, oldest first, with the days without citations
 * kept as empty columns so the 30 days stay evenly spaced.
 */
export function classTrend(
  days: ({ day: string } & Record<SourceClass, number>)[],
  dayTo: string,
  length = 30,
): ClassTrendDay[] {
  const byDay = new Map(days.map((d) => [d.day, d]));
  const end = new Date(`${dayTo}T00:00:00Z`);
  return Array.from({ length }, (_, i) => {
    const date = new Date(end);
    date.setUTCDate(end.getUTCDate() - (length - 1 - i));
    const day = date.toISOString().slice(0, 10);
    const d = byDay.get(day);
    const counts = SOURCE_CLASSES.map((c) => d?.[c] ?? 0);
    const total = counts.reduce((a, b) => a + b, 0);
    const exact = counts.map((n) => (total ? (n / total) * 100 : 0));
    const pct = exact.map(Math.floor);
    const left = total ? 100 - pct.reduce((a, b) => a + b, 0) : 0;
    exact
      .map((value, j) => ({ j, rest: value - Math.floor(value) }))
      .sort((a, b) => b.rest - a.rest || a.j - b.j)
      .slice(0, left)
      .forEach(({ j }) => (pct[j] += 1));
    return {
      day,
      total,
      pct: Object.fromEntries(SOURCE_CLASSES.map((c, j) => [c, pct[j]])) as Record<
        SourceClass,
        number
      >,
    };
  });
}

/** How many points a class's share moved from the trend's first week to its last, over days with citations; null without both. */
export function classTrendChange(trend: ClassTrendDay[], sourceClass: SourceClass): number | null {
  const ends = classTrendEnds(trend, sourceClass);
  return ends === null ? null : ends.last - ends.first;
}

/**
 * A class's average share in the trend's first and last weeks, whole
 * percents (#3815: "Yours 18%, was 11% in the first week"); null when either
 * week has no citations.
 */
export function classTrendEnds(
  trend: ClassTrendDay[],
  sourceClass: SourceClass,
): { first: number; last: number } | null {
  const avg = (days: ClassTrendDay[]) => {
    const cited = days.filter((d) => d.total > 0);
    return cited.length
      ? cited.reduce((sum, d) => sum + d.pct[sourceClass], 0) / cited.length
      : null;
  };
  const first = avg(trend.slice(0, 7));
  const last = avg(trend.slice(-7));
  return first === null || last === null
    ? null
    : { first: Math.round(first), last: Math.round(last) };
}
