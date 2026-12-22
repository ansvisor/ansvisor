import * as cheerio from 'cheerio';
import { describe, expect, it } from 'vitest';
import { staleYear, visibleDate } from './authority.js';

const MID_2026 = Date.UTC(2026, 5, 15);

function check({ title = '', h1 = '', og = null, body = '', now = MID_2026 }) {
  const html = `<html><head><title>${title}</title>${
    og === null ? '' : `<meta property="og:title" content="${og}">`
  }</head><body><h1>${h1}</h1>${body}</body></html>`;
  return staleYear.evaluate({ $: cheerio.load(html), now });
}

describe('stale-year', () => {
  it('passes a page that names no year', () => {
    expect(check({ title: 'Best CRMs', h1: 'The best CRMs', og: 'Best CRMs' })).toEqual({
      status: 'pass',
      score: 1,
      evidence: {},
    });
  });

  it.each([
    ['the current year', 2026],
    ['the next year', 2027],
  ])('passes %s', (_, year) => {
    expect(check({ title: `Best CRMs of ${year}` })).toEqual({
      status: 'pass',
      score: 1,
      evidence: { year, fields: ['title'] },
    });
  });

  it('warns on last year', () => {
    expect(check({ h1: 'Best CRMs of 2025' })).toEqual({
      status: 'warn',
      score: 0.5,
      evidence: {
        year: 2025,
        fields: ['H1'],
        reason: 'The newest year named is 2025, in the H1. The audit ran in 2026.',
      },
    });
  });

  it('fails on a year two or more years old', () => {
    expect(check({ og: 'Best CRMs of 2024' })).toEqual({
      status: 'fail',
      score: 0,
      evidence: {
        year: 2024,
        fields: ['og:title'],
        reason: 'The newest year named is 2024, in the og:title. The audit ran in 2026.',
      },
    });
    expect(check({ title: 'Best CRMs of 1990' }).status).toBe('fail');
  });

  it('names every field with the newest year, and lets the newest decide', () => {
    const stale = check({ title: 'CRMs 2024', h1: 'CRMs of 2024', og: 'CRMs 2023' });
    expect(stale.evidence).toMatchObject({ year: 2024, fields: ['title', 'H1'] });
    expect(stale.evidence.reason).toContain('in the title and H1');

    expect(check({ title: 'CRMs 2024', h1: 'CRMs of 2026' })).toMatchObject({
      status: 'pass',
      evidence: { year: 2026, fields: ['H1'] },
    });
  });

  it('reads the year from the audit date', () => {
    const title = 'Best CRMs of 2024';
    expect(check({ title, now: Date.UTC(2024, 11, 31) }).status).toBe('pass');
    expect(check({ title, now: Date.UTC(2025, 0, 1) }).status).toBe('warn');
    expect(check({ title, now: Date.UTC(2026, 0, 1) }).status).toBe('fail');
  });

  it('reads only the title, the H1 and og:title', () => {
    const body = '<svg><title>Chart 2019</title></svg><h2>Results of 2019</h2><p>In 2019 we…</p>';
    expect(check({ title: 'Best CRMs', h1: 'Best CRMs', body }).evidence).toEqual({});
  });

  it.each([
    'Handmade shoes since 1998',
    'SINCE 1998: handmade shoes',
    'Serving Austin since early 2005',
    'Serving Austin since March 2005',
    'Acme, founded in 2005',
    'Acme (established 2005)',
    'Acme | Est. 1998',
    "1998'den beri el yapımı ayakkabı",
    '1998’den beri el yapımı ayakkabı',
    "2005'ten bu yana hizmetinizde",
    '1998 yılından beri hizmetinizde',
    '1998 YILINDAN BERİ HİZMETİNİZDE',
    "2005'te kurulan Acme",
    '2005 yılında kuruldu: Acme',
    'Acme, kuruluş: 1998',
  ])('leaves out the year a business began: %s', (title) => {
    expect(check({ title })).toEqual({ status: 'pass', score: 1, evidence: {} });
  });

  it('still reads the other year beside the one a business began', () => {
    expect(check({ title: 'Since 1998: the best shoes of 2024' })).toMatchObject({
      status: 'fail',
      evidence: { year: 2024 },
    });
    expect(check({ title: "1998'den beri: 2025'in en iyi ayakkabıları" })).toMatchObject({
      status: 'warn',
      evidence: { year: 2025 },
    });
  });

  it.each([
    ['CRM prices, 2019–2026', 'pass', 2026],
    ['CRM prices, 2019 - 2024', 'fail', 2024],
    ['Season 2025/26 fixtures', 'pass', 2026],
    ['Season 2024-25 fixtures', 'warn', 2025],
    ['CRM prices, 2019–present', 'pass', 2026],
    ['CRM fiyatları, 2019–günümüz', 'pass', 2026],
    ['Climate plan 2020–2030', 'pass', 2030],
    ['Release notes 2024-06', 'fail', 2024],
    ['Release notes 2024-06-15', 'fail', 2024],
  ])('counts a range as its end: %s', (title, status, year) => {
    expect(check({ title })).toMatchObject({ status, evidence: { year } });
  });

  it.each([
    'Vision 2030 explained',
    'Laptops under $2000',
    'Laptops for $1500-2000',
    '2000 TL altı telefonlar',
    '2000+ recipes',
    'Best 2000W generators',
    'Best 2000 watt generators',
    'The 2000 calorie diet',
    'ISO 9001:2015 checklist',
    'Music of the 1990s',
    "1990'lar müziği",
    'Room 12024 and part 20245',
    'The fall of 1989',
  ])('leaves out numbers that are not the year a page is from: %s', (title) => {
    expect(check({ title }).evidence).toEqual({});
  });

  it.each([
    '2024年のおすすめCRM',
    '２０２４年 CRM 比較',
    "2024's best CRMs",
    'CRMs (2024)',
    '15.01.2024',
  ])('reads the year however it is written: %s', (title) => {
    expect(check({ title })).toMatchObject({ status: 'fail', evidence: { year: 2024 } });
  });
});

