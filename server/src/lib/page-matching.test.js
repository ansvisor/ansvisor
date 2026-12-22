import { describe, expect, it } from 'vitest';
import {
  assetTypes,
  PAGE_NOTE_MAX,
  buildAssets,
  candidatePages,
  consideredPages,
  markChosen,
  noteReason,
  resolveDecision,
  tokens,
} from './page-matching.js';

describe('tokens', () => {
  it('keeps meaningful words, folds plain plurals and stems long words', () => {
    expect(tokens('The BEST AI rank trackers for 2026')).toEqual(['rank', 'tracker']);
    expect(tokens('class process')).toEqual(['class', 'process']);
    expect(tokens('Pipeline forecasting')).toEqual(['pipelin', 'forecas']);
  });

  it('reads any language: accents folded, its filler words dropped, endings cut', () => {
    expect(tokens('En iyi yapay zekâ görünürlüğü araçları nelerdir?')).toEqual([
      'yapay',
      'zeka',
      'gorunur',
      'araclar',
    ]);
    // A Turkish slug's ASCII and the title's letters match, and so do endings.
    expect(tokens('ayakkabi-bakimi')).toEqual(tokens('Ayakkabı bakımı'));
    expect(tokens('Erkek ayakkabıları')).toEqual(tokens('erkek ayakkabılar'));
    expect(tokens('İSTANBUL')).toEqual(['istanbu']);
    expect(tokens('Die besten Laufschuhe für Damen')).toEqual(['laufsch', 'damen']);
    expect(tokens('Comment choisir les meilleures chaussures')).toEqual(['choisir', 'chaussu']);
  });
});

describe('candidatePages', () => {
  const pages = [
    {
      url: 'https://example.com/blog/best-ai-rank-tracker-tools',
      title: 'Best AI Rank Tracker Tools',
      description: 'Compare rank trackers for AI search.',
    },
    {
      url: 'https://example.com/blog/google-ai-overviews-tracking',
      title: 'How to Track Google AI Overviews',
      description: 'Monitor rankings in AI Overviews.',
    },
    { url: 'https://example.com/pricing', title: 'Pricing', description: 'Plans for every team.' },
    {
      url: 'https://example.com/blog/rank',
      title: 'Rank',
      description: 'A page that shares one word.',
    },
  ];

  it('ranks pages by the rarer words they share with the need', () => {
    const found = candidatePages('Which AI rank tracker tools are most accurate?', pages);
    expect(found.map((p) => p.url)).toEqual([
      'https://example.com/blog/best-ai-rank-tracker-tools',
    ]);
  });

  it('needs two shared words, so one common word does not pull a page in', () => {
    expect(candidatePages('pricing', pages)).toEqual([]);
  });

  it('finds a Turkish page for a need worded differently', () => {
    const turkish = [
      {
        url: 'https://example.com.tr/blog/erkek-ayakkabi-bakimi',
        title: 'Erkek ayakkabı bakımı rehberi',
      },
      { url: 'https://example.com.tr/kadin-canta', title: 'Kadın çantaları' },
    ];
    const found = candidatePages('Erkek ayakkabılarının bakımı nasıl yapılır?', turkish);
    expect(found.map((p) => p.url)).toEqual(['https://example.com.tr/blog/erkek-ayakkabi-bakimi']);
  });

  it('keeps at most the limit', () => {
    expect(candidatePages('track rank google overviews tracker tools', pages, 1)).toHaveLength(1);
  });
});

describe('resolveDecision', () => {
  const candidates = [{ url: 'a' }, { url: 'b' }];

  it('keeps a decision its pages support', () => {
    expect(resolveDecision('expand', [1, 1, 9], candidates)).toEqual({
      decision: 'expand',
      pages: [{ url: 'b' }],
    });
    expect(resolveDecision('consolidate', [0, 1], candidates).decision).toBe('consolidate');
  });

  it('falls back when the pages are missing', () => {
    expect(resolveDecision('optimize', [], candidates)).toEqual({ decision: 'create', pages: [] });
    expect(resolveDecision('consolidate', [0], candidates).decision).toBe('optimize');
    expect(resolveDecision('create', [0], candidates)).toEqual({ decision: 'create', pages: [] });
    expect(resolveDecision('rewrite', [0], candidates).decision).toBe('create');
  });
});

