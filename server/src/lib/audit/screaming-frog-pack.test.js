import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as cheerio from 'cheerio';
import { auditContextOf } from './html-context.js';
import { runSignals } from './engine.js';
import { RUBRIC_VERSION, signalsByKey } from './rubric.js';
import { signalRegistry } from './signals/index.js';
import { LLM_SIGNAL_KEYS } from './llm-signals.js';
import { FIXTURE, frame } from './audit-fixture.js';

vi.mock('./llm-verdicts.js', () => ({ readVerdicts: vi.fn(), saveVerdicts: vi.fn() }));
vi.mock('../ai-provider.js', () => ({ resolveModel: (model) => ({ model }) }));

/**
 * The Screaming Frog pack (integrations/screaming-frog) restates Site Audit's
 * deterministic signals as a Custom JavaScript snippet and Custom Extraction
 * rules. These tests fail when the rubric or a covered rule changes, so the
 * pack is updated in the same pull request.
 */

const pack = (file) => new URL(`../../../../integrations/screaming-frog/${file}`, import.meta.url);
const manifest = JSON.parse(readFileSync(pack('signals.json'), 'utf8'));
const snippet = readFileSync(pack('ansvisor-ai-readiness.js'), 'utf8');
const readme = readFileSync(pack('README.md'), 'utf8');

const COVERAGE = ['snippet', 'screaming-frog', 'none'];
const evaluators = Object.fromEntries(signalRegistry.map((s) => [s.key, s]));
/**
 * A short hash of a signal's evaluator as written in signals/{category}.js,
 * from its key to the end of its object.
 */
function ruleHash(key) {
  const file = new URL(`./signals/${signalsByKey[key].category}.js`, import.meta.url);
  const source = readFileSync(file, 'utf8');
  const start = source.indexOf(`key: '${key}',`);
  const end = source.indexOf('\n};', start);
  if (start === -1 || end === -1) return null;
  return createHash('sha256').update(source.slice(start, end)).digest('hex').slice(0, 12);
}

/**
 * Just enough of the browser DOM for the snippet, over a Cheerio parse (the
 * parser Site Audit reads pages with): Screaming Frog runs it in Chromium.
 */
function documentOf(html) {
  const $ = cheerio.load(html);
  const wrapped = new WeakMap();
  const isElement = (node) => ['tag', 'script', 'style'].includes(node.type);
  const wrap = (node) => {
    if (!node) return null;
    if (!wrapped.has(node)) {
      wrapped.set(node, {
        nodeType: isElement(node) ? 1 : node.type === 'text' ? 3 : 8,
        tagName: isElement(node) ? node.name.toUpperCase() : undefined,
        nodeValue: node.type === 'text' ? node.data : null,
        get childNodes() {
          return (node.children ?? []).map(wrap);
        },
        get children() {
          return (node.children ?? []).filter(isElement).map(wrap);
        },
        get textContent() {
          return $(node).text();
        },
        getAttribute: (name) => node.attribs?.[name] ?? null,
        querySelector: (selector) => wrap($(node).find(selector)[0]),
        querySelectorAll: (selector) => $(node).find(selector).toArray().map(wrap),
        closest: (selector) => wrap($(node).closest(selector)[0]),
      });
    }
    return wrapped.get(node);
  };
  return {
    body: wrap($('body')[0]),
    querySelector: (selector) => wrap($(selector)[0]),
    querySelectorAll: (selector) => $(selector).toArray().map(wrap),
  };
}

/** The snippet's values on a page, by signal key. */
function runSnippet(url, html) {
  const values = new Function('document', 'location', 'seoSpider', snippet)(
    documentOf(html),
    new URL(url),
    { data: (value) => value },
  );
  return values.map((value) => {
    const match = /^([a-z0-9-]+): (pass|warn|fail|na) \((.*)\)$/.exec(value);
    expect(match, value).not.toBeNull();
    return { key: match[1], status: match[2], seen: match[3] };
  });
}

const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString();

const RICH = `<!doctype html><html lang="en"><head>
<title>How to brew pour-over coffee at home</title>
<meta name="description" content="${'A clear guide to brewing pour-over coffee at home, with the gear, ratios and timing you need. '.slice(0, 120)}">
<meta name="viewport" content="width=device-width">
<meta name="author" content="Jane Doe">
<meta property="og:title" content="Pour-over"><meta property="og:description" content="Guide">
<meta property="og:image" content="https://example.com/a.jpg"><meta property="og:type" content="article">
<meta property="og:site_name" content="Example Coffee">
<meta name="twitter:card" content="summary"><meta name="twitter:image" content="https://example.com/a.jpg">
<link rel="canonical" href="https://example.com/guide">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[
 {"@type":"Organization","name":"Example Coffee"},
 {"@type":"Article","headline":"Pour-over","author":{"@type":"Person","name":"Jane Doe"},"datePublished":"${daysAgo(30)}"},
 {"@type":"WebPage","mainEntity":{"@type":"FAQPage","mainEntity":[{"@type":"Question","name":"A?"},{"@type":"Question","name":"B?"}]}}
]}</script>
</head><body>
<header><nav><a href="/">Home</a><a href="/shop">Shop</a><a href="/blog">Blog</a><a href="https://example.com/about">About</a><a href="/contact">Contact</a></nav></header>
<main><article>
<h1>How to brew pour-over coffee at home</h1>
<p>By Jane Doe. Brewing takes 3 minutes, 20 grams and 94% of patience, says <a href="https://www.sca.coffee/">the SCA</a> and <a href="https://en.wikipedia.org/wiki/Coffee">Wikipedia</a>.</p>
<h2>What you need</h2><ul><li>A dripper</li><li>A filter</li><li>Beans</li></ul>
<h3>Optional gear</h3><p>A scale helps.</p>
<h2>Ratios</h2><table><thead><tr><th>Cups</th><th>Grams</th></tr></thead><tbody><tr><td>1</td><td>20</td></tr></tbody></table>
<h2>Watch</h2><iframe src="https://www.youtube-nocookie.com/embed/abc"></iframe>
<img src="https://example.com/a.jpg" alt="A dripper"><img src="https://example.com/b.jpg" alt=""><img src="https://example.com/c.jpg" role="Presentation">
<img src="http://example.com/d.jpg" alt="Beans">
<svg><title>Icon</title></svg><script>var hidden = "not text";</script>
<blockquote>Taste is the only rule.</blockquote>
</article></main>
<footer><a href="/privacy-policy">Privacy</a><a href="/terms">Terms</a><a href="mailto:hi@example.com">Mail</a><a href="https://twitter.com/x">X</a></footer>
</body></html>`;