describe('visible-date', () => {
  const NOW = Date.UTC(2026, 11, 22);
  const prose = (n) => `<p>${'Plain words fill the article body here. '.repeat(n)}</p>`;
  const page = ({
    head = '<meta property="og:type" content="article">',
    body = '',
    url = 'https://example.com/blog/post',
    lang = 'en',
  } = {}) => {
    const html = `<html lang="${lang}"><head>${head}</head><body>${body}</body></html>`;
    const $ = cheerio.load(html);
    return visibleDate.evaluate({ $, html, url, now: NOW, text: $('body').text() });
  };
  const article = (byline, after = prose(40)) =>
    `<header><nav><a href="/">Home</a> <a href="/blog">Blog</a></nav></header>
     <main><article><h1>How to pick a CRM</h1>${byline}${after}</article></main>
     <footer><p>© 2026 Acme</p></footer>`;

  it('passes a recent date in the byline near the top', () => {
    expect(page({ body: article('<p>By Ada Lovelace · 3 Dec 2026</p>') })).toMatchObject({
      status: 'pass',
      score: 1,
      evidence: { date: '2026-12-03', text: '3 Dec 2026', where: 'byline', ageDays: 19 },
    });
  });

  it('reads a <time> element by its datetime, and a labelled date in a longer line', () => {
    const time = page({
      body: article('<p>Last edit <time datetime="2026-11-30T10:00:00Z">last month</time></p>'),
    });
    expect(time).toMatchObject({ status: 'pass', evidence: { date: '2026-11-30', where: 'time' } });

    const long = `<p>${'This guide compares the leading tools side by side for small teams. '.repeat(3)} Güncellendi: 3 Aralık 2026.</p>`;
    expect(page({ body: article(long), lang: 'tr' })).toMatchObject({
      status: 'pass',
      evidence: { date: '2026-12-03', where: 'label' },
    });
  });

  it('leaves out a date inside a long paragraph without a label', () => {
    const history = `<p>${'The law changed on 15 March 2019 after a long debate in parliament. '.repeat(3)}</p>`;
    expect(page({ body: article(history) })).toMatchObject({ status: 'fail', score: 0 });
  });

  it('warns when the only visible date is far down the page', () => {
    const body = article('', prose(40) + '<p>Updated 3 Dec 2026</p>');
    expect(page({ body })).toMatchObject({
      status: 'warn',
      score: 0.5,
      evidence: { date: '2026-12-03' },
    });
    expect(page({ body }).evidence.reason).toContain('of the way down the page');
  });

  it('warns on a date older than two years, and lets the newest near the top decide', () => {
    expect(page({ body: article('<p>Published 3 Dec 2023</p>') })).toMatchObject({
      status: 'warn',
      evidence: { date: '2023-12-03', reason: expect.stringContaining('two years') },
    });
    expect(
      page({ body: article('<p>Published 3 Dec 2023</p><p>Updated 1 Dec 2026</p>') }),
    ).toMatchObject({ status: 'pass', evidence: { date: '2026-12-01' } });
  });

  it('does not pass a date in the future', () => {
    expect(page({ body: article('<p>Published 3 Dec 2027</p>') })).toMatchObject({
      status: 'warn',
      evidence: { reason: expect.stringContaining('future') },
    });
    expect(page({ body: article('<p>Published 23 Dec 2026</p>') }).status).toBe('pass');
  });

  it('fails an article with no visible date, even with dates in its markup or menu', () => {
    const head = `<script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@graph': [{ '@type': 'BlogPosting', datePublished: '2026-12-03' }],
    })}</script>`;
    const body = `<header><p>Updated 3 Dec 2026</p></header><nav>3 Dec 2026</nav>${article('')}`;
    expect(page({ head, body })).toMatchObject({
      status: 'fail',
      evidence: { reason: 'No published or updated date is visible on the page.' },
    });
  });

  it.each([
    ['a page that is not an article', { head: '' }],
    ['the home page', { url: 'https://example.com/' }],
    [
      'a product page',
      {
        head: `<meta property="og:type" content="article"><script type="application/ld+json">${JSON.stringify(
          { '@type': 'Product', name: 'Shoe' },
        )}</script>`,
      },
    ],
  ])('is n/a on %s', (_, options) => {
    expect(page({ body: article(''), ...options })).toMatchObject({ status: 'na', score: null });
  });
});
