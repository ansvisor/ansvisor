import { describe, expect, it } from 'vitest';
import * as cheerio from 'cheerio';
import {
  episodePage,
  productDescriptionOpening,
  promotionalTone,
  sectionAnswers,
  sectionLength,
} from './content.js';
import { auditContextOf } from '../context.js';

/**
 * #1279: on a product page, the description's first 40 words or 250
 * characters name the product type and two key attributes; other pages
 * don't count.
 */

const page = (head, body = '') => ({
  $: cheerio.load(`<html><head>${head}</head><body>${body}</body></html>`),
});

const productLd = (product) =>
  `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Product',
    ...product,
  })}</script>`;

describe('productDescriptionOpening', () => {
  it('passes a product page whose description opens with the type and attributes', () => {
    const result = productDescriptionOpening.evaluate(
      page(
        productLd({
          name: 'Acme Ridge Men’s Trail Running Shoe',
          brand: { '@type': 'Brand', name: 'Acme' },
          description:
            'Men’s trail running shoe, 268 g, 6 mm drop, with a grippy outsole for wet rock and mud.',
        }),
      ),
    );
    expect(result.status).toBe('pass');
    expect(result.score).toBe(1);
    expect(result.evidence.attributes).toEqual(expect.arrayContaining(['268 g', '6 mm']));
    expect(result.evidence.reason).toContain('Product type named there: yes');
  });

  it('fails a brand-story opening, and says where the opening ends', () => {
    const description =
      'Since 1987, our family has crafted every pair by hand in a small workshop at the foot of the Alps. ' +
      'We believe the mountains belong to everyone, and every step you take carries a little of our story. ' +
      'This men’s trail running shoe weighs 268 g and has a 6 mm drop.';
    const result = productDescriptionOpening.evaluate(
      page(productLd({ name: 'Acme Men’s Trail Running Shoe', brand: 'Acme', description })),
    );
    expect(result.status).toBe('fail');
    expect(result.score).toBe(0);
    expect(result.evidence.cut).toBeLessThan(description.indexOf('trail running shoe'));
    expect(result.evidence.reason).toContain('Product type named there: no');
    expect(result.evidence.reason).toContain('Key attributes there: none');
  });

  it('warns when the opening names the type but only one attribute', () => {
    const result = productDescriptionOpening.evaluate(
      page(
        productLd({
          name: 'Summit Daypack Backpack',
          brand: 'Summit',
          description: 'A lightweight backpack for every adventure, made by people who care.',
        }),
      ),
    );
    expect(result.status).toBe('warn');
    expect(result.score).toBe(0.5);
  });

  it('reads the microdata description when the schema has none', () => {
    const result = productDescriptionOpening.evaluate(
      page(
        productLd({ name: 'Northwind Crew Neck T-Shirt', brand: 'Northwind' }),
        '<div itemprop="description"><p>Slim fit organic cotton crew neck t-shirt.</p></div>',
      ),
    );
    expect(result.status).toBe('pass');
  });

  it('is n/a on a page with no Product structured data, or no description', () => {
    expect(productDescriptionOpening.evaluate(page('<title>Blog</title>')).status).toBe('na');
    expect(
      productDescriptionOpening.evaluate(page(productLd({ name: 'Acme Trail Shoe' }))).status,
    ).toBe('na');
  });
});

