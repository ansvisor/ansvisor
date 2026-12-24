import { describe, expect, it } from 'vitest';
import * as cheerio from 'cheerio';
import {
  altText,
  articleAttribution,
  breadcrumbStructuredData,
  embeddedMainContent,
  faqSchema,
  jsonLdRelevance,
  jsonLdValidity,
  organizationSameAs,
  productStructuredData,
  questionHeadings,
  titleTag,
  visibleFacts,
} from './structure.js';

/** Structured data as the audit reads it: a @graph's nodes in its wrapper's context. */

const page = (json) => ({
  $: cheerio.load(
    `<html><head><script type="application/ld+json">${JSON.stringify(json)}</script></head><body></body></html>`,
  ),
});

/** One @graph, the context on the wrapper alone, as WordPress's SEO plugins write it. */
const GRAPH = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'WebPage', '@id': 'https://acme.example/#webpage', name: 'Pricing' },
    { '@type': 'Organization', '@id': 'https://acme.example/#org', name: 'Acme' },
  ],
};

describe('json-ld-validity', () => {
  it('passes one @graph whose context is on the wrapper alone', () => {
    expect(jsonLdValidity.evaluate(page(GRAPH))).toMatchObject({
      status: 'pass',
      evidence: { wellFormedNodes: 2 },
    });
  });

  it('keeps a node’s own context, and fails a @graph with none anywhere', () => {
    const own = {
      '@context': 'https://example.org/vocab',
      '@graph': [{ '@context': 'https://schema.org', '@type': 'Product', name: 'Boot' }],
    };
    expect(jsonLdValidity.evaluate(page(own)).status).toBe('pass');
    const none = { '@graph': GRAPH['@graph'] };
    expect(jsonLdValidity.evaluate(page(none)).status).toBe('fail');
  });

  it('reads a large shared context once, not once per node', () => {
    // About 500 KB: a wrapper context of ~250 KB and thousands of tiny nodes.
    const vocab = {};
    for (let i = 0; i < 7_300; i++) vocab[`t${i}`] = `https://schema.org/T${i}`;
    const nodes = [];
    for (let i = 0; i < 9_500; i++) nodes.push({ '@type': 'Thing', n: i });
    const big = { '@context': ['https://schema.org', vocab], '@graph': nodes };
    const started = Date.now();
    expect(jsonLdValidity.evaluate(page(big)).status).toBe('pass');
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

describe('json-ld-relevance', () => {
  it('reads the types inside a @graph', () => {
    expect(jsonLdRelevance.evaluate(page(GRAPH)).status).not.toBe('fail');
  });
});

describe('faq-schema', () => {
  const qa = (n) =>
    Array.from({ length: n }, (_, i) => ({
      '@type': 'Question',
      name: `Question ${i + 1}?`,
      acceptedAnswer: { '@type': 'Answer', text: 'An answer.' },
    }));

  it('finds a FAQPage set as a WebPage’s mainEntity in a @graph (ansvisor.com, 2026-11-19)', () => {
    const result = faqSchema.evaluate(
      page({
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'WebPage',
            name: 'Ansvisor vs Profound',
            mainEntity: { '@type': 'FAQPage', mainEntity: qa(7) },
          },
        ],
      }),
    );
    expect(result).toMatchObject({ status: 'pass', evidence: { faqPage: true, questionCount: 7 } });
  });

  it('still finds one at the top, and fails without one', () => {
    expect(faqSchema.evaluate(page({ '@type': 'FAQPage', mainEntity: qa(3) })).status).toBe('pass');
    expect(faqSchema.evaluate(page({ '@type': 'WebPage', name: 'x' })).status).toBe('fail');
  });
});

describe('alt-text', () => {
  const imgs = (html) => ({ $: cheerio.load(`<html><body>${html}</body></html>`) });
  const many = (n, attrs) => Array.from({ length: n }, () => `<img src="x.png" ${attrs}>`).join('');

  it('leaves decorative images (alt="") out of the ratio, as its fix asks', () => {
    // ansvisor.com's home (2026-11-19): 73 described, 53 decorative on purpose.
    const result = altText.evaluate(imgs(many(73, 'alt="A chart"') + many(53, 'alt=""')));
    expect(result).toMatchObject({
      status: 'pass',
      score: 1,
      evidence: { images: 126, decorative: 53, withAlt: 73, ratio: 1 },
    });
  });

  it('counts a missing alt as a miss, and reads role and aria-hidden as decorative', () => {
    const result = altText.evaluate(
      imgs(
        many(3, 'alt="Team photo"') +
          many(2, '') +
          '<img src="a.png" role="presentation"><img src="b.png" aria-hidden="true">',
      ),
    );
    expect(result).toMatchObject({
      status: 'warn',
      score: 0.6,
      evidence: { images: 7, decorative: 2, withAlt: 3 },
    });
  });

  it('has nothing to judge when every image is decorative, or there are none', () => {
    expect(altText.evaluate(imgs(many(4, 'alt=""'))).status).toBe('na');
    expect(altText.evaluate(imgs('<p>No images</p>')).status).toBe('na');
  });
});

describe('product-structured-data', () => {
  it('returns na when a page has no Product or ProductGroup markup', () => {
    expect(productStructuredData.evaluate(page(GRAPH))).toMatchObject({
      status: 'na',
      score: null,
      evidence: { productCount: 0 },
    });
  });

  it('passes a complete Product with valid AggregateRating and review', () => {
    const result = productStructuredData.evaluate(
      page({
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: 'Trail Boot',
        image: ['https://acme.example/boot.jpg'],
        description: 'Waterproof hiking boot.',
        brand: { '@type': 'Brand', name: 'Acme' },
        sku: 'TB-001',
        offers: {
          '@type': 'Offer',
          price: '129.00',
          priceCurrency: 'USD',
          availability: 'https://schema.org/InStock',
        },
        aggregateRating: {
          '@type': 'AggregateRating',
          ratingValue: 4.7,
          reviewCount: 42,
        },
        review: [
          {
            '@type': 'Review',
            reviewRating: { '@type': 'Rating', ratingValue: 5 },
            reviewBody: 'Great traction.',
          },
        ],
      }),
    );
    expect(result).toMatchObject({
      status: 'pass',
      score: 1,
      evidence: { productCount: 1, missing: [], invalidFields: [] },
    });
  });

  it('handles @graph Product with missing fields and reports them in recommendation', () => {
    const result = productStructuredData.evaluate(
      page({
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'Product',
            name: 'Trail Boot',
            image: 'https://acme.example/boot.jpg',
            description: 'Waterproof hiking boot.',
            brand: 'Acme',
            offers: { '@type': 'Offer', price: 129 },
          },
        ],
      }),
    );
    expect(result.status).toBe('warn');
    expect(result.evidence.missing).toEqual([
      'identifier',
      'offers.priceCurrency',
      'offers.availability',
    ]);
    expect(result.evidence.recommendation).toContain('identifier');
  });

  it('handles AggregateOffer and multiple offers', () => {
    const agg = productStructuredData.evaluate(
      page({
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: 'Jacket',
        image: 'https://acme.example/jacket.jpg',
        description: 'Warm shell.',
        brand: { '@type': 'Brand', name: 'Acme' },
        gtin13: '0012345678905',
        offers: {
          '@type': 'AggregateOffer',
          lowPrice: '99.00',
          highPrice: '149.00',
          priceCurrency: 'USD',
          availability: 'https://schema.org/InStock',
        },
      }),
    );
    expect(agg.status).toBe('pass');

    const multi = productStructuredData.evaluate(
      page({
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: 'Jacket',
        image: 'https://acme.example/jacket.jpg',
        description: 'Warm shell.',
        brand: 'Acme',
        mpn: 'JK-99',
        offers: [
          { '@type': 'Offer', price: 99, priceCurrency: 'USD' },
          {
            '@type': 'Offer',
            price: 109,
            priceCurrency: 'USD',
            availability: 'https://schema.org/InStock',
          },
        ],
      }),
    );
    expect(multi.status).toBe('pass');
  });

  it('handles ProductGroup with variants and flags invalid rating/review', () => {
    const group = productStructuredData.evaluate(
      page({
        '@context': 'https://schema.org',
        '@type': 'ProductGroup',
        name: 'Merino Tee',
        description: 'Soft tee.',
        brand: { '@type': 'Brand', name: 'Acme' },
        hasVariant: [
          {
            '@type': 'Product',
            sku: 'TEE-S',
            image: 'https://acme.example/tee-s.jpg',
            offers: {
              '@type': 'Offer',
              price: '45.00',
              priceCurrency: 'USD',
              availability: 'https://schema.org/InStock',
            },
          },
        ],
        aggregateRating: { '@type': 'AggregateRating', ratingValue: 'bad', reviewCount: 0 },
        review: [{ '@type': 'Review' }],
      }),
    );
    expect(group.status).toBe('warn');
    expect(group.evidence.productCount).toBe(1);
    expect(group.evidence.missing).toEqual([]);
    expect(group.evidence.invalidFields).toEqual(['aggregateRating', 'review']);
  });
});

