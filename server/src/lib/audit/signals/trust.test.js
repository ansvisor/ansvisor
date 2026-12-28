import * as cheerio from 'cheerio';
import { describe, expect, it } from 'vitest';
import { aiBotAccess, bingContentControls, gatedContent, hreflang } from './trust.js';

/**
 * The AI bot access check names the bots robots.txt blocks, so the Action
 * Center can say which crawlers a block affects (AC-001). Any explicit block
 * fails the check; robots.txt is read group by group, so a bot it allows is
 * no longer failed for the rules of the group after it.
 */
describe('aiBotAccess', () => {
  it('names each AI bot robots.txt disallows, and fails on any', () => {
    const robotsTxt = [
      'User-agent: GPTBot',
      'Disallow: /',
      '',
      'User-agent: ClaudeBot',
      'Allow: /',
      '',
      'User-agent: PerplexityBot',
      'Disallow: /',
    ].join('\n');
    expect(aiBotAccess.evaluate({ robotsTxt })).toEqual({
      status: 'fail',
      score: 0,
      evidence: {
        aiBotsMentioned: ['gptbot', 'claudebot', 'perplexitybot'],
        blocked: true,
        blockedBots: ['gptbot', 'perplexitybot'],
        // Each bot the report lists, as robots.txt reads for it; no live test ran.
        bots: [
          { key: 'gptbot', name: 'GPTBot', robots: 'blocked', http: null, live: null },
          {
            key: 'oai-searchbot',
            name: 'OAI-SearchBot',
            robots: 'allowed',
            http: null,
            live: null,
          },
          { key: 'chatgpt-user', name: 'ChatGPT-User', robots: 'allowed', http: null, live: null },
          {
            key: 'perplexitybot',
            name: 'PerplexityBot',
            robots: 'blocked',
            http: null,
            live: null,
          },
          { key: 'claudebot', name: 'ClaudeBot', robots: 'allowed', http: null, live: null },
          {
            key: 'google-extended',
            name: 'Google-Extended',
            robots: 'allowed',
            http: null,
            live: null,
          },
        ],
      },
    });
  });

  it("doesn't take the next group's rule for an allowed bot's", () => {
    const robotsTxt = 'User-agent: ClaudeBot\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /';
    expect(aiBotAccess.evaluate({ robotsTxt }).evidence.blockedBots).toEqual(['gptbot']);
    // A group naming several agents blocks each tracked AI bot among them.
    expect(
      aiBotAccess.evaluate({
        robotsTxt: 'User-agent: GPTBot\nUser-agent: CCBot\nDisallow: / # all',
      }).evidence.blockedBots,
    ).toEqual(['gptbot']);
  });

  it('lets a bot its own group allows in, though "*" blocks everyone else', () => {
    // The old reading took the "*" group's rule for ClaudeBot's.
    const robotsTxt = 'User-agent: ClaudeBot\nAllow: /\n\nUser-agent: *\nDisallow: /';
    const { status, evidence } = aiBotAccess.evaluate({ robotsTxt });
    expect(evidence.blockedBots).not.toContain('claudebot');
    expect(evidence.bots.find((b) => b.key === 'claudebot').robots).toBe('allowed');
    // The AI bots with no group of their own follow "*" (SA-008): they are kept out.
    expect(evidence.blockedBots).toEqual([
      'gptbot',
      'oai-searchbot',
      'chatgpt-user',
      'anthropic-ai',
      'perplexitybot',
      'google-extended',
    ]);
    expect(status).toBe('fail');
  });

  it('keeps every AI bot out when "*" disallows the whole site and none has a group', () => {
    const { status, evidence } = aiBotAccess.evaluate({ robotsTxt: 'User-agent: *\nDisallow: /' });
    expect(status).toBe('fail');
    expect(evidence.bots.every((b) => b.robots === 'blocked')).toBe(true);
    // A path under "*" isn't the whole site: no block, and no AI bot named.
    expect(aiBotAccess.evaluate({ robotsTxt: 'User-agent: *\nDisallow: /admin/' })).toMatchObject({
      status: 'warn',
      evidence: { blocked: false, blockedBots: [] },
    });
  });

  it('reads agents as crawlers match them, and lets "Allow: /" win', () => {
    // A version after the name still names the bot.
    expect(
      aiBotAccess.evaluate({ robotsTxt: 'User-agent: GPTBot/1.1\nDisallow: /' }).evidence
        .blockedBots,
    ).toEqual(['gptbot']);
    // A bot's groups count together, and allowing the whole site wins a tie.
    expect(
      aiBotAccess.evaluate({
        robotsTxt: 'User-agent: GPTBot\nDisallow: /\n\nUser-agent: GPTBot\nAllow: /',
      }).status,
    ).toBe('pass');
  });

  describe('with the live bot test (SA-008)', () => {
    const live = (over = {}, tested = true) => ({
      tested,
      control: tested ? 200 : 403,
      bots: [
        { key: 'gptbot', name: 'GPTBot', http: 200, live: 'ok' },
        { key: 'oai-searchbot', name: 'OAI-SearchBot', http: 200, live: 'ok' },
        { key: 'chatgpt-user', name: 'ChatGPT-User', http: 200, live: 'ok' },
        { key: 'perplexitybot', name: 'PerplexityBot', http: 200, live: 'ok' },
        { key: 'claudebot', name: 'ClaudeBot', http: 200, live: 'ok' },
      ].map((b) =>
        tested ? { ...b, ...over[b.key] } : { ...b, http: null, live: 'inconclusive' },
      ),
    });
    const robotsTxt = 'User-agent: GPTBot\nAllow: /\n\nUser-agent: PerplexityBot\nAllow: /';

    it('warns, never fails, on a bot only the live test saw refused: the real crawler may get in', () => {
      // A CDN that checks a crawler's published addresses refuses a request
      // that only names the bot: can't tell, so neither a fail nor a 0, and
      // not the pass robots.txt alone would give.
      const { status, score, evidence } = aiBotAccess.evaluate({
        robotsTxt,
        botAccess: live({ perplexitybot: { http: 403, live: 'blocked' } }),
      });
      expect({ status, score }).toEqual({ status: 'warn', score: 0.5 });
      expect(evidence).toMatchObject({
        blocked: false,
        blockedBots: [],
        wafBlockedBots: ['perplexitybot'],
        liveTest: 'done',
        control: 200,
      });
      expect(evidence.bots.find((b) => b.key === 'perplexitybot')).toEqual({
        key: 'perplexitybot',
        name: 'PerplexityBot',
        robots: 'allowed',
        http: 403,
        live: 'blocked',
      });
      // Google-Extended has no crawler to ask: robots.txt alone.
      expect(evidence.bots.find((b) => b.key === 'google-extended')).toMatchObject({
        robots: 'allowed',
        http: null,
        live: null,
      });
    });

    it('warns on a page without robots.txt that the firewall closes to a bot', () => {
      expect(
        aiBotAccess.evaluate({
          robotsTxt: null,
          botAccess: live({ claudebot: { http: 401, live: 'blocked' } }),
        }),
      ).toMatchObject({
        status: 'warn',
        score: 0.5,
        evidence: { robotsTxt: false, wafBlockedBots: ['claudebot'] },
      });
    });

    it('keeps the robots.txt verdict when every bot is let in', () => {
      expect(aiBotAccess.evaluate({ robotsTxt, botAccess: live() })).toMatchObject({
        status: 'pass',
        score: 1,
        evidence: { liveTest: 'done' },
      });
      expect(aiBotAccess.evaluate({ robotsTxt, botAccess: live() }).evidence).not.toHaveProperty(
        'wafBlockedBots',
      );
    });

    it('passes when every bot was let in, though robots.txt only has "User-agent: *"', () => {
      // ansvisor.com (2026-11-19): all five got 200, and robots.txt names none of them.
      const { status, score, evidence } = aiBotAccess.evaluate({
        robotsTxt: 'User-agent: *\nAllow: /',
        botAccess: live(),
      });
      expect({ status, score }).toEqual({ status: 'pass', score: 1 });
      expect(evidence).toMatchObject({ aiBotsMentioned: [], blocked: false, liveTest: 'done' });
      // Without the live test, unnamed bots can't be told apart: a warning.
      expect(aiBotAccess.evaluate({ robotsTxt: 'User-agent: *\nAllow: /' }).status).toBe('warn');
      expect(
        aiBotAccess.evaluate({ robotsTxt: 'User-agent: *\nAllow: /', botAccess: live({}, false) })
          .status,
      ).toBe('warn');
    });

    it('takes no busy, slow or failing answer for a block, so the score holds', () => {
      const { status } = aiBotAccess.evaluate({
        robotsTxt,
        botAccess: live({
          gptbot: { http: 503, live: 'error' },
          claudebot: { http: null, live: 'no_answer' },
          perplexitybot: { http: null, live: 'not_tested' },
        }),
      });
      expect(status).toBe('pass');
    });

    it('concludes nothing when its own request was refused', () => {
      const { status, evidence } = aiBotAccess.evaluate({
        robotsTxt,
        botAccess: live({}, false),
      });
      expect(status).toBe('pass');
      expect(evidence).toMatchObject({ liveTest: 'inconclusive', control: 403 });
      expect(evidence.bots.find((b) => b.key === 'gptbot').live).toBe('inconclusive');
    });

    it('names a bot robots.txt blocks as robots.txt’s block, not the firewall’s', () => {
      const { evidence } = aiBotAccess.evaluate({
        robotsTxt: 'User-agent: GPTBot\nDisallow: /',
        botAccess: live({ gptbot: { http: 403, live: 'blocked' } }),
      });
      expect(evidence.blockedBots).toEqual(['gptbot']);
      expect(evidence).not.toHaveProperty('wafBlockedBots');
    });

    it("still fails on robots.txt's block, with the firewall's refusals named beside it", () => {
      const { status, score, evidence } = aiBotAccess.evaluate({
        robotsTxt: 'User-agent: GPTBot\nDisallow: /',
        botAccess: live({ claudebot: { http: 403, live: 'blocked' } }),
      });
      expect({ status, score }).toEqual({ status: 'fail', score: 0 });
      expect(evidence).toMatchObject({ blockedBots: ['gptbot'], wafBlockedBots: ['claudebot'] });
    });
  });

  it('passes with no bot blocked, and warns without robots.txt', () => {
    expect(aiBotAccess.evaluate({ robotsTxt: 'User-agent: GPTBot\nAllow: /' })).toMatchObject({
      status: 'pass',
      evidence: { blocked: false, blockedBots: [] },
    });
    expect(aiBotAccess.evaluate({ robotsTxt: null }).status).toBe('warn');
  });
});

