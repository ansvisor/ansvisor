import { describe, expect, it } from 'vitest';
import { auditContextOf } from './context.js';
import { runSignals } from './engine.js';
import { scoreAudit } from './scorer.js';
import { TOTAL_SIGNALS, signalsByKey } from './rubric.js';
import { buildKnownFacts, guardFacts, tooLongParts } from './recommendation-guard.js';
import {
  GOOGLE_CHECK_KEYS,
  GOOGLE_FINDING_CODES,
  GOOGLE_FIXES,
  dayOf,
  evaluateGoogleEligibility,
  failingGoogleChecks,
  robotsAllows,
  robotsDirectives,
} from './google-eligibility.js';

/**
 * Google AI Overviews & AI Mode eligibility (the owner's spec, 2026-12-01):
 * a fixture for each check's pass, warn and fail, the "Can't verify" rule,
 * the info line, fixes that never name llms.txt or special markup and keep
 * the recommendation guard's rules, and the page's score the same with the
 * group or without.
 */

const URL_ = 'https://acme.example/guides/grinders';
const PARA =
  'Our team tested twelve espresso grinders over six weeks in our own kitchen and measured grind size, retention and noise for each one carefully.';
const MAIN = `<h1>Best espresso grinders</h1><p>${PARA} ${PARA}</p><p>${PARA} ${PARA}</p>`;

/** A page: its head, its main article and what's around it. */
function page({ head = '', main = MAIN, after = '', jsonLd = null } = {}) {
  const ld = jsonLd
    ? `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...jsonLd })}</script>`
    : '';
  return `<html lang="en"><head><title>Grinders</title>${head}${ld}</head><body><main><article>${main}</article></main>${after}</body></html>`;
}

/** An audit's context, as buildAuditContext leaves it: Googlebot let in unless said otherwise. */
function ctxOf(html, over = {}) {
  const ctx = auditContextOf({
    url: over.url ?? URL_,
    statusCode: over.statusCode ?? 200,
    html,
    robotsTxt: over.robotsTxt ?? null,
    llmsTxt: null,
    now: Date.parse('2026-12-01T00:00:00Z'),
  });
  return {
    ...ctx,
    botAccess: { tested: true, control: 200, bots: [] },
    rawPage: { html: over.rawHtml ?? html, from: 'gptbot' },
    canonicalTarget: null,
    googlebot: {
      http: 200,
      answer: 'ok',
      html: over.rawHtml ?? html,
      robotsTag: [],
      controlRobotsTag: [],
    },
    sitemapEntry: null,
    ...over,
  };
}

/** The group, its codes checked against the copy. */
function group(ctx, opts) {
  const result = evaluateGoogleEligibility(ctx, opts);
  for (const check of result.checks) {
    for (const f of check.findings) expect(GOOGLE_FINDING_CODES, f.code).toContain(f.code);
    for (const fix of check.fixes) expect(Object.keys(GOOGLE_FIXES), fix.key).toContain(fix.key);
  }
  return result;
}

const check = (result, key) => result.checks.find((c) => c.key === key);
const codes = (result, key) => check(result, key).findings.map((f) => f.code);

describe('the group', () => {
  it('has its five checks in the report’s order, and the Search Console line that isn’t a check', () => {
    const result = group(ctxOf(page()));
    expect(result.checks.map((c) => c.key)).toEqual(GOOGLE_CHECK_KEYS);
    expect(GOOGLE_CHECK_KEYS).toEqual([
      'google-indexable',
      'google-snippet',
      'google-googlebot-access',
      'google-main-text',
      'google-date-consistency',
    ]);
    expect(result.info).toEqual(['search_console']);
    expect(result.checks.map((c) => c.status)).toEqual(['pass', 'pass', 'pass', 'pass', 'na']);
  });

  it('never changes the page’s score or the signal count', async () => {
    const html = page({
      head: '<meta name="robots" content="noindex, nosnippet">',
      jsonLd: { '@type': 'Article', datePublished: '2026-01-02', dateModified: '2026-03-05' },
    });
    const bare = auditContextOf({
      url: URL_,
      statusCode: 200,
      html,
      robotsTxt: null,
      llmsTxt: null,
      now: 0,
    });
    const before = await runSignals(bare);
    // The same page with what the group reads (Googlebot's answer, the sitemap), and the group run.
    const full = ctxOf(html, {
      googlebot: { http: 403, answer: 'refused', html: null, robotsTag: [], controlRobotsTag: [] },
      sitemapEntry: { listed: true, lastmod: '2025-01-01' },
      botAccess: undefined,
      rawPage: undefined,
      canonicalTarget: undefined,
      now: 0,
    });
    const result = group(full);
    expect(failingGoogleChecks(result).length).toBeGreaterThan(0);
    const after = await runSignals(full);
    expect(after).toEqual(before);
    expect(scoreAudit(after)).toEqual(scoreAudit(before));
    expect(TOTAL_SIGNALS).toBe(66);
    expect(GOOGLE_CHECK_KEYS.filter((key) => signalsByKey[key])).toEqual([]);
  });
});