describe('breadcrumb-structured-data', () => {
  const PAGE_URL = 'https://acme.example/shoes/trail-boot';
  const crumb = (position, name, item) => ({ '@type': 'ListItem', position, name, item });
  const TRAIL = [
    crumb(1, 'Home', 'https://acme.example/'),
    crumb(2, 'Shoes', 'https://acme.example/shoes'),
    crumb(3, 'Trail Boot'),
  ];
  const list = (itemListElement) => ({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement,
  });
  const check = (json, url = PAGE_URL) => breadcrumbStructuredData.evaluate({ ...page(json), url });

  it('passes a trail whose last item leaves out its URL', () => {
    expect(check(list(TRAIL))).toEqual({
      status: 'pass',
      score: 1,
      evidence: { breadcrumbLists: 1, items: 3 },
    });
  });

  it('returns na with no breadcrumb markup, and on the home page whatever its trail', () => {
    expect(check(GRAPH)).toMatchObject({ status: 'na', score: null });
    const lone = list([crumb(1, 'Home', 'https://acme.example/')]);
    for (const home of ['https://acme.example', 'https://acme.example/?ref=x']) {
      expect(check(lone, home)).toMatchObject({ status: 'na', score: null });
    }
  });

  it('reads a trail in a @graph or nested in a page, with items given as objects', () => {
    const trail = {
      '@type': 'BreadcrumbList',
      itemListElement: [
        crumb('1', 'Home', { '@id': 'https://acme.example/' }),
        {
          '@type': 'ListItem',
          position: '2',
          item: { '@type': 'WebPage', '@id': 'https://www.acme.example/shoes', name: 'Shoes' },
        },
      ],
    };
    const context = 'https://schema.org';
    expect(check({ '@context': context, '@graph': [...GRAPH['@graph'], trail] }).status).toBe(
      'pass',
    );
    expect(check({ '@context': context, '@type': 'WebPage', breadcrumb: trail }).status).toBe(
      'pass',
    );
  });

  it.each([
    ['a gap in the order', 1, crumb(3, 'Shoes', 'https://acme.example/shoes'), 'has position 3'],
    ['a relative URL', 1, crumb(2, 'Shoes', '/shoes'), 'is not an absolute URL'],
    ['a relative @id', 1, crumb(2, 'Shoes', { '@id': '/shoes' }), 'is not an absolute URL'],
    ['another site', 1, crumb(2, 'Shoes', 'https://other.example/'), 'links to another host'],
    ['a last item elsewhere', 2, crumb(3, 'Boot', 'https://other.example/'), 'another host'],
  ])('warns on %s', (_, index, bad, reason) => {
    const result = check(list(TRAIL.with(index, bad)));
    expect(result).toMatchObject({ status: 'warn', score: 0.5 });
    expect(result.evidence.reason).toContain(`item ${index + 1} `);
    expect(result.evidence.reason).toContain(reason);
  });

  it.each([
    ['no items', undefined, 'fewer than two ListItems'],
    ['one item', TRAIL[0], 'fewer than two ListItems'],
    ['entries that are not ListItems', ['Home', null, { name: 'Shoes' }], 'fewer than two'],
    ['a missing name', TRAIL.with(1, crumb(2, ' ', PAGE_URL)), 'item 2 has no name'],
    [
      'a missing position',
      TRAIL.with(1, crumb(undefined, 'Shoes', PAGE_URL)),
      'item 2 has no position',
    ],
    ['a middle item with no URL', TRAIL.with(1, crumb(2, 'Shoes')), 'item 2 has no item URL'],
    ['a null item', TRAIL.with(1, crumb(2, 'Shoes', null)), 'item 2 has no item URL'],
  ])('fails on %s', (_, items, reason) => {
    const result = check(list(items));
    expect(result).toMatchObject({ status: 'fail', score: 0 });
    expect(result.evidence.reason).toContain(reason);
  });

  it('counts the best of several trails', () => {
    expect(check([list([TRAIL[0]]), list(TRAIL)])).toMatchObject({
      status: 'pass',
      evidence: { breadcrumbLists: 2, items: 3 },
    });
  });
});