describe('hreflang', () => {
  const page = (head, url = 'https://acme.example/en/guide') => ({
    url,
    $: cheerio.load(`<!doctype html><html><head>${head}</head><body></body></html>`),
  });

  it('returns na for a single-language page with no hreflang links', () => {
    expect(hreflang.evaluate(page('<title>Guide</title>'))).toEqual({
      status: 'na',
      score: null,
      evidence: { count: 0 },
    });
  });

  it('passes valid multi-language hreflang links with self-reference and x-default', () => {
    const head = [
      '<link rel="alternate" hreflang="en-GB" href="https://acme.example/en/guide/" />',
      '<link rel="alternate" hreflang="de-DE" href="https://acme.example/de/guide" />',
      '<link rel="alternate" hreflang="zh-Hans-CN" href="https://acme.example/zh/guide" />',
      '<link rel="alternate" hreflang="x-default" href="https://acme.example/en/guide" />',
    ].join('\n');
    expect(hreflang.evaluate(page(head))).toEqual({
      status: 'pass',
      score: 1,
      evidence: {
        count: 4,
        codes: ['en-GB', 'de-DE', 'zh-Hans-CN', 'x-default'],
        invalidCodes: [],
        missingHrefCount: 0,
        hasSelfReference: true,
        hasXDefault: true,
        returnLinks: 'not_checked',
      },
    });
  });

  it('fails and reports invalid hreflang codes such as en-UK and english', () => {
    const head = [
      '<link rel="alternate" hreflang="en-UK" href="https://acme.example/en/guide" />',
      '<link rel="alternate" hreflang="english" href="https://acme.example/en-us/guide" />',
      '<link rel="alternate" hreflang="x-default" href="https://acme.example/en/guide" />',
    ].join('\n');
    const result = hreflang.evaluate(page(head));
    expect(result.status).toBe('fail');
    expect(result.score).toBe(0);
    expect(result.evidence.invalidCodes).toEqual(['en-UK', 'english']);
    expect(result.evidence.recommendation).toContain('en-UK');
    expect(result.evidence.recommendation).toContain('english');
  });

  it('warns when the self-reference link is missing', () => {
    const head = [
      '<link rel="alternate" hreflang="de" href="https://acme.example/de/guide" />',
      '<link rel="alternate" hreflang="fr" href="https://acme.example/fr/guide" />',
      '<link rel="alternate" hreflang="x-default" href="https://acme.example/de/guide" />',
    ].join('\n');
    const result = hreflang.evaluate(page(head));
    expect(result.status).toBe('warn');
    expect(result.score).toBe(0.5);
    expect(result.evidence.hasSelfReference).toBe(false);
    expect(result.evidence.hasXDefault).toBe(true);
    expect(result.evidence.recommendation).toContain('self-referencing');
  });

  it('warns when the x-default link is missing', () => {
    const head = [
      '<link rel="alternate" hreflang="en" href="https://acme.example/en/guide" />',
      '<link rel="alternate" hreflang="fr" href="https://acme.example/fr/guide" />',
    ].join('\n');
    const result = hreflang.evaluate(page(head));
    expect(result.status).toBe('warn');
    expect(result.score).toBe(0.5);
    expect(result.evidence.hasSelfReference).toBe(true);
    expect(result.evidence.hasXDefault).toBe(false);
    expect(result.evidence.recommendation).toContain('x-default');
  });

  it('fails when an alternate link is missing its href attribute', () => {
    const head = [
      '<link rel="alternate" hreflang="en" href="https://acme.example/en/guide" />',
      '<link rel="alternate" hreflang="fr" />',
      '<link rel="alternate" hreflang="x-default" href="https://acme.example/en/guide" />',
    ].join('\n');
    const result = hreflang.evaluate(page(head));
    expect(result.status).toBe('fail');
    expect(result.score).toBe(0);
    expect(result.evidence.missingHrefCount).toBe(1);
    expect(result.evidence.recommendation).toContain('missing href');
  });
});