describe('google-indexable', () => {
  it('passes a 200 page with no noindex and a canonical tag pointing to itself', () => {
    const ctx = ctxOf(page({ head: `<link rel="canonical" href="${URL_}/">` }), {
      canonicalTarget: { state: 'self', target: URL_ },
    });
    const result = group(ctx);
    expect(check(result, 'google-indexable')).toMatchObject({ status: 'pass', fixes: [] });
    expect(codes(result, 'google-indexable')).toEqual(['http_ok', 'no_noindex', 'canonical_self']);
  });

  it('fails a page that doesn’t answer 200', () => {
    const result = group(ctxOf(page(), { statusCode: 203 }));
    expect(check(result, 'google-indexable')).toMatchObject({
      status: 'fail',
      fixes: [{ key: 'serve_ok' }],
    });
  });

  it('fails noindex in the robots meta tag, googlebot’s own and "none", before or after JavaScript', () => {
    for (const [head, source, directive] of [
      ['<meta name="robots" content="index, NOINDEX">', 'robots', 'noindex'],
      ['<meta name="Googlebot" content="noindex">', 'googlebot', 'noindex'],
      ['<meta name="robots" content="none">', 'robots', 'none'],
    ]) {
      const result = group(ctxOf(page({ head })));
      expect(check(result, 'google-indexable').status, head).toBe('fail');
      // Read before and after JavaScript, said once.
      expect(check(result, 'google-indexable').findings).toContainEqual({
        code: 'meta_noindex',
        status: 'fail',
        params: { source, directive },
      });
      expect(codes(result, 'google-indexable').filter((c) => c === 'meta_noindex')).toHaveLength(1);
      expect(check(result, 'google-indexable').fixes).toEqual([{ key: 'remove_noindex_meta' }]);
    }
    // Added by JavaScript only: the rendered page says it.
    const js = group(
      ctxOf(page({ head: '<meta name="robots" content="noindex">' }), { rawHtml: page() }),
    );
    expect(check(js, 'google-indexable').status).toBe('fail');
    // Another crawler's tag says nothing to Google.
    const other = group(ctxOf(page({ head: '<meta name="bingbot" content="noindex">' })));
    expect(check(other, 'google-indexable').status).toBe('pass');
  });

  it('fails noindex in the X-Robots-Tag header, for every crawler or googlebot, not another bot', () => {
    const header = (lines, over = {}) =>
      group(
        ctxOf(page(), {
          googlebot: {
            http: 200,
            answer: 'ok',
            html: page(),
            robotsTag: lines,
            controlRobotsTag: [],
          },
          ...over,
        }),
      );
    expect(check(header(['noindex']), 'google-indexable')).toMatchObject({
      status: 'fail',
      fixes: [{ key: 'remove_noindex_header' }],
    });
    expect(codes(header(['googlebot: noindex, nofollow']), 'google-indexable')).toContain(
      'header_noindex',
    );
    expect(check(header(['otherbot: noindex']), 'google-indexable').status).toBe('pass');
    // One header with two crawlers' lines: googlebot's counts.
    expect(
      check(header(['otherbot: noarchive, googlebot: noindex']), 'google-indexable').status,
    ).toBe('fail');
    // Googlebot refused: the control's header is read.
    const control = group(
      ctxOf(page(), {
        googlebot: {
          http: 403,
          answer: 'refused',
          html: null,
          robotsTag: [],
          controlRobotsTag: ['noindex'],
        },
      }),
    );
    expect(codes(control, 'google-indexable')).toContain('header_noindex');
  });

  it('says the header couldn’t be read when no test request got the page', () => {
    const result = group(
      ctxOf(page(), {
        botAccess: { tested: false, control: 403, bots: [] },
        googlebot: {
          http: 403,
          answer: 'refused',
          html: null,
          robotsTag: [],
          controlRobotsTag: [],
        },
      }),
    );
    expect(codes(result, 'google-indexable')).toContain('header_unread');
    expect(check(result, 'google-indexable').status).toBe('pass');
  });

  it('warns on a canonical tag that points to a page that isn’t there, another site or a redirect', () => {
    const head = '<link rel="canonical" href="https://acme.example/old">';
    for (const state of ['not_found', 'other_host', 'redirect', 'noindex', 'invalid']) {
      const result = group(
        ctxOf(page({ head }), { canonicalTarget: { state, target: 'https://acme.example/old' } }),
      );
      expect(check(result, 'google-indexable'), state).toMatchObject({
        status: 'warn',
        fixes: [{ key: 'fix_canonical' }],
      });
      expect(codes(result, 'google-indexable')).toContain(`canonical_${state}`);
    }
    // Another live page of the site: valid, said.
    const ok = group(
      ctxOf(page({ head }), {
        canonicalTarget: { state: 'ok', target: 'https://acme.example/old' },
      }),
    );
    expect(check(ok, 'google-indexable').status).toBe('pass');
    expect(codes(ok, 'google-indexable')).toContain('canonical_other_page');
    // None: Google picks.
    expect(codes(group(ctxOf(page())), 'google-indexable')).toContain('canonical_missing');
  });
});