describe('title-tag', () => {
  const htmlCtx = (head, body = '') => ({
    $: cheerio.load(`<html><head>${head}</head><body>${body}</body></html>`),
  });

  it('passes a single non-empty <title> between 15 and 65 characters', () => {
    const title = 'Trail Running Shoes for Wet Weather';
    expect(titleTag.evaluate(htmlCtx(`<title>${title}</title>`))).toEqual({
      status: 'pass',
      score: 1,
      evidence: { count: 1, length: title.length, title },
    });
  });

  it('passes at the 15 and 65 character boundaries', () => {
    const min = 'A'.repeat(15);
    const max = 'B'.repeat(65);
    expect(titleTag.evaluate(htmlCtx(`<title>${min}</title>`)).status).toBe('pass');
    expect(titleTag.evaluate(htmlCtx(`<title>${max}</title>`)).status).toBe('pass');
  });

  it('collapses whitespace before measuring length', () => {
    const result = titleTag.evaluate(htmlCtx('<title>  Trail   Boot\n\tSizing   Guide  </title>'));
    expect(result).toEqual({
      status: 'pass',
      score: 1,
      evidence: { count: 1, length: 23, title: 'Trail Boot Sizing Guide' },
    });
  });

  it('ignores <title> inside inline <svg>', () => {
    const withValidHead = titleTag.evaluate(
      htmlCtx(
        '<title>Pricing and Plans Overview</title><svg><title>Icon</title></svg>',
        '<svg><title>Logo Graphic</title></svg>',
      ),
    );
    expect(withValidHead).toEqual({
      status: 'pass',
      score: 1,
      evidence: { count: 1, length: 26, title: 'Pricing and Plans Overview' },
    });

    const onlySvg = titleTag.evaluate(htmlCtx('', '<svg><title>Logo Graphic</title></svg>'));
    expect(onlySvg).toMatchObject({
      status: 'fail',
      score: 0,
      evidence: { count: 0, length: 0, title: '' },
    });
  });

  it('fails when <title> is missing or empty', () => {
    expect(titleTag.evaluate(htmlCtx(''))).toMatchObject({
      status: 'fail',
      score: 0,
      evidence: { count: 0, length: 0, title: '' },
    });
    expect(titleTag.evaluate(htmlCtx('<title>   \n\t  </title>'))).toMatchObject({
      status: 'fail',
      score: 0,
      evidence: { count: 1, length: 0, title: '' },
    });
  });

  it('warns when <title> is too short (<15) or too long (>65)', () => {
    const short = titleTag.evaluate(htmlCtx('<title>Short Title</title>'));
    expect(short).toMatchObject({
      status: 'warn',
      score: 0.5,
      evidence: { count: 1, length: 11, title: 'Short Title' },
    });
    expect(short.evidence.reason).toContain('too short');

    const longTitle = 'A'.repeat(66);
    const long = titleTag.evaluate(htmlCtx(`<title>${longTitle}</title>`));
    expect(long).toMatchObject({
      status: 'warn',
      score: 0.5,
      evidence: { count: 1, length: 66, title: longTitle },
    });
    expect(long.evidence.reason).toContain('too long');
  });

  it('warns when there is more than one <title> in <head>', () => {
    const result = titleTag.evaluate(
      htmlCtx('<title>Primary Page Title Here</title><title>Duplicate Page Title</title>'),
    );
    expect(result).toMatchObject({
      status: 'warn',
      score: 0.5,
      evidence: { count: 2, length: 23, title: 'Primary Page Title Here' },
    });
    expect(result.evidence.reason).toContain('2 <title> tags found');
  });

  it('warns when the title is only the site name from og:site_name or Organization JSON-LD', () => {
    const ogMatch = titleTag.evaluate(
      htmlCtx(
        '<title>Acme Running Gear</title><meta property="og:site_name" content="acme running gear">',
      ),
    );
    expect(ogMatch).toMatchObject({
      status: 'warn',
      score: 0.5,
      evidence: { count: 1, length: 17, title: 'Acme Running Gear' },
    });
    expect(ogMatch.evidence.reason).toContain('site name');

    const ldJson = JSON.stringify({
      '@context': 'https://schema.org',
      '@graph': [{ '@type': 'Organization', name: 'Acme Outdoor Labs' }],
    });
    const orgMatch = titleTag.evaluate(
      htmlCtx(
        `<title>Acme  Outdoor Labs</title><script type="application/ld+json">${ldJson}</script>`,
      ),
    );
    expect(orgMatch).toMatchObject({
      status: 'warn',
      score: 0.5,
      evidence: { count: 1, length: 17, title: 'Acme Outdoor Labs' },
    });
    expect(orgMatch.evidence.reason).toContain('site name');
  });
});