describe('bingContentControls', () => {
  const page = (head, extra = {}) => ({
    url: 'https://acme.example/guide',
    $: cheerio.load(`<!doctype html><html><head>${head}</head><body></body></html>`),
    ...extra,
  });

  it('passes when no blocking directives are set', () => {
    expect(bingContentControls.evaluate(page('<title>Guide</title>'))).toEqual({
      status: 'pass',
      score: 1,
      evidence: {
        findings: [],
        directives: [],
        sources: [],
      },
    });
  });

  it('passes for benign directives and max-snippet of -1 or 50+', () => {
    const head = '<meta name="robots" content="index, follow, max-snippet:-1, max-snippet:160">';
    expect(bingContentControls.evaluate(page(head))).toMatchObject({
      status: 'pass',
      score: 1,
      evidence: { findings: [] },
    });
  });

  it('warns when nocache is set alone', () => {
    const result = bingContentControls.evaluate(page('<meta name="bingbot" content="nocache">'));
    expect(result.status).toBe('warn');
    expect(result.score).toBe(0.5);
    expect(result.evidence.findings).toEqual([
      { directive: 'nocache', source: 'meta[name="bingbot"]' },
    ]);
    expect(result.evidence.recommendation).toContain('nocache');
    expect(result.evidence.recommendation).toContain('meta[name="bingbot"]');
  });

  it('warns when noarchive and nocache are set together', () => {
    const result = bingContentControls.evaluate(
      page('<meta name="robots" content="noarchive, nocache">'),
    );
    expect(result.status).toBe('warn');
    expect(result.score).toBe(0.5);
    expect(result.evidence.directives).toEqual(['noarchive', 'nocache']);
    expect(result.evidence.sources).toEqual(['meta[name="robots"]']);
  });

  it('warns when max-snippet is under 50 (including 0)', () => {
    const thirty = bingContentControls.evaluate(
      page('<meta name="robots" content="max-snippet:30">'),
    );
    expect(thirty.status).toBe('warn');
    expect(thirty.score).toBe(0.5);
    expect(thirty.evidence.findings).toEqual([
      { directive: 'max-snippet:30', source: 'meta[name="robots"]', value: 30 },
    ]);

    const zero = bingContentControls.evaluate(
      page('<meta name="bingbot" content="max-snippet:0">'),
    );
    expect(zero.status).toBe('warn');
    expect(zero.score).toBe(0.5);
    expect(zero.evidence.findings).toEqual([
      { directive: 'max-snippet:0', source: 'meta[name="bingbot"]', value: 0 },
    ]);
  });

  it('fails when noarchive is set without nocache', () => {
    const result = bingContentControls.evaluate(page('<meta name="bingbot" content="noarchive">'));
    expect(result.status).toBe('fail');
    expect(result.score).toBe(0);
    expect(result.evidence.findings).toEqual([
      { directive: 'noarchive', source: 'meta[name="bingbot"]' },
    ]);
    expect(result.evidence.recommendation).toContain('noarchive');
  });

  it('fails when nosnippet is set', () => {
    const result = bingContentControls.evaluate(page('<meta name="robots" content="nosnippet">'));
    expect(result.status).toBe('fail');
    expect(result.score).toBe(0);
    expect(result.evidence.findings).toEqual([
      { directive: 'nosnippet', source: 'meta[name="robots"]' },
    ]);
  });

  it('reads X-Robots-Tag headers from controlRobotsTag and robotsTag fallback', () => {
    const fromControl = bingContentControls.evaluate(
      page('', {
        googlebot: {
          controlRobotsTag: ['bingbot: noarchive', 'googlebot: nosnippet', 'otherbot: nocache'],
        },
      }),
    );
    expect(fromControl.status).toBe('fail');
    expect(fromControl.evidence.findings).toEqual([
      { directive: 'noarchive', source: 'X-Robots-Tag header' },
    ]);

    const fromGooglebotFallback = bingContentControls.evaluate(
      page('', {
        googlebot: {
          answer: 'ok',
          robotsTag: ['nocache, max-snippet:40'],
          controlRobotsTag: [],
        },
      }),
    );
    expect(fromGooglebotFallback.status).toBe('warn');
    expect(fromGooglebotFallback.evidence.findings).toEqual([
      { directive: 'nocache', source: 'X-Robots-Tag header' },
      { directive: 'max-snippet:40', source: 'X-Robots-Tag header', value: 40 },
    ]);
  });

  it('handles case-insensitivity and comma-separated lists', () => {
    const result = bingContentControls.evaluate(
      page('<META NAME="BingBot" CONTENT="INDEX, NoArchive , NoCache, MAX-SNIPPET : 25">'),
    );
    expect(result.status).toBe('warn');
    expect(result.score).toBe(0.5);
    expect(result.evidence.directives).toEqual(['noarchive', 'nocache', 'max-snippet:25']);
  });

  it('ignores googlebot-only meta tags', () => {
    const result = bingContentControls.evaluate(
      page('<meta name="googlebot" content="noarchive, nosnippet, max-snippet:0">'),
    );
    expect(result.status).toBe('pass');
    expect(result.score).toBe(1);
    expect(result.evidence.findings).toEqual([]);
  });
});