describe('google-snippet', () => {
  const snippetOf = (head, over) => check(group(ctxOf(page({ head }), over)), 'google-snippet');

  it('fails nosnippet in a meta tag or the header', () => {
    expect(snippetOf('<meta name="robots" content="nosnippet">')).toMatchObject({
      status: 'fail',
      fixes: [{ key: 'remove_nosnippet' }],
    });
    expect(
      snippetOf('', {
        googlebot: {
          http: 200,
          answer: 'ok',
          html: page(),
          robotsTag: ['nosnippet'],
          controlRobotsTag: [],
        },
      }).findings,
    ).toContainEqual({ code: 'nosnippet', status: 'fail', params: { source: 'header' } });
  });

  it('fails max-snippet:0, warns under 50, and reads -1 and 50 as fine', () => {
    expect(snippetOf('<meta name="googlebot" content="max-snippet:0">')).toMatchObject({
      status: 'fail',
      fixes: [{ key: 'raise_max_snippet', code: '<meta name="robots" content="max-snippet:-1">' }],
    });
    expect(snippetOf('<meta name="robots" content="max-snippet: 30">').findings).toContainEqual({
      code: 'max_snippet_low',
      status: 'warn',
      params: { source: 'robots', value: 30 },
    });
    expect(snippetOf('<meta name="robots" content="max-snippet:-1">').status).toBe('pass');
    expect(snippetOf('<meta name="robots" content="max-snippet:50">').status).toBe('pass');
    // The tightest of several applies.
    expect(snippetOf('<meta name="robots" content="max-snippet:200, max-snippet:10">').status).toBe(
      'warn',
    );
  });

  it('warns when data-nosnippet covers the main text, not when it marks a side block', () => {
    const covered = check(
      group(ctxOf(page({ main: `<div data-nosnippet>${MAIN}</div>` }))),
      'google-snippet',
    );
    expect(covered.status).toBe('warn');
    expect(covered.findings).toContainEqual({
      code: 'data_nosnippet_main',
      status: 'warn',
      params: { percent: 100 },
    });
    expect(covered.fixes).toEqual([{ key: 'remove_data_nosnippet' }]);

    const side = check(
      group(
        ctxOf(
          page({
            after: '<aside><div data-nosnippet>Sale ends soon on all grinders</div></aside>',
          }),
        ),
      ),
      'google-snippet',
    );
    expect(side.status).toBe('pass');
    expect(side.findings).toContainEqual({
      code: 'data_nosnippet_side',
      status: 'pass',
      params: { count: 1 },
    });
    // Google reads it on span, div and section only.
    const ignored = group(ctxOf(page({ main: MAIN.replace('<p>', '<p data-nosnippet>') })));
    expect(codes(ignored, 'google-snippet')).toEqual(['snippet_ok']);
  });
});

