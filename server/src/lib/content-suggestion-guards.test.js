import { describe, expect, it, vi } from 'vitest';

vi.mock('../config/supabase.js', () => ({ default: { from: vi.fn() } }));
vi.mock('./logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const {
  REPUTABLE_PUBLISHERS,
  competitorGuard,
  competitorLine,
  competitorLink,
  competitorsAdded,
  insertLines,
  rankingArticle,
  reputableSource,
  statKnown,
  statSourced,
} = await import('./content-suggestion-guards.js');
const { knownNumbers } = await import('./content-sources.js');

/**
 * The Content Agent's suggestions on a brand's own page (owner, 2026-12-01):
 * no competitor named or linked, and no statistic without a source a reader
 * can trust. Names are placeholders.
 */

const COMPETITORS = [
  { name: 'RivalOne', domain: 'rivalone.example' },
  { name: 'Summit', domain: 'summit-rank.example', aliases: ['Summit AI'] },
  { name: 'Brightlane', domain: '' },
];
const guard = competitorGuard({
  competitors: COMPETITORS,
  pageType: 'feature',
  brandName: 'Ourbrand',
});

describe('competitorGuard', () => {
  it('names the competitors a change brings in, not the ones it replaced', () => {
    const text =
      'The main tool types are dedicated AEO analytics platforms, such as Ourbrand, RivalOne and Brightlane.';
    expect(competitorsAdded(guard, text)).toEqual(['RivalOne', 'Brightlane']);
    // Already in the words the change replaces: kept as the page had them.
    expect(
      competitorsAdded(guard, text, 'Unlike RivalOne and Brightlane, we track daily.'),
    ).toEqual([]);
    // A merged name and a domain written as text are the competitor's too.
    expect(competitorsAdded(guard, 'Summit AI adds AI visibility features.')).toContain(
      'Summit AI',
    );
    expect(competitorsAdded(guard, 'See rivalone.example for more.')).toContain('rivalone.example');
  });

  it('reads a plain word of a name only as written, so the everyday word is not it', () => {
    expect(competitorsAdded(guard, 'Reach the summit of AI search with one dashboard.')).toEqual(
      [],
    );
    expect(competitorsAdded(guard, 'Tools like Summit track it too.')).toEqual(['Summit']);
    // Other names in any case.
    expect(competitorsAdded(guard, 'rivalone does it weekly.')).toEqual(['RivalOne']);
  });

  it('is off on a page weighing options, and with no competitors', () => {
    for (const pageType of ['alternatives', 'comparison', 'best_of']) {
      expect(competitorGuard({ competitors: COMPETITORS, pageType })).toBeNull();
    }
    expect(competitorGuard({ competitors: [], pageType: 'feature' })).toBeNull();
    expect(competitorsAdded(null, 'RivalOne')).toEqual([]);
  });

  it('never counts the brand itself as a competitor', () => {
    const own = competitorGuard({
      competitors: [{ name: 'Ourbrand', domain: '' }, ...COMPETITORS],
      brandName: 'Ourbrand',
    });
    expect(competitorsAdded(own, 'Ourbrand tracks it in every engine.')).toEqual([]);
  });

  it('flags links to a competitor’s site and to ranking articles', () => {
    expect(competitorLink(guard, 'https://www.rivalone.example/pricing')).toBe(true);
    expect(competitorLink(guard, 'https://blog.summit-rank.example/guide')).toBe(true);
    expect(competitorLink(guard, 'https://news.example/best-aeo-tools-2026')).toBe(true);
    expect(competitorLink(guard, 'https://news.example/top-10-ai-visibility-trackers')).toBe(true);
    expect(competitorLink(guard, 'https://news.example/rivalone-alternatives')).toBe(true);
    expect(competitorLink(guard, 'https://news.example/aeo-best-practices')).toBe(false);
    expect(competitorLink(guard, 'https://stats.example.org/ai-overviews-study')).toBe(false);
    expect(rankingArticle('not a url')).toBe(false);
  });

  it('tells the model the competitors and how to answer a “best tools” search', () => {
    const line = competitorLine(guard);
    expect(line).toContain('"RivalOne", "Summit", "Brightlane"');
    expect(line).toContain('naming no other company');
    expect(competitorLine(null)).toBe('');
  });
});