describe('question-headings', () => {
  const audit = (headings, { lang = 'en', h1 = 'What is a CRM?', extra = '' } = {}) => {
    const body = headings.map(([tag, text]) => `<${tag}>${text}</${tag}><p>Text.</p>`).join('');
    const html = `<html lang="${lang}"><body><nav><h2>How do I log in?</h2><h2>What is new?</h2></nav>
      <main><h1>${h1}</h1>${body}</main><footer><h2>Why us?</h2></footer>${extra}</body></html>`;
    const $ = cheerio.load(html);
    return questionHeadings.evaluate({ $, text: $('body').text() });
  };

  it('passes with two question headings among H2s and H3s', () => {
    expect(
      audit([
        ['h2', 'Pricing'],
        ['h3', 'How do I pay?'],
        ['h2', 'Features'],
        ['h2', 'Can I cancel anytime'],
      ]),
    ).toMatchObject({
      status: 'pass',
      score: 1,
      evidence: {
        headings: 4,
        questionHeadings: 2,
        examples: ['How do I pay?', 'Can I cancel anytime'],
      },
    });
  });

  it('warns with one question heading or none, and never counts the H1, menus or footer', () => {
    const one = [
      ['h2', 'Pricing'],
      ['h2', 'Features'],
      ['h2', 'How to start'],
    ];
    expect(audit(one)).toMatchObject({
      status: 'warn',
      score: 0.5,
      evidence: { questionHeadings: 1 },
    });
    expect(
      audit([
        ['h2', 'Pricing'],
        ['h2', 'Features'],
        ['h2', 'Support'],
      ]),
    ).toMatchObject({ status: 'warn', evidence: { questionHeadings: 0 } });
  });

  it('reads Turkish question words and particles', () => {
    const result = audit(
      [
        ['h2', 'CRM nedir'],
        ['h2', 'Ücretsiz deneme var mı'],
        ['h2', 'Fiyatlar'],
      ],
      { lang: 'tr' },
    );
    expect(result).toMatchObject({
      status: 'pass',
      evidence: { questionHeadings: 2, language: 'tr' },
    });
  });

  it('counts only a question mark in a language without patterns', () => {
    const result = audit(
      [
        ['h2', 'Wie funktioniert das'],
        ['h2', 'Was kostet es?'],
        ['h2', 'Preise'],
      ],
      { lang: 'de' },
    );
    expect(result).toMatchObject({ status: 'warn', evidence: { questionHeadings: 1 } });
  });

  it('is n/a with fewer than three H2s, and never fails', () => {
    expect(
      audit([
        ['h2', 'How?'],
        ['h3', 'Why?'],
      ]),
    ).toMatchObject({ status: 'na', score: null, evidence: { h2Count: 1 } });
  });
});