describe('robots.txt for Googlebot', () => {
  it('reads Googlebot’s own group, else the * group, by the longest matching rule', () => {
    const robots = [
      'User-agent: *',
      'Disallow: /',
      '',
      'User-agent: Googlebot',
      'Disallow: /private',
      'Allow: /private/public',
    ].join('\n');
    expect(robotsAllows(robots, 'googlebot', '/guides')).toEqual({
      allowed: true,
      group: 'own',
      rule: null,
    });
    expect(robotsAllows(robots, 'googlebot', '/private/x')).toMatchObject({
      allowed: false,
      rule: 'Disallow: /private',
    });
    expect(robotsAllows(robots, 'googlebot', '/private/public/a').allowed).toBe(true);
    // No group of its own: the * group.
    expect(robotsAllows('User-agent: *\nDisallow: /guides/', 'googlebot', '/guides/x')).toEqual({
      allowed: false,
      group: '*',
      rule: 'Disallow: /guides/',
    });
    // googlebot-news isn't Googlebot; Allow wins a tie; * and $ match.
    expect(robotsAllows('User-agent: googlebot-news\nDisallow: /', 'googlebot', '/a').allowed).toBe(
      true,
    );
    expect(robotsAllows('User-agent: *\nDisallow: /a\nAllow: /a', 'googlebot', '/a').allowed).toBe(
      true,
    );
    expect(robotsAllows('User-agent: *\nDisallow: /*.pdf$', 'googlebot', '/x/y.pdf').allowed).toBe(
      false,
    );
    expect(
      robotsAllows('User-agent: *\nDisallow: /*.pdf$', 'googlebot', '/x/y.pdf?v=1').allowed,
    ).toBe(true);
    // An empty Disallow keeps nothing out.
    expect(robotsAllows('User-agent: *\nDisallow:', 'googlebot', '/').allowed).toBe(true);
  });
});

describe('google-googlebot-access', () => {
  const access = (over) => check(group(ctxOf(page(), over)), 'google-googlebot-access');

  it('passes when robots.txt lets Googlebot in and the page answers it', () => {
    const result = access({ robotsTxt: 'User-agent: *\nDisallow: /admin' });
    expect(result.status).toBe('pass');
    expect(result.findings).toEqual([
      { code: 'robots_allowed', status: 'pass', params: { group: 'star' } },
      { code: 'live_ok', status: 'pass', params: { status: 200 } },
    ]);
  });

  it('fails when robots.txt keeps Googlebot off the page, with the line to add', () => {
    const result = access({ robotsTxt: 'User-agent: Googlebot\nDisallow: /guides' });
    expect(result.status).toBe('fail');
    expect(result.findings[0]).toEqual({
      code: 'robots_blocked',
      status: 'fail',
      params: { group: 'googlebot', rule: 'Disallow: /guides' },
    });
    expect(result.fixes).toEqual([{ key: 'allow_googlebot', code: 'Allow: /guides/grinders' }]);
  });

  it('says Can’t verify, a warning and never a fail, when only the Googlebot request is refused', () => {
    for (const http of [403, 429]) {
      const result = access({
        googlebot: { http, answer: 'refused', html: null, robotsTag: [], controlRobotsTag: [] },
      });
      expect(result).toMatchObject({
        status: 'warn',
        findings: [
          { code: 'robots_none' },
          { code: 'cant_verify_refused', status: 'warn', params: { status: http } },
        ],
        fixes: [{ key: 'verify_in_search_console' }],
      });
    }
  });

  it('reads a challenge page served with a 200 as Can’t verify too', () => {
    const challenge =
      '<html><head><title>Just a moment...</title></head><body><script>window._cf_chl_opt={}</script>Checking your browser</body></html>';
    const result = access({
      googlebot: { http: 200, answer: 'ok', html: challenge, robotsTag: [], controlRobotsTag: [] },
    });
    expect(result.status).toBe('warn');
    expect(result.findings.map((f) => f.code)).toContain('cant_verify_challenge');
  });

  it('says Can’t verify for no answer, and when the site refused Ansvisor’s own request too', () => {
    expect(
      access({
        googlebot: {
          http: null,
          answer: 'no_answer',
          html: null,
          robotsTag: [],
          controlRobotsTag: [],
        },
      }).findings[1],
    ).toEqual({ code: 'cant_verify_no_answer', status: 'warn' });
    const all = access({
      botAccess: { tested: false, control: 403, bots: [] },
      googlebot: { http: 403, answer: 'refused', html: null, robotsTag: [], controlRobotsTag: [] },
    });
    expect(all.status).toBe('warn');
    expect(all.findings[1]).toEqual({
      code: 'cant_verify_all',
      status: 'warn',
      params: { status: 403 },
    });
  });

  it('reads robots.txt alone for a page that wasn’t asked as Googlebot', () => {
    const result = access({ googlebot: undefined });
    expect(result.status).toBe('pass');
    expect(result.findings.map((f) => f.code)).toEqual(['robots_none', 'live_not_tested']);
  });
});