describe('assetTypes', () => {
  it("offers the site's page types, then the earned ones", () => {
    expect(assetTypes('ecommerce')).toContain('product_page');
    expect(assetTypes('ecommerce')).not.toContain('feature_page');
    expect(assetTypes('b2b')).toContain('feature_page');
    expect(assetTypes('b2b')).not.toContain('product_page');
    expect(assetTypes('b2c').slice(-2)).toEqual(['third_party_article', 'backlink']);
    expect(assetTypes('app')).toContain('feature_page');
    expect(assetTypes('app')).not.toContain('product_page');
  });
});

describe('buildAssets', () => {
  const types = assetTypes('b2b');
  const candidates = [
    { url: 'https://example.com/list', title: 'Tool list', ai_citations: 3, ga_sessions: 9 },
    { url: 'https://example.com/vs', title: 'A vs B', ai_citations: 0, ga_sessions: 1 },
  ];

  it('keeps the primary first and resolves each asset on its own', () => {
    const assets = buildAssets(
      { type: 'blog_post', channel: 'owned', decision: 'expand', pageIndexes: [0], title: 'Main' },
      [
        {
          type: 'comparison',
          channel: 'owned',
          decision: 'optimize',
          pageIndexes: [1],
          title: 'Cmp',
        },
        { type: 'backlink', channel: 'earned', decision: 'optimize', pageIndexes: [0], title: 'L' },
      ],
      candidates,
      types,
    );
    expect(
      assets.map((a) => [a.key, a.type, a.channel, a.decision, a.pages.map((p) => p.url)]),
    ).toEqual([
      ['a1', 'blog_post', 'owned', 'expand', ['https://example.com/list']],
      ['a2', 'comparison', 'owned', 'optimize', ['https://example.com/vs']],
      // Earned work lives on other sites: always new, no page of ours.
      ['a3', 'backlink', 'earned', 'create', []],
    ]);
    expect(assets[0].pages[0]).toEqual({
      url: 'https://example.com/list',
      title: 'Tool list',
      aiCitations: 3,
      gaSessions: 9,
      lastmod: undefined,
    });
  });

  it("drops types the site doesn't write, repeats of the same work and anything past the cap", () => {
    const extra = (type) => ({
      type,
      channel: 'owned',
      decision: 'create',
      pageIndexes: [],
      title: type,
    });
    const assets = buildAssets(
      { type: 'docs_faq', channel: 'owned', decision: 'create', pageIndexes: [], title: 'FAQ' },
      [extra('product_page'), extra('docs_faq'), extra('definition'), extra('pricing')],
      candidates,
      types,
    );
    // A shop's product page isn't a B2B page type, and pricing is past the cap.
    expect(assets.map((a) => a.type)).toEqual(['docs_faq', 'definition']);
  });

  it("makes a primary of a type the site doesn't write a blog post", () => {
    const [primary] = buildAssets(
      { type: 'feature_page', channel: 'owned', decision: 'create', pageIndexes: [], title: 'X' },
      [],
      candidates,
      assetTypes('ecommerce'),
    );
    expect(primary.type).toBe('blog_post');
  });
});

describe('noteReason', () => {
  it('trims, strips markup and collapses whitespace', () => {
    expect(noteReason('  <b>A pricing</b> page:\n\n **never** compares `trackers`.  ')).toBe(
      'A pricing page: never compares trackers.',
    );
    expect(noteReason('See [the guide](https://example.com/x) instead')).toBe(
      'See the guide instead',
    );
    expect(noteReason('<script>alert(1)</script>')).toBe('alert(1)');
    expect(noteReason('# Heading\n- list item')).toBe('Heading list item');
  });

  it(`caps a long reason at ${PAGE_NOTE_MAX} characters, cut at a word`, () => {
    const long =
      'This page covers an older version of the product and a different audience '.repeat(5);
    const reason = noteReason(long);
    expect(reason.length).toBeLessThanOrEqual(PAGE_NOTE_MAX);
    expect(reason.endsWith('…')).toBe(true);
    expect(long.startsWith(reason.slice(0, -1))).toBe(true);
    expect(noteReason('x'.repeat(400))).toHaveLength(PAGE_NOTE_MAX);
  });

  it('reads anything but a non-empty string as no reason', () => {
    expect(noteReason('   ')).toBeNull();
    expect(noteReason('<br/>')).toBeNull();
    expect(noteReason(null)).toBeNull();
    expect(noteReason(42)).toBeNull();
  });
});