describe('visible-facts', () => {
  const audit = (graph, body, lang = 'en') => {
    const html = `<html lang="${lang}"><head><script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@graph': graph,
    })}</script></head><body>${body}</body></html>`;
    const $ = cheerio.load(html);
    return visibleFacts.evaluate({ $, text: $('body').text() });
  };
  const ARTICLE = {
    '@type': 'BlogPosting',
    datePublished: '2026-12-03T09:00:00+03:00',
    author: [{ '@type': 'Person', name: 'Ada Lovelace' }],
    publisher: { '@type': 'Organization', name: 'Acme Inc.' },
  };
  const PRODUCT = {
    '@type': 'Product',
    name: 'Trail shoe',
    offers: [{ '@type': 'Offer', price: '1299.00', availability: 'https://schema.org/InStock' }],
    aggregateRating: { ratingValue: 4.63, reviewCount: 12 },
  };

  it('passes when every fact in the markup is on the page', () => {
    const result = audit(
      [ARTICLE],
      '<p>By<b>Ada Lovelace</b></p><p>3 December 2026</p><footer>© Acme</footer>',
    );
    expect(result).toMatchObject({
      status: 'pass',
      score: 1,
      evidence: {
        facts: [
          { fact: 'date', value: '2026-12-03', found: true },
          { fact: 'author', value: 'Ada Lovelace', found: true },
          { fact: 'organization', value: 'Acme Inc.', found: true },
        ],
      },
    });
  });

  it('matches prices, ratings and availability however a Turkish page writes them', () => {
    const body =
      '<h1>Trail shoe</h1><p>1.299,00 TL</p><span>★ 4,6</span><button>Sepete ekle</button>';
    expect(audit([PRODUCT], body, 'tr')).toMatchObject({ status: 'pass' });
  });

  it('warns with one fact missing, and names it', () => {
    const result = audit([ARTICLE], '<p>Ada Lovelace · Updated 4 Dec 2026</p>');
    expect(result).toMatchObject({
      status: 'warn',
      score: 0.5,
      evidence: { reason: 'The organization Acme Inc. is in the markup but not on the page.' },
    });
  });

  it('fails when the price is missing, or two facts are', () => {
    const noPrice = audit([PRODUCT], '<h1>Trail shoe</h1><p>4.6 stars · In stock</p>');
    expect(noPrice).toMatchObject({
      status: 'fail',
      score: 0,
      evidence: { reason: 'The price 1299.00 is in the markup but not on the page.' },
    });
    expect(audit([ARTICLE], '<p>Acme</p>')).toMatchObject({ status: 'fail' });
  });

  it('reads nested nodes, offers as one object, and an aggregate offer', () => {
    const page = {
      '@type': 'ItemPage',
      mainEntity: {
        '@type': 'Product',
        offers: { '@type': 'AggregateOffer', lowPrice: 49.9, highPrice: 59.9 },
      },
    };
    expect(audit([page], '<p>From $49.90</p>')).toMatchObject({
      status: 'pass',
      evidence: { facts: [{ fact: 'price', value: '49.9', found: true }] },
    });
    expect(audit([page], '<p>Call us</p>')).toMatchObject({ status: 'fail' });
  });

  it('is n/a without JSON-LD or without any of these facts', () => {
    const $ = cheerio.load('<html><body><p>Hello</p></body></html>');
    expect(visibleFacts.evaluate({ $, text: 'Hello' })).toMatchObject({
      status: 'na',
      score: null,
    });
    expect(audit([{ '@type': 'WebSite', url: 'https://acme.example' }], '<p>Hi</p>')).toMatchObject(
      {
        status: 'na',
      },
    );
  });
});