describe('google-main-text', () => {
  it('passes main text that is in the HTML before JavaScript', () => {
    const result = check(group(ctxOf(page())), 'google-main-text');
    expect(result).toMatchObject({
      status: 'pass',
      findings: [{ code: 'main_in_html', params: { percent: 100 } }],
    });
  });

  it('warns when the main text only appears after JavaScript runs', () => {
    const shell =
      '<html><head><title>Grinders</title></head><body><div id="root"></div></body></html>';
    const result = check(group(ctxOf(page(), { rawHtml: shell })), 'google-main-text');
    expect(result).toMatchObject({
      status: 'warn',
      findings: [{ code: 'main_js_only', params: { percent: 100 } }],
      fixes: [{ key: 'server_render_main' }],
    });
  });

  it('warns when the main content is inside images', () => {
    const images = page({
      main: '<h1>Menu</h1><img src="/menu-1.jpg" width="800"><img src="/menu-2.jpg"><img src="/p.gif" width="1" height="1">',
    });
    const result = check(group(ctxOf(images)), 'google-main-text');
    expect(result.status).toBe('warn');
    expect(result.findings[0]).toMatchObject({ code: 'main_images_only', params: { images: 2 } });
    expect(result.fixes).toEqual([{ key: 'text_not_images' }]);
  });

  it('says nothing with too little text, or no HTML from before JavaScript', () => {
    expect(check(group(ctxOf(page({ main: '<h1>Hi</h1>' }))), 'google-main-text')).toMatchObject({
      status: 'na',
      findings: [{ code: 'main_too_short' }],
    });
    expect(
      check(group(ctxOf(page(), { googlebot: undefined, rawPage: null })), 'google-main-text'),
    ).toMatchObject({ status: 'na', findings: [{ code: 'main_not_compared' }] });
  });
});