const SPARSE = `<!doctype html><html><head>
<title>Example Coffee</title><title>Second</title>
<meta name="description" content="Too short.">
<meta property="og:site_name" content="Example Coffee"><meta property="og:title" content="X">
<meta name="twitter:card" content="summary"><meta name="viewport" content="">
<script type="application/ld+json">{ not json</script>
<script type="application/ld+json">{"@type":"Thing","dateModified":"${daysAgo(1000)}"}</script>
</head><body>
<h1>Short</h1><h1>Another heading</h1><h3>Skipped a level</h3><h2>One</h2>
<ol><li>a</li><li>b</li></ol><table><tr><td>1</td></tr></table>
<img src="/a.jpg"><img src="/b.jpg" alt="B"><img src="/c.jpg" aria-hidden="TRUE">
<time datetime="not a date">Soon</time>
<p>Written by someone. Contact us at team@example.com for 12 offers, 30% off, $5 each.</p>
<a href="/terms-of-service">Terms</a><a href="#top">Top</a><a href="javascript:void(0)">JS</a><a href="https://other.example.org/">Elsewhere</a>
</body></html>`;

const PAGES = [
  ['https://example.com/coffee', frame(FIXTURE)],
  [
    'https://example.com/landing',
    readFileSync(new URL('../__fixtures__/page-import/landing-page.html', import.meta.url), 'utf8'),
  ],
  ['https://example.com/guide', RICH],
  ['http://example.com/old', SPARSE],
  ['https://example.com/empty', '<html><head></head><body></body></html>'],
];

describe('Screaming Frog pack', () => {
  it('lists every rubric signal once, in rubric order, for the current rubric version', () => {
    expect(
      manifest.rubricVersion,
      'The rubric version changed: check integrations/screaming-frog against the new rules, then update rubricVersion in signals.json.',
    ).toBe(RUBRIC_VERSION);
    expect(manifest.signals.map((s) => s.key)).toEqual(Object.keys(signalsByKey));
    for (const signal of manifest.signals) {
      expect(COVERAGE, signal.key).toContain(signal.coverage);
      expect(signal.note, signal.key).toMatch(/\S/);
    }
  });

  it('leaves model-judged and lookup signals out', () => {
    const coverage = Object.fromEntries(manifest.signals.map((s) => [s.key, s.coverage]));
    for (const key of [...LLM_SIGNAL_KEYS, 'brand-entity']) expect(coverage[key], key).toBe('none');
  });

  it('notices when a covered rule changes', () => {
    for (const signal of manifest.signals.filter((s) => s.coverage !== 'none')) {
      expect(evaluators[signal.key], `${signal.key} has no rule in signals/`).toBeDefined();
      expect(
        signal.ruleHash,
        `The rule for ${signal.key} changed: update the pack to match it, then set its ruleHash in signals.json to the new value.`,
      ).toBe(ruleHash(signal.key));
    }
  });

  it('returns one value per snippet signal, in the order signals.json lists them', () => {
    const covered = manifest.signals.filter((s) => s.coverage === 'snippet').map((s) => s.key);
    expect(covered.length).toBeGreaterThanOrEqual(12);
    expect(runSnippet(...PAGES[0]).map((v) => v.key)).toEqual(covered);
  });

  it('gives the same verdict as Site Audit on every covered signal', async () => {
    for (const [url, html] of PAGES) {
      const server = await runSignals(
        auditContextOf({ url, html, statusCode: 200, robotsTxt: null, llmsTxt: null }),
      );
      const statusOf = Object.fromEntries(server.map((s) => [s.key, s.status]));
      for (const value of runSnippet(url, html)) {
        expect(`${url} ${value.key}: ${value.status}`).toBe(
          `${url} ${value.key}: ${statusOf[value.key]}`,
        );
      }
    }
  });

  it('exercises pass, warn and fail across the fixtures', async () => {
    const seen = new Set(
      PAGES.flatMap(([url, html]) => runSnippet(url, html).map((v) => v.status)),
    );
    expect([...seen].sort()).toEqual(['fail', 'na', 'pass', 'warn']);
  });

  it('points every extraction rule at a covered signal and documents every covered signal', () => {
    const coverage = Object.fromEntries(manifest.signals.map((s) => [s.key, s.coverage]));
    for (const rule of manifest.customExtraction) {
      expect(['snippet', 'screaming-frog'], rule.name).toContain(coverage[rule.signal]);
      expect(['XPath', 'Regex'], rule.name).toContain(rule.type);
      expect(readme, rule.name).toContain(rule.expression.replaceAll('|', '\\|'));
    }
    for (const signal of manifest.signals.filter((s) => s.coverage !== 'none'))
      expect(readme, signal.key).toContain(`\`${signal.key}\``);
  });
});
