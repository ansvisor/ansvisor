import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import * as cheerio from 'cheerio';
import { readSenderBody } from './bot-log-formats.js';
import { FIXTURE } from './audit/audit-fixture.js';
import { authorityKind } from './audit/authority-sources.js';
import { auditContextOf } from './audit/html-context.js';
import { HYPE_PHRASES } from './audit/signals/content.js';
import { signalRegistry } from './audit/signals/index.js';
import { QUESTION_PATTERNS } from './audit/signals/question-headings.js';

/** The WordPress plugin (#2169): its bot list and the batch it posts as a webhook sender. */
const plugin = readFileSync(
  new URL('../../../integrations/wordpress/ansvisor-ai-bots/ansvisor-ai-bots.php', import.meta.url),
  'utf8',
);
const bots = JSON.parse(readFileSync(new URL('./ai-bots.json', import.meta.url), 'utf8')).bots;

describe('WordPress plugin (#2169)', () => {
  it('lists the same user agents as ai-bots.json', () => {
    const list = /function ansvisor_ai_bots_user_agents\(\)[\s\S]*?array\(([\s\S]*?)\)/.exec(
      plugin,
    );
    const tokens = [...list[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(tokens).toEqual(bots.map((bot) => bot.userAgent));
  });

  it('posts a batch the webhook reader takes as requests', async () => {
    const batch = [
      {
        user_agent: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2)',
        ip: '20.171.207.12',
        url: 'https://www.example.com/pricing/',
        status: 200,
        time: '2026-12-16T09:15:02+00:00',
      },
    ];
    const read = await readSenderBody('log_webhook', Buffer.from(JSON.stringify(batch)));
    expect(read.requests).toEqual([
      {
        userAgent: batch[0].user_agent,
        ip: '20.171.207.12',
        url: 'https://www.example.com/pricing/',
        status: 200,
        at: '2026-12-16T09:15:02.000Z',
        country: undefined,
      },
    ]);
  });
});

/**
 * The block editor's AI readiness panel (#3475): its checks run in the
 * browser, copied from Site Audit's signals. Each case reads the same page
 * both ways, the audit's way and the panel's, and expects the same verdicts.
 */
describe('WordPress AI readiness checks (#3475)', () => {
  const readiness = (() => {
    const code = readFileSync(
      new URL(
        '../../../integrations/wordpress/ansvisor-ai-bots/assets/readiness-checks.js',
        import.meta.url,
      ),
      'utf8',
    );
    const module = { exports: {} };
    new Function('module', code)(module);
    return module.exports;
  })();

  const NOW = Date.parse('2026-12-24T12:00:00Z');
  const URL_ = 'https://shop.example.com/guide/';

  /** The draft the panel reads, from a page's article (readDraft in readiness-panel.js, on cheerio). */
  function draftOf(title, main, language = 'en') {
    const $ = cheerio.load(`<body>${main}</body>`);
    const clean = (t) => t.replace(/\s+/g, ' ').trim();
    const draft = {
      title,
      language,
      now: NOW,
      siteHost: 'shop.example.com',
      blocks: [],
      lists: [],
      tables: [],
      images: [],
      links: [],
      details: $('details').length,
    };
    $('h1,h2,h3,h4,h5,h6,p,li,figcaption,summary,dt,dd,blockquote').each((_, el) => {
      const tag = el.tagName.toLowerCase();
      if (tag !== 'blockquote' && $(el).parents('blockquote').length) return;
      if (tag === 'li') {
        const copy = $(el).clone();
        copy.find('ul, ol').remove();
        draft.blocks.push({ tag, text: clean(copy.text()), clientId: 'b' });
        return;
      }
      if ($(el).parent().closest('li,figcaption,summary,dt,dd').length) return;
      draft.blocks.push({ tag, text: clean($(el).text()), clientId: 'b' });
    });
    $('ul, ol').each((_, el) => draft.lists.push({ items: $(el).children('li').length }));
    $('table').each((_, el) =>
      draft.tables.push({
        head: $(el).find('thead').length > 0,
        body: $(el).find('tbody').length > 0,
      }),
    );
    $('img').each((_, el) =>
      draft.images.push({ alt: $(el).attr('alt') ?? null, decorative: false, clientId: 'img' }),
    );
    $('a[href]').each((_, el) => draft.links.push($(el).attr('href')));
    return draft;
  }

  /** The audit's verdicts on the same page, its title as the theme prints it. */
  function auditOf(title, main, language = 'en') {
    const html = `<!doctype html><html lang="${language}"><head><title>${title}</title></head><body><main><article><h1>${title}</h1>${main}</article></main></body></html>`;
    const ctx = auditContextOf({ url: URL_, statusCode: 200, html, now: NOW });
    return Object.fromEntries(signalRegistry.map((s) => [s.key, s.evaluate(ctx)]));
  }

  /** The keys whose rule is the audit's own, as the panel runs them. */
  const SHARED = [
    'length',
    'readability',
    'promotional-tone',
    'h2-coverage',
    'question-headings',
    'lists',
    'tables',
    'alt-text',
    'statistic-density',
    'outbound-authority-links',
    'stale-year',
    'first-person',
  ];

  const LONG = Array.from(
    { length: 12 },
    () =>
      '<p>We tested the kettle for 30 days and measured 94 degrees on average. In our experience the bloom matters most, so wait 30 seconds before the main pour.</p>',
  ).join('');

  const PAGES = {
    'the shared coffee fixture': [
      'How to brew pour-over coffee at home',
      FIXTURE.replace(/<h1>.*?<\/h1>/, ''),
    ],
    'a long page with tables, links and images': [
      'What is the best kettle for pour-over in 2024?',
      `<p>The best kettle has a gooseneck spout and holds the temperature you set.</p>
       <h2>How did we test?</h2>${LONG}
       <h2>Which kettle should you buy?</h2>
       <table><thead><tr><th>Kettle</th><th>Price</th></tr></thead><tbody><tr><td>A</td><td>$45</td></tr></tbody></table>
       <h2>What does the research say?</h2>
       <p>See <a href="https://www.nist.gov/x">NIST</a>, <a href="https://en.wikipedia.org/wiki/Kettle">Wikipedia</a> and <a href="/shop/">our shop</a>.</p>
       <img src="a.jpg" alt="A gooseneck kettle"><img src="b.jpg">
       <ul><li>One</li><li>Two</li></ul>`,
    ],
    'a Turkish page': [
      'Kahve nasıl demlenir?',
      `<p>Kahveyi demlemek için taze çekilmiş çekirdek ve doksan derece su gerekir. Biz her sabah bu yöntemi deniyoruz.</p>
       <h2>Ne gerekir?</h2><ul><li>Demlik</li><li>Filtre</li><li>Kahve</li></ul>
       <h2>Nasıl yapılır?</h2><p>Filtreyi ıslatın, kahveyi ekleyin ve yavaşça su dökün. Otuz saniye bekleyin. Sonra kalan suyu dökün ve kahvenin süzülmesini bekleyin.</p>
       <h2>Sık yapılan hatalar</h2><p>Çok sıcak su kahveyi acılaştırır. Çok hızlı dökmek ise kahveyi sulandırır. Bu harika ve muhteşem yöntemi deneyin!</p>`,
      'tr',
    ],
  };

  for (const [name, [title, main, language]] of Object.entries(PAGES)) {
    it(`gives the audit's verdicts on ${name}`, () => {
      const panel = readiness.analyze(draftOf(title, main, language));
      expect(panel.tooShort).toBe(false);
      const audit = auditOf(title, main, language);
      const byKey = Object.fromEntries(panel.results.map((r) => [r.key, r]));
      for (const key of SHARED) {
        expect([key, byKey[key].status]).toEqual([key, audit[key].status]);
        if (audit[key].status !== 'na')
          expect([key, byKey[key].score]).toEqual([key, audit[key].score]);
      }
    });
  }

  it('reads an image block saved without alt text as missing, unlike the live page', () => {
    const draft = draftOf('Kettles', `${LONG}<img src="a.jpg" alt=""><img src="b.jpg" alt="">`);
    const alt = readiness.analyze(draft).results.find((r) => r.key === 'alt-text');
    expect(alt).toMatchObject({ status: 'fail', count: 2, at: { clientId: 'img' } });
  });

  it('wants a short answer first, and an FAQ section', () => {
    const run = (main) =>
      Object.fromEntries(
        readiness
          .analyze(draftOf('How long does a cast iron pan last?', main))
          .results.map((r) => [r.key, r.status]),
      );
    expect(
      run(`<p>A cast iron pan lasts for generations when you keep it seasoned.</p>${LONG}`),
    ).toMatchObject({
      'direct-answer': 'pass',
      'sub-query-coverage': 'warn',
    });
    expect(run(`<p>Why ask?</p>${LONG}<h2>FAQ</h2><p>Answers.</p>`)).toMatchObject({
      'direct-answer': 'fail',
      'sub-query-coverage': 'pass',
    });
    expect(
      run(
        `<h2>Intro</h2>${LONG}<details><summary>Q1</summary>A</details><details><summary>Q2</summary>A</details>`,
      ),
    ).toMatchObject({
      'direct-answer': 'fail',
      'sub-query-coverage': 'pass',
    });
  });

  it('scores as the audit scores, and gives no score to a draft just started', () => {
    expect(readiness.analyze(draftOf('Hi', '<p>Just a few words here.</p>'))).toMatchObject({
      tooShort: true,
    });
    const results = [
      { key: 'length', category: 'content', status: 'pass', score: 1 },
      { key: 'lists', category: 'structure', status: 'fail', score: 0 },
      { key: 'first-person', category: 'eeat', status: 'na', score: null },
    ];
    // Content 1 and Structure 0, both weighted 0.25: 50.
    expect(readiness.score(results)).toEqual({
      total: 50,
      categories: { content: 100, structure: 0, authority: null, eeat: null },
    });
  });

  it('keeps the audit word lists and source lists', () => {
    expect(readiness.HYPE_PHRASES).toEqual(HYPE_PHRASES);
    expect(Object.keys(readiness.QUESTION_PATTERNS)).toEqual(Object.keys(QUESTION_PATTERNS));
    for (const host of [
      'nist.gov',
      'ox.ac.uk',
      'who.int',
      'en.wikipedia.org',
      'reuters.com',
      'example.com',
    ]) {
      expect([host, readiness.authorityKind(host)]).toEqual([host, authorityKind(host)]);
    }
  });

  it('loads in the editor with the panel, and keeps the API key on the server', () => {
    expect(plugin).toMatch(
      /add_action\( 'enqueue_block_editor_assets', 'ansvisor_readiness_enqueue' \)/,
    );
    expect(plugin).toMatch(
      /'permission_callback' => function \(\) \{\s*return current_user_can\( 'edit_posts' \);/,
    );
    const config = /'window\.ansvisorReadinessConfig = '[\s\S]*?\) \. ';'/.exec(plugin)[0];
    expect(config).not.toMatch(/api_key'\]\s*,/);
    expect(config).not.toMatch(/'apiKey'/);
  });
});