describe('reputableSource', () => {
  const sentence = 'In 2026, Metricsco’s count puts AI Overviews in 43% of searches.';

  it('takes the data owner’s own site, official sites and the publishers listed', () => {
    expect(reputableSource('https://www.metricsco.example/research/ai-overviews', sentence)).toBe(
      true,
    );
    expect(reputableSource('https://www.census.gov/data', sentence)).toBe(true);
    expect(reputableSource('https://stats.ox.ac.uk/report', sentence)).toBe(true);
    expect(reputableSource(`https://www.${REPUTABLE_PUBLISHERS[0]}/tech/story`, sentence)).toBe(
      true,
    );
  });

  it('refuses a small site, a ranking article and anything that isn’t a web page', () => {
    expect(reputableSource('https://smalltechnews.example/ai-overviews-43', sentence)).toBe(false);
    expect(reputableSource('https://www.metricsco.example/best-aeo-tools', sentence)).toBe(false);
    expect(reputableSource('ftp://metricsco.example/data', sentence)).toBe(false);
  });

  it('follows the brand’s content rules: blocked never, allowed and its own always', () => {
    const rules = {
      blockedDomains: ['metricsco.example'],
      allowedDomains: ['trusted-trade.example'],
      onlyAllowedDomains: false,
    };
    const options = { rules, ownDomains: ['ourbrand.example'] };
    expect(reputableSource('https://metricsco.example/study', sentence, options)).toBe(false);
    expect(reputableSource('https://trusted-trade.example/a', sentence, options)).toBe(true);
    expect(reputableSource('https://ourbrand.example/report', sentence, options)).toBe(true);
    // "Only these" on: a listed publisher outside them is no source either.
    const only = { rules: { ...rules, onlyAllowedDomains: true }, ownDomains: [] };
    expect(reputableSource(`https://${REPUTABLE_PUBLISHERS[0]}/x`, sentence, only)).toBe(false);
  });
});

describe('statSourced', () => {
  const known = statKnown(
    knownNumbers('We track 12 engines and 40% of our customers are agencies.'),
    [
      { kind: 'input', label: 'Our survey: 61% of buyers ask AI first', detail: '' },
      { kind: 'cited_page', label: 'https://smalltechnews.example/x', detail: '' },
    ],
  );

  it('drops a new statistic sourced to a small site, or to none', () => {
    const weak = insertLines(
      '<p>In 2026, Metricsco’s count puts AI Overviews in <a href="https://smalltechnews.example/ai">43% of Google searches</a>.</p>',
    );
    expect(statSourced(weak, known)).toBe(false);
    expect(statSourced(insertLines('<p>AI Overviews show in 43% of searches.</p>'), known)).toBe(
      false,
    );
    // A replace's words, its link on another sentence.
    expect(
      statSourced(
        [
          {
            text: 'AI Overviews show in 43% of searches. Read the study.',
            links: [{ start: 38, end: 53, href: 'https://www.census.gov/study' }],
          },
        ],
        known,
      ),
    ).toBe(false);
  });

  it('keeps one linked to its data owner or a reputable source, and the brand’s own figures', () => {
    const owner = insertLines(
      '<ul><li><p>In 2026, Metricsco’s count puts AI Overviews in <a href="https://metricsco.example/study">43% of Google searches</a>.</p></li></ul>',
    );
    expect(statSourced(owner, known)).toBe(true);
    expect(
      statSourced(
        [
          {
            text: 'AI Overviews show in 43% of searches.',
            links: [{ start: 21, end: 24, href: 'https://www.census.gov/study' }],
          },
        ],
        known,
      ),
    ).toBe(true);
    // The page's and Your input's own figures need no link; a cited page's do.
    expect(statSourced(insertLines('<p>40% of our customers are agencies.</p>'), known)).toBe(true);
    expect(statSourced(insertLines('<p>61% of buyers ask AI first.</p>'), known)).toBe(true);
    // No statistic at all: a year, a price, a plain count.
    expect(statSourced(insertLines('<p>Since 2019 we have tracked 12 engines.</p>'), known)).toBe(
      true,
    );
  });
});