describe('gated-content', () => {
  const prose = (n) =>
    `<p>${'The article explains how the new rules change small business taxes. '.repeat(n)}</p>`;
  const audit = (main, { head = '', header = '' } = {}) => {
    const html = `<html><head>${head}</head><body><header>${header}</header>
      <main><article><h1>Tax rules for 2027</h1>${main}</article></main>
      <footer><form><p>Subscribe to our newsletter</p><input type="email"></form></footer></body></html>`;
    return gatedContent.evaluate({
      html,
      $: cheerio.load(html),
      url: 'https://news.example/tax',
      text: '',
    });
  };
  const notFree = `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    isAccessibleForFree: false,
    hasPart: { '@type': 'WebPageElement', isAccessibleForFree: false, cssSelector: '.paywall' },
  })}</script>`;

  it('passes full main text, with a login form in the header and a newsletter box', () => {
    const header = '<form><input type="text"><input type="password"><button>Log in</button></form>';
    expect(audit(prose(20), { header })).toMatchObject({
      status: 'pass',
      score: 1,
      evidence: { markup: false, wall: null },
    });
  });

  it('leaves out a wall or a password field in the site’s frame or a template', () => {
    const wall = 'Subscribe to continue reading <input type="password">';
    for (const box of [
      `<aside>${wall}</aside>`,
      `<div role="navigation"><p>${wall}</p></div>`,
      `<template><p>${wall}</p></template>`,
    ]) {
      expect(audit(box)).toMatchObject({ status: 'pass', evidence: { wall: null } });
    }
    expect(audit('<div><input type="PASSWORD"></div>')).toMatchObject({
      status: 'fail',
      evidence: { wall: 'password' },
    });
  });

  it('reads a page whose main area holds tens of thousands of elements at once', () => {
    const $ = cheerio.load(`<main>${'<p>word <b>x</b></p>'.repeat(30_000)}</main>`);
    const start = Date.now();
    gatedContent.evaluate({ html: '', $, url: 'https://news.example/tax', text: '' });
    // Well under a second; sorting every element by its place took over ten.
    expect(Date.now() - start).toBeLessThan(3000);
  });

  it('warns on gated content marked up with isAccessibleForFree and a readable lead', () => {
    expect(
      audit(prose(20) + '<div class="paywall">Subscribe to continue reading.</div>', {
        head: notFree,
      }),
    ).toMatchObject({
      status: 'warn',
      score: 0.5,
      evidence: { markup: true, phrase: 'subscribe to continue' },
    });
  });

  it('warns on a wall with a lead but no markup, and says to mark it up', () => {
    const result = audit(prose(20) + '<p>Devamını okumak için abone olun.</p>');
    expect(result).toMatchObject({ status: 'warn', evidence: { markup: false, wall: 'phrase' } });
    expect(result.evidence.reason).toContain('isAccessibleForFree');
  });

  it('fails gated main text with no readable lead', () => {
    expect(audit(prose(2) + '<p>Sign in to read the full story.</p>')).toMatchObject({
      status: 'fail',
      score: 0,
      evidence: { phrase: 'sign in to read' },
    });
    expect(audit(prose(2), { head: notFree })).toMatchObject({ status: 'fail' });
    expect(
      audit(prose(2) + '<form><input type="email"><input type="password"></form>'),
    ).toMatchObject({ status: 'fail', evidence: { wall: 'password' } });
  });
});