describe('embedded-main-content', () => {
  const prose = (n) => `<p>${'Plain words in the main text. '.repeat(n)}</p>`;
  const audit = (main, outside = '') => {
    const html = `<html><body><header><canvas id="logo"></canvas></header>${outside}<main><h1>Pricing calculator</h1>${main}</main>
      <footer><iframe src="https://maps.example/embed"></iframe></footer></body></html>`;
    return embeddedMainContent.evaluate({
      html,
      $: cheerio.load(html),
      url: 'https://example.com/tool',
      text: '',
    });
  };

  it('passes full main text, video players and embeds outside the main area', () => {
    expect(
      audit(
        prose(40) +
          '<iframe src="https://www.youtube.com/embed/abc"></iframe><iframe src="https://player.vimeo.com/video/1"></iframe>',
        '<aside><canvas></canvas></aside>',
      ),
    ).toMatchObject({ status: 'pass', score: 1, evidence: { elements: [] } });
  });

  it('passes an embed with a text alternative beside it, and leaves hidden frames out', () => {
    const main =
      prose(40) +
      '<figure><iframe src="https://calc.example/widget"></iframe><figcaption>Monthly cost for ten seats on each plan</figcaption></figure>' +
      '<div><canvas id="chart"></canvas></div><table><tr><td>Plan</td><td>Price</td></tr></table>' +
      '<iframe src="https://tags.example/ns" width="0" height="0" style="display:none"></iframe>';
    expect(audit(main)).toMatchObject({ status: 'pass' });
  });

  it('warns about one embed or chart image with no text alternative, and names it', () => {
    expect(audit(prose(40) + '<iframe src="https://calc.example/widget"></iframe>')).toMatchObject({
      status: 'warn',
      score: 0.5,
      evidence: { elements: [{ tag: 'iframe', src: 'https://calc.example/widget' }] },
    });
    expect(audit(prose(40) + '<img src="/img/pricing-table.png" alt="Pricing">')).toMatchObject({
      status: 'warn',
      evidence: { elements: [{ tag: 'img', src: '/img/pricing-table.png' }] },
    });
    expect(audit(prose(40) + '<img src="/img/team.jpg" alt="Team">').status).toBe('pass');
  });

  it('fails when the main content is mostly embedded or a PDF', () => {
    expect(audit('<p>Use the calculator below.</p><canvas></canvas>')).toMatchObject({
      status: 'fail',
      score: 0,
      evidence: { elements: [{ tag: 'canvas' }] },
    });
    expect(
      audit(
        '<p>Our 2026 report is out.</p><a href="/files/report-2026.pdf">Download the report</a>',
      ),
    ).toMatchObject({
      status: 'fail',
      evidence: { elements: [{ tag: 'a', src: '/files/report-2026.pdf' }] },
    });
    expect(audit(prose(40) + '<a href="/files/specs.pdf">Specs (PDF)</a>').status).toBe('pass');
  });
});