describe('consideredPages (#2394)', () => {
  const candidates = [
    { url: 'https://example.com/pricing', title: 'Pricing', ai_citations: 2, ga_sessions: 40 },
    { url: 'https://example.com/vs', h1: 'A vs B', ai_citations: 0, ga_sessions: 3 },
    { url: 'https://example.com/old', title: null, ai_citations: 1, ga_sessions: 0, lastmod: 'x' },
  ];

  it('keeps every candidate in the stored page shape, with its reason', () => {
    const pages = consideredPages(candidates, [
      { pageIndex: 0, reason: 'A pricing page: it never compares trackers.' },
      { pageIndex: 2, reason: 'Out of date and about another product.' },
    ]);
    expect(pages).toEqual([
      {
        url: 'https://example.com/pricing',
        title: 'Pricing',
        aiCitations: 2,
        gaSessions: 40,
        lastmod: undefined,
        reason: 'A pricing page: it never compares trackers.',
      },
      {
        url: 'https://example.com/vs',
        title: 'A vs B',
        aiCitations: 0,
        gaSessions: 3,
        lastmod: undefined,
        reason: null,
      },
      {
        url: 'https://example.com/old',
        title: null,
        aiCitations: 1,
        gaSessions: 0,
        lastmod: 'x',
        reason: 'Out of date and about another product.',
      },
    ]);
  });

  it('drops notes on an index out of range, not an integer, or repeated', () => {
    const pages = consideredPages(candidates, [
      { pageIndex: 3, reason: 'no such page' },
      { pageIndex: -1, reason: 'no such page' },
      { pageIndex: 1.5, reason: 'no such page' },
      { pageIndex: 1, reason: 'First note.' },
      { pageIndex: 1, reason: 'Second note.' },
      { pageIndex: 0, reason: '' },
      null,
      { pageIndex: 2 },
    ]);
    expect(pages.map((p) => p.reason)).toEqual([null, 'First note.', null]);
  });

  it('reads missing or malformed notes as none, never failing', () => {
    for (const notes of [undefined, null, 'notes', { pageIndex: 0, reason: 'x' }, []]) {
      expect(consideredPages(candidates, notes).map((p) => p.reason)).toEqual([null, null, null]);
    }
    expect(consideredPages([], [{ pageIndex: 0, reason: 'x' }])).toEqual([]);
  });

  it('cleans each reason, then sanitizes and caps it', () => {
    const [first] = consideredPages(
      candidates,
      [{ pageIndex: 0, reason: '[P1] covers it **better**' }],
      (text) => text.replace('[P1]', 'A vs B'),
    );
    expect(first.reason).toBe('A vs B covers it better');
  });

  it('keeps the trail for create, and when an unusable decision falls back to create', () => {
    const notes = [{ pageIndex: 0, reason: 'Pricing, not a comparison.' }];
    const types = assetTypes('b2b');
    for (const [decision, pageIndexes] of [
      ['create', []],
      // Every index out of range: resolveDecision makes it a create with no pages.
      ['optimize', [7, 9]],
    ]) {
      const considered = consideredPages(candidates, notes);
      const [primary] = buildAssets(
        { type: 'blog_post', channel: 'owned', decision, pageIndexes, title: 'T' },
        [],
        candidates,
        types,
      );
      expect(primary.decision).toBe('create');
      expect(primary.pages).toEqual([]);
      const stored = markChosen(considered, primary.pages);
      expect(stored.map((p) => p.url)).toEqual(candidates.map((p) => p.url));
      expect(stored[0].reason).toBe('Pricing, not a comparison.');
      expect(stored.some((p) => p.chosen)).toBe(false);
    }
  });

  it('marks the pages an optimize acts on as chosen', () => {
    const considered = consideredPages(candidates, [{ pageIndex: 0, reason: 'Pricing.' }]);
    const [primary] = buildAssets(
      { type: 'comparison', channel: 'owned', decision: 'optimize', pageIndexes: [1], title: 'T' },
      [],
      candidates,
      assetTypes('b2b'),
    );
    const stored = markChosen(considered, primary.pages);
    expect(stored.map((p) => p.chosen ?? false)).toEqual([false, true, false]);
    expect(stored[0].reason).toBe('Pricing.');
    // The considered list itself is left as it was.
    expect(considered.some((p) => p.chosen)).toBe(false);
  });
});