describe('sectionLength', () => {
  const paragraph = (n) => `<p>${'word '.repeat(n)}</p>`;
  const audit = (sections, lang = 'en') => {
    const content = sections
      .map((section, i) => {
        const tag = i % 2 ? 'h3' : 'h2';
        return `<${tag}>Topic ${i + 1}</${tag}>${typeof section === 'number' ? paragraph(section) : section}`;
      })
      .join('');
    const html = `<html lang="${lang}"><body><nav><h2>Outside</h2></nav>
      <main><article><h1>Guide</h1>${paragraph(90)}${content}</article></main></body></html>`;
    return sectionLength.evaluate({
      html,
      $: cheerio.load(html),
      url: 'https://example.com/',
      text: '',
    });
  };

  it('counts H2 and H3 bodies without the lead or heading words, including both bounds', () => {
    expect(audit([49, 50, 400, 401])).toMatchObject({
      status: 'warn',
      score: 0.5,
      evidence: {
        sections: 4,
        inRange: 2,
        shortest: { heading: 'Topic 1', words: 49 },
        longest: { heading: 'Topic 4', words: 401 },
      },
    });
  });

  it.each([
    [7, 'pass', 1],
    [6, 'warn', 0.5],
    [4, 'warn', 0.5],
    [3, 'fail', 0],
  ])('scores %i of ten sections without rounding', (good, status, score) => {
    expect(audit(Array.from({ length: 10 }, (_, i) => (i < good ? 80 + i : 21 + i)))).toMatchObject(
      { status, score },
    );
  });

  it('allows long lists and tables only in the section that contains them', () => {
    const result = audit([
      paragraph(402) + '<ul><li>one two</li></ul>',
      paragraph(403) + '<table><tr><td>value</td></tr></table>',
      404,
      '<ol><li>short</li></ol>',
    ]);
    expect(result).toMatchObject({ status: 'warn', evidence: { sections: 4, inRange: 2 } });
  });

  it('keeps empty sections and counts unbroken words consistently with readability', () => {
    expect(audit(['', `<p>${'co-operate '.repeat(49)}</p>`, 80])).toMatchObject({
      status: 'fail',
      evidence: { inRange: 1, shortest: { heading: 'Topic 1', words: 0 } },
    });
  });

  it('leaves short pages and languages without word spacing unscored', () => {
    for (const page of [audit([70, 81]), audit([65, 70, 80], 'zh-CN')]) {
      expect(page).toMatchObject({ status: 'na', score: null });
    }
  });
});

describe('sectionAnswers', () => {
  const answer =
    'A CRM keeps every customer conversation in one place so the team can follow up on time.';
  const long = `<p>${'This opening paragraph runs on with background before it ever gets to the point. '.repeat(6)}</p>`;
  const audit = (sections, { lang = 'en', wrap = false } = {}) => {
    const content = sections
      .map(([heading, body], i) => {
        const tag = i % 2 ? 'h3' : 'h2';
        const part = `<${tag}>${heading}</${tag}>${body}`;
        return wrap ? `<div class="block"><div class="title">${part}</div></div>` : part;
      })
      .join('');
    const html = `<html lang="${lang}"><body><nav><h2>Menu</h2></nav>
      <main><article><h1>Guide</h1><p>${answer} ${answer}</p>${content}</article></main></body></html>`;
    return sectionAnswers.evaluate({
      html,
      $: cheerio.load(html),
      url: 'https://example.com/',
      text: '',
    });
  };
  const good = (heading) => [heading, `<p>${answer}</p><p>${answer} ${answer}</p>`];

  it('passes when sections open with a short statement, with headings wrapped in divs', () => {
    expect(
      audit([good('What is a CRM'), good('Who uses one'), good('What it costs')], { wrap: true }),
    ).toMatchObject({
      status: 'pass',
      score: 1,
      evidence: { sections: 3, answered: 3, missing: [] },
    });
  });

  it('names the sections that open with a long paragraph, a question or a list', () => {
    const result = audit([
      good('What is a CRM'),
      ['Why it matters', long],
      ['Who needs one', `<p>Have you ever lost a lead? ${answer}</p>`],
      ['Features', `<ul><li>${answer}</li></ul><p>${answer}</p>`],
      good('Pricing'),
    ]);
    expect(result).toMatchObject({
      status: 'warn',
      score: 0.5,
      evidence: {
        sections: 5,
        answered: 2,
        missing: [
          { heading: 'Why it matters', problem: 'longer than 60 words' },
          { heading: 'Who needs one', problem: 'opens with a question' },
          { heading: 'Features', problem: 'no paragraph first' },
        ],
      },
    });
  });

  it('fails under 40% and lists at most five sections', () => {
    const result = audit([
      ...Array.from({ length: 7 }, (_, i) => [`Part ${i + 1}`, long]),
      good('Last'),
    ]);
    expect(result).toMatchObject({
      status: 'fail',
      score: 0,
      evidence: { sections: 8, answered: 1 },
    });
    expect(result.evidence.missing).toHaveLength(5);
  });

  it('leaves a heading that only groups the ones under it out of the count', () => {
    const result = audit([['Basics', ''], good('What is a CRM'), good('Who uses one')]);
    expect(result).toMatchObject({ status: 'pass', evidence: { sections: 2, answered: 2 } });
  });

  it('reads sentences in the page language', () => {
    const tr =
      'CRM, müşteri görüşmelerini tek yerde toplayan bir yazılımdır. Ekip takibi kolaylaşır.';
    const result = audit(
      [
        ['CRM nedir', `<p>${tr}</p>`],
        ['Kimler kullanır', `<p>Satış ekibiniz müşterileri unutuyor mu? ${tr}</p>`],
      ],
      { lang: 'tr' },
    );
    expect(result).toMatchObject({ status: 'warn', evidence: { answered: 1, language: 'tr' } });
  });

  it('is n/a with fewer than two sections or in a language without word spacing', () => {
    expect(audit([good('Only one')])).toMatchObject({ status: 'na', score: null });
    expect(audit([good('一'), good('二')], { lang: 'zh' })).toMatchObject({ status: 'na' });
  });
});

