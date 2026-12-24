import http from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { recheckGoogleEligibility } from './google-recheck.js';
import { createSiteFiles } from './site-files.js';
import { fetchPage, publicOnlyLookup } from '../safe-fetch.js';

/**
 * "Mark fixed" on a Google eligibility check: the page read again now, with
 * the free reader, as AnsvisorBot and as Googlebot, its robots.txt and
 * sitemap once, and the group worked out again on what it says now.
 */

const PARA =
  'Our team tested twelve espresso grinders over six weeks in our own kitchen and measured grind size, retention and noise for each one carefully.';

let server;
let port;
/** How the site answers: the page's head, Googlebot's status, robots.txt. */
let site;
let requests;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const ua = req.headers['user-agent'] ?? '';
    requests.push({ path: req.url, ua });
    if (req.url === '/robots.txt') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      return res.end(site.robots);
    }
    if (req.url === '/sitemap.xml') {
      res.writeHead(200, { 'content-type': 'application/xml' });
      return res.end(
        `<urlset><url><loc>http://site.test:${port}/guide</loc><lastmod>2026-03-05</lastmod></url></urlset>`,
      );
    }
    const status = ua.includes('Googlebot/') ? site.googlebot : site.control;
    res.writeHead(status, {
      'content-type': 'text/html',
      ...(site.header ? { 'x-robots-tag': site.header } : {}),
    });
    res.end(
      `<html lang="en"><head><title>Guide</title>${site.head}</head><body><main><article><h1>Grinders</h1><p>${PARA} ${PARA}</p><p>${PARA}</p></article></main></body></html>`,
    );
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = String(server.address().port);
});
afterAll(() => new Promise((resolve) => server.close(resolve)));
beforeEach(() => {
  requests = [];
  site = {
    head: '',
    header: null,
    googlebot: 200,
    control: 200,
    robots: 'User-agent: *\nAllow: /',
  };
});

const lookup = (hostname, options, callback) => {
  const done = typeof options === 'function' ? options : callback;
  const all = typeof options === 'object' && options.all;
  if (hostname !== 'site.test') return publicOnlyLookup(hostname, options, callback);
  return all ? done(null, [{ address: '127.0.0.1', family: 4 }]) : done(null, '127.0.0.1', 4);
};
const fetchImpl = (url, opts) => fetchPage(url, { ...opts, lookup, ports: ['', port] });
const fetchTextImpl = async (url) => {
  try {
    return (await fetchImpl(url, { types: /(?:)/ })).html;
  } catch {
    return null;
  }
};
const recheck = (previous = null) =>
  recheckGoogleEligibility(`http://site.test:${port}/guide`, previous, {
    fetchImpl,
    siteFiles: createSiteFiles({ fetchTextImpl, fetchImpl }),
  });
const statusOf = (group, key) => group.checks.find((c) => c.key === key).status;

describe('recheckGoogleEligibility (Mark fixed)', () => {
  it('fails a noindex still on the page, and passes it once it’s gone', async () => {
    site.head = '<meta name="robots" content="noindex">';
    expect(statusOf(await recheck(), 'google-indexable')).toBe('fail');
    site.head = '';
    const fixed = await recheck();
    expect(statusOf(fixed, 'google-indexable')).toBe('pass');
    expect(fixed.info).toEqual(['search_console']);
    // As AnsvisorBot, then as Googlebot; robots.txt and the sitemap once.
    const pages = requests
      .filter((r) => r.path === '/guide')
      .map((r) => r.ua.includes('Googlebot/'));
    expect(pages.slice(-2)).toEqual([false, true]);
  });

  it('reads the X-Robots-Tag header and robots.txt again', async () => {
    site.header = 'googlebot: noindex';
    site.robots = 'User-agent: Googlebot\nDisallow: /guide';
    const before = await recheck();
    expect(statusOf(before, 'google-indexable')).toBe('fail');
    expect(statusOf(before, 'google-googlebot-access')).toBe('fail');
    site.header = null;
    site.robots = 'User-agent: Googlebot\nAllow: /';
    const after = await recheck();
    expect(statusOf(after, 'google-indexable')).toBe('pass');
    expect(statusOf(after, 'google-googlebot-access')).toBe('pass');
  });

  it('says Can’t verify when only the request as Googlebot is refused', async () => {
    site.googlebot = 403;
    const group = await recheck();
    const access = group.checks.find((c) => c.key === 'google-googlebot-access');
    expect(access.status).toBe('warn');
    expect(access.findings.map((f) => f.code)).toContain('cant_verify_refused');
  });

  it('compares the main text with the audit’s, and the dates with the sitemap', async () => {
    const group = await recheck({ mainWords: 70 });
    expect(group.checks.find((c) => c.key === 'google-main-text')).toMatchObject({
      status: 'pass',
      findings: [{ code: 'main_in_html' }],
    });
    // Twice the words the audit read: most of them only came with JavaScript.
    expect(statusOf(await recheck({ mainWords: 400 }), 'google-main-text')).toBe('warn');
  });

  it('concludes nothing when the page can’t be read at all', async () => {
    site.control = 500;
    site.googlebot = 500;
    expect(await recheck()).toBeNull();
  });
});