describe('organization-same-as', () => {
  const audit = (json, url = 'https://acme.example/') =>
    organizationSameAs.evaluate({ ...page(json), url });

  it('passes with links on two or more other hosts, read from a @graph', () => {
    const result = audit({
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'WebSite', name: 'Acme' },
        {
          '@type': 'Organization',
          name: 'Acme',
          sameAs: [
            'https://www.linkedin.com/company/acme',
            'https://www.wikidata.org/wiki/Q1',
            'https://www.linkedin.com/company/acme-jobs',
          ],
        },
      ],
    });
    expect(result).toMatchObject({
      status: 'pass',
      score: 1,
      evidence: { organizations: 1, hosts: ['linkedin.com', 'wikidata.org'] },
    });
    expect(result.evidence.reason).toBeUndefined();
    expect(result.evidence.missingProfiles).not.toContain('LinkedIn');
  });

  it('reads a subtype, an array @type and a single string sameAs, and warns on one host', () => {
    const result = audit({
      '@context': 'https://schema.org',
      '@type': ['OnlineStore', 'Thing'],
      name: 'Acme',
      sameAs: 'https://instagram.com/acme',
    });
    expect(result).toMatchObject({
      status: 'warn',
      score: 0.5,
      evidence: { hosts: ['instagram.com'] },
    });
    expect(result.evidence.reason).toMatch(/one other site only \(instagram\.com\)/);
    expect(result.evidence.reason).toMatch(/Wikidata, Wikipedia, LinkedIn, Crunchbase/);
  });

  it('fails an Organization without valid sameAs: http, relative, own-site and junk links do not count', () => {
    const result = audit({
      '@context': 'https://schema.org',
      '@type': 'Corporation',
      name: 'Acme',
      sameAs: [
        'http://twitter.com/acme',
        '/about',
        'https://www.acme.example/about',
        'not a url',
        42,
        '',
      ],
    });
    expect(result).toMatchObject({ status: 'fail', score: 0, evidence: { hosts: [] } });
    expect(result.evidence.reason).toMatch(/no sameAs link/);
  });

  it('counts the best of several Organizations, and never one nested as a publisher', () => {
    const result = audit([
      {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: 'News',
        publisher: { '@type': 'Organization', name: 'Acme' },
      },
      { '@context': 'https://schema.org', '@type': 'Organization', name: 'Acme' },
      {
        '@context': 'https://schema.org',
        '@type': 'LocalBusiness',
        name: 'Acme Store',
        sameAs: ['https://x.com/acme', 'https://facebook.com/acme'],
      },
    ]);
    expect(result).toMatchObject({
      status: 'pass',
      evidence: { organizations: 2, hosts: ['x.com', 'facebook.com'] },
    });
    expect(
      audit({
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        publisher: { '@type': 'Organization', name: 'Acme' },
      }),
    ).toMatchObject({ status: 'na' });
  });

  it('is n/a without an Organization node, and with no JSON-LD at all', () => {
    expect(audit({ '@context': 'https://schema.org', '@type': 'WebPage' })).toMatchObject({
      status: 'na',
      score: null,
      evidence: { organizations: 0 },
    });
    const $ = cheerio.load('<html><body><p>Hi</p></body></html>');
    expect(organizationSameAs.evaluate({ $, url: 'https://acme.example/' })).toMatchObject({
      status: 'na',
    });
  });
});