describe('promotionalTone', () => {
  const plain = (n) =>
    `<p>${'The guide lists each plan and its monthly price for small teams. '.repeat(n)}</p>`;
  const audit = (main, lang = 'en') => {
    const html = `<html lang="${lang}"><body><header><p>Amazing deals! Best ever! #1 shop!</p></header>
      <main><h1>Plans</h1>${main}</main><footer><p>Unbeatable! Revolutionary!</p></footer></body></html>`;
    const $ = cheerio.load(html);
    return promotionalTone.evaluate({
      html,
      $,
      url: 'https://example.com/',
      text: $('body').text(),
    });
  };

  it('passes informational copy, and leaves the site frame out', () => {
    expect(audit(plain(30))).toMatchObject({
      status: 'pass',
      score: 1,
      evidence: { hypePhrases: 0, exclamations: 0, top: [] },
    });
  });

  it('warns on hype-heavy copy and names the most frequent phrases', () => {
    const hype =
      '<p>Our revolutionary, best-in-class tool is the #1 choice! Revolutionary results! Truly world-class.</p>';
    const result = audit(plain(30) + hype.repeat(2));
    expect(result).toMatchObject({
      status: 'warn',
      score: 0.5,
      evidence: { hypePhrases: 10, exclamations: 4 },
    });
    expect(result.evidence.top).toEqual([
      { phrase: 'revolutionary', count: 4 },
      { phrase: 'best-in-class', count: 2 },
      { phrase: 'world-class', count: 2 },
      { phrase: '#1', count: 2 },
    ]);
    expect(result.evidence.reason).toContain('"revolutionary"');
  });

  it('matches whole words, case aside, and reads Turkish', () => {
    const tr = `<p>${'Bu rehber her paketi ve aylık fiyatını küçük ekipler için anlatır. '.repeat(30)}</p>`;
    const result = audit(`${tr}<p>EŞSİZ ve rakipsiz bir deneyim. Eşsiz!</p>`.repeat(3), 'tr');
    expect(result).toMatchObject({ status: 'warn', evidence: { language: 'tr' } });
    expect(result.evidence.top[0]).toEqual({ phrase: 'eşsiz', count: 6 });
    expect(
      audit(plain(30) + '<p>We ranked #10 and #100 among unmatchedly rare cases.</p>').evidence
        .hypePhrases,
    ).toBe(0);
  });

  it('leaves quotations and customer reviews out', () => {
    const quoted =
      '<blockquote>Amazing! Incredible! Revolutionary!</blockquote><p>She called it <q>the ultimate, amazing tool!</q></p>' +
      '<div class="product-reviews"><p>Awesome! Best ever! Amazing!</p></div><div itemprop="review">Incredible!!!</div>';
    expect(audit(plain(30) + quoted.repeat(3))).toMatchObject({
      status: 'pass',
      evidence: { hypePhrases: 0, exclamations: 0 },
    });
  });

  it('is n/a under 300 words or in a language without a list, and never fails', () => {
    expect(audit(plain(5) + '<p>Amazing! Amazing! Amazing!</p>')).toMatchObject({
      status: 'na',
      score: null,
    });
    expect(
      audit(`<p>${'Der Leitfaden nennt jeden Tarif und seinen Preis. '.repeat(50)}</p>`, 'de'),
    ).toMatchObject({
      status: 'na',
    });
  });
});