describe('google-date-consistency', () => {
  const dated = (over = {}) =>
    page({
      main: `${over.visible ?? '<p>Updated <time datetime="2026-03-05">March 5, 2026</time></p>'}${MAIN}`,
      jsonLd: {
        '@type': 'Article',
        datePublished: '2026-01-02',
        dateModified: over.modified ?? '2026-03-05T10:00:00Z',
      },
    });
  const datesOf = (html, over, opts) =>
    check(group(ctxOf(html, over), opts), 'google-date-consistency');

  it('passes when the page, JSON-LD and the sitemap agree', () => {
    const result = datesOf(dated(), { sitemapEntry: { listed: true, lastmod: '2026-03-05' } });
    expect(result).toMatchObject({
      status: 'pass',
      findings: [{ code: 'dates_match', params: { date: '2026-03-05' } }],
    });
  });

  it('warns when the date on the page matches neither JSON-LD date', () => {
    const result = datesOf(dated({ visible: '<p>Last updated: 14 February 2026</p>' }));
    expect(result.status).toBe('warn');
    expect(result.findings[0]).toEqual({
      code: 'visible_vs_jsonld',
      status: 'warn',
      params: { visible: '2026-02-14', published: '2026-01-02', modified: '2026-03-05' },
    });
    expect(result.fixes).toEqual([{ key: 'align_dates' }]);
  });

  it('warns when the sitemap’s lastmod doesn’t match dateModified, within a day', () => {
    expect(datesOf(dated(), { sitemapEntry: { listed: true, lastmod: '2026-03-06' } }).status).toBe(
      'pass',
    );
    expect(
      datesOf(dated(), { sitemapEntry: { listed: true, lastmod: '2025-11-01' } }).findings[0],
    ).toEqual({
      code: 'lastmod_vs_modified',
      status: 'warn',
      params: { lastmod: '2025-11-01', modified: '2026-03-05' },
    });
  });

  it('warns when dateModified is before datePublished', () => {
    const result = datesOf(dated({ modified: '2025-06-01', visible: '' }));
    expect(result.findings[0]).toMatchObject({ code: 'modified_before_published', status: 'warn' });
  });

  it('warns when dateModified moved since the last audit but the main text didn’t', () => {
    const first = group(ctxOf(dated({ visible: '' })));
    expect(first.dateModified).toBe('2026-03-05T10:00:00Z');
    expect(first.mainHash).toMatch(/^[0-9a-f]{64}$/);
    const bumped = dated({ modified: '2026-04-01T10:00:00Z', visible: '' });
    const again = group(ctxOf(bumped), { previous: first });
    expect(again.mainHash).toBe(first.mainHash);
    expect(check(again, 'google-date-consistency')).toMatchObject({
      status: 'warn',
      findings: [
        {
          code: 'modified_without_change',
          params: { previous: '2026-03-05', modified: '2026-04-01' },
        },
      ],
      fixes: [{ key: 'modified_only_on_change' }],
    });
    // The main text changed too: a real update.
    const rewritten = page({
      main: `<p>We added two grinders.</p>${MAIN}`,
      jsonLd: { '@type': 'Article', datePublished: '2026-01-02', dateModified: '2026-04-01' },
    });
    const changed = group(ctxOf(rewritten), { previous: first });
    expect(changed.mainHash).not.toBe(first.mainHash);
    expect(codes(changed, 'google-date-consistency')).not.toContain('modified_without_change');
    // The same instant written another way isn't a move.
    const same = group(ctxOf(dated({ modified: '2026-03-05T10:00:00+00:00', visible: '' })), {
      previous: first,
    });
    expect(codes(same, 'google-date-consistency')).not.toContain('modified_without_change');
    // A re-check reads no rendered page: the rule waits for the next audit.
    const recheck = group(ctxOf(bumped), { previous: first, recheck: true });
    expect(codes(recheck, 'google-date-consistency')).not.toContain('modified_without_change');
  });

  it('says there is nothing to compare with no dates or one, and when the sitemap doesn’t list the page', () => {
    expect(datesOf(page()).findings).toEqual([{ code: 'no_dates', status: 'na' }]);
    const one = datesOf(page({ jsonLd: { '@type': 'Article', datePublished: '2026-01-02' } }), {
      sitemapEntry: { listed: false },
    });
    expect(one.status).toBe('na');
    expect(one.findings.map((f) => f.code)).toEqual(['one_date', 'not_in_sitemap']);
  });

  it('reads dates as calendar days', () => {
    expect(dayOf('2026-03-05T23:30:00-05:00')).toBe('2026-03-05');
    expect(dayOf('March 5th, 2026')).toBe('2026-03-05');
    expect(dayOf('5 Mar. 2026')).toBe('2026-03-05');
    expect(dayOf('soon')).toBeNull();
  });
});

describe('robotsDirectives', () => {
  it('reads googlebot’s and every crawler’s header lines, not another bot’s', () => {
    expect(robotsDirectives(['noindex, max-snippet: 20'], { header: true })).toEqual([
      'noindex',
      'max-snippet:20',
    ]);
    expect(
      robotsDirectives(
        ['bingbot: noindex', 'googlebot: nosnippet, unavailable_after: 2027-01-01'],
        {
          header: true,
        },
      ),
    ).toEqual(['nosnippet', 'unavailable_after:2027-01-01']);
  });
});

describe('the fixes', () => {
  const ALL = Object.entries(GOOGLE_FIXES);

  it('never name llms.txt or special markup as a Google eligibility fix', () => {
    for (const [key, text] of ALL) {
      expect(text, key).not.toMatch(/llms|schema|structured data|json-ld/i);
    }
  });

  it('keep the copy-ready rules: 150 characters, no invented facts, placeholders only for the brand', () => {
    const known = buildKnownFacts({ pageText: `${PARA} ${URL_}` });
    for (const [key, text] of ALL) {
      const rec = { recommendation: text, draft: null, code: null };
      expect(tooLongParts(rec), key).toEqual({ recommendation: false, draft: false });
      expect(guardFacts(rec, known), key).toEqual({ rec, hits: 0 });
    }
    // The code they come with, as the group writes it.
    const robots = group(ctxOf(page(), { robotsTxt: 'User-agent: *\nDisallow: /' }));
    const snippet = group(ctxOf(page({ head: '<meta name="robots" content="max-snippet:0">' })));
    for (const fix of [
      ...check(robots, 'google-googlebot-access').fixes,
      ...check(snippet, 'google-snippet').fixes,
    ]) {
      const rec = { recommendation: GOOGLE_FIXES[fix.key], draft: null, code: fix.code };
      expect(guardFacts(rec, known), fix.key).toEqual({ rec, hits: 0 });
    }
  });
});