describe('article-attribution', () => {
  const audit = (json) => articleAttribution.evaluate(page(json));
  const ORG = { '@type': 'Organization', name: 'Acme', logo: 'https://acme.example/logo.png' };
  const article = (fields) => ({
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    ...fields,
  });

  it('passes with a headline, an image and a publisher with a logo', () => {
    expect(
      audit(
        article({ headline: 'How to brew', image: 'https://acme.example/a.jpg', publisher: ORG }),
      ),
    ).toEqual({
      status: 'pass',
      score: 1,
      evidence: {
        articles: 1,
        present: ['headline', 'image', 'publisher'],
        publisherLogo: true,
        headlineLength: 11,
      },
    });
  });

  it('passes without a logo, at a lower score, and says so', () => {
    const result = audit(
      article({
        headline: 'How to brew',
        image: [{ '@type': 'ImageObject', url: 'https://acme.example/a.jpg' }],
        publisher: { '@type': 'Organization', name: 'Acme' },
      }),
    );
    expect(result).toMatchObject({
      status: 'pass',
      score: 0.9,
      evidence: { publisherLogo: false },
    });
    expect(result.evidence.reason).toBe('Article markup: the publisher has no logo.');
  });

  it('resolves a publisher and image given by @id in a @graph, as Yoast writes them', () => {
    const result = audit({
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'Article',
          headline: 'News',
          image: { '@id': 'https://acme.example/#img' },
          publisher: { '@id': 'https://acme.example/#org' },
        },
        {
          '@type': 'Organization',
          '@id': 'https://acme.example/#org',
          name: 'Acme',
          logo: { '@id': 'https://acme.example/#logo' },
        },
        {
          '@type': 'ImageObject',
          '@id': 'https://acme.example/#img',
          url: 'https://acme.example/a.jpg',
        },
        {
          '@type': 'ImageObject',
          '@id': 'https://acme.example/#logo',
          url: 'https://acme.example/logo.png',
        },
      ],
    });
    expect(result).toMatchObject({ status: 'pass', score: 1 });
  });

  it('warns with two of the three, naming what is missing or too long', () => {
    const long = audit(
      article({
        '@type': 'NewsArticle',
        headline: 'x'.repeat(111),
        image: 'https://acme.example/a.jpg',
        publisher: ORG,
      }),
    );
    expect(long).toMatchObject({
      status: 'warn',
      score: 0.7,
      evidence: { present: ['image', 'publisher'] },
    });
    expect(long.evidence.reason).toMatch(/the headline is 111 characters \(at most 110\)/);

    const person = audit(
      article({
        headline: 'How to brew',
        image: 'https://acme.example/a.jpg',
        publisher: { '@type': 'Person', name: 'Jane' },
      }),
    );
    expect(person).toMatchObject({ status: 'warn', score: 0.6 });
    expect(person.evidence.reason).toMatch(/a publisher that is not an Organization/);
  });

  it('fails with one or none, and never reports dates or the author', () => {
    const result = audit(
      article({ '@type': 'TechArticle', headline: 'Guide', author: { '@type': 'Person' } }),
    );
    expect(result).toMatchObject({
      status: 'fail',
      score: 0.3,
      evidence: { present: ['headline'] },
    });
    expect(result.evidence.reason).toBe('Article markup: no image; no publisher.');
    expect(JSON.stringify(result)).not.toMatch(/date|author/i);
  });

  it('reads an article nested as a WebPage mainEntity, and counts the best of several', () => {
    const result = audit({
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      mainEntity: {
        '@type': 'Article',
        headline: 'A',
        image: 'https://acme.example/a.jpg',
        publisher: ORG,
      },
      hasPart: { '@type': 'Article' },
    });
    expect(result).toMatchObject({ status: 'pass', evidence: { articles: 2 } });
  });

  it('is n/a without article markup', () => {
    expect(audit({ '@context': 'https://schema.org', '@type': 'Product', name: 'Mug' })).toEqual({
      status: 'na',
      score: null,
      evidence: { articles: 0 },
    });
  });
});