describe('episode-page', () => {
  const ld = (node) =>
    `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...node })}</script>`;
  const audit = (head, body) =>
    episodePage.evaluate(
      auditContextOf({
        url: 'https://acme.example/podcast/12',
        html: `<html><head>${head}</head><body>${body}</body></html>`,
      }),
    );
  const EPISODE_LD = ld({
    '@type': 'PodcastEpisode',
    name: 'Episode 12',
    datePublished: '2026-12-01',
    associatedMedia: { '@type': 'MediaObject', contentUrl: 'https://cdn.acme.example/12.mp3' },
  });
  const turns = (n) =>
    Array.from(
      { length: n },
      (_, i) =>
        `<p>${i % 2 ? 'Ali Veli' : 'Jane Doe'}: We talked about roasting coffee beans at home and how long they keep their flavour after the roast date.</p>`,
    ).join('');
  const TRANSCRIPT = `<h2>Transcript</h2>${turns(12)}<h2>Related</h2><p>More shows.</p>`;
  const CHAPTERS = '<ul><li>00:00 Intro</li><li>04:12 Roasting</li><li>18:40 Storage</li></ul>';
  const PLAYER = '<audio controls src="https://cdn.acme.example/12.mp3"></audio>';

  it('passes a podcast page with a transcript, speakers, chapters and markup', () => {
    expect(audit(EPISODE_LD, PLAYER + CHAPTERS + TRANSCRIPT)).toMatchObject({
      status: 'pass',
      score: 1,
      evidence: {
        kind: 'podcast',
        found: ['transcript', 'chapters', 'speakers', 'markup'],
        chapters: 3,
        speakers: ['Jane Doe', 'Ali Veli'],
      },
    });
  });

  it('passes with one part missing, at a lower score, and names it', () => {
    const result = audit('', PLAYER + CHAPTERS + TRANSCRIPT);
    expect(result).toMatchObject({ status: 'pass', score: 0.75 });
    expect(result.evidence.reason).toBe('Episode page: no PodcastEpisode markup.');
  });

  it('reads a transcript in <details> or a transcript-named element, and chapters from Clip markup', () => {
    const details = `<details><summary>Show transcript</summary>${turns(12)}</details>`;
    const clips = ld({
      '@type': 'PodcastEpisode',
      name: 'Episode 12',
      hasPart: [
        { '@type': 'Clip', name: 'Intro', startOffset: 0 },
        { '@type': 'Clip', name: 'Roasting', startOffset: 252 },
      ],
    });
    const result = audit(clips, PLAYER + details);
    expect(result).toMatchObject({
      status: 'pass',
      evidence: { found: ['transcript', 'chapters', 'speakers'], chapters: 2 },
    });
    expect(result.evidence.reason).toBe(
      'Episode page: PodcastEpisode markup is missing datePublished, associatedMedia.',
    );
    expect(
      audit(
        '',
        `<iframe src="https://open.spotify.com/embed/episode/abc"></iframe><div class="episode-transcript">${turns(12)}</div>`,
      ),
    ).toMatchObject({ evidence: { kind: 'podcast', found: ['transcript', 'speakers'] } });
  });

  it('warns with chapters but no transcript, and fails with neither', () => {
    const warn = audit(EPISODE_LD, PLAYER + CHAPTERS + '<p>Show notes.</p>');
    expect(warn).toMatchObject({
      status: 'warn',
      score: 0.5,
      evidence: { found: ['chapters', 'markup'] },
    });
    expect(warn.evidence.reason).toBe(
      'Episode page: no transcript on the page; no speaker names in the transcript.',
    );
    expect(audit(EPISODE_LD, PLAYER + '<p>Show notes at 10:30.</p>')).toMatchObject({
      status: 'fail',
      score: 0,
    });
  });

  it('reads a long VideoObject as a video episode, without podcast markup', () => {
    const video = ld({ '@type': 'VideoObject', name: 'Talk', duration: 'PT42M' });
    expect(audit(video, CHAPTERS + TRANSCRIPT)).toMatchObject({
      status: 'pass',
      score: 1,
      evidence: { kind: 'video', found: ['transcript', 'chapters', 'speakers'] },
    });
  });

  it('is n/a on other pages: an embedded video, a short clip or a read-aloud player', () => {
    const na = { status: 'na', score: null };
    expect(
      audit('', '<iframe src="https://www.youtube.com/embed/x"></iframe><p>Post.</p>'),
    ).toMatchObject(na);
    expect(audit(ld({ '@type': 'VideoObject', duration: 'PT2M' }), '<p>Clip.</p>')).toMatchObject(
      na,
    );
    expect(
      audit(
        '',
        '<div class="beyondwords-player"><audio src="https://audio.example/a.mp3"></audio></div>',
      ),
    ).toMatchObject(na);
    expect(audit('', '<p>Just an article.</p>')).toMatchObject(na);
  });
});
