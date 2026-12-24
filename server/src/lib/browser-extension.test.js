import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { auditHtml } from '../../../packages/audit/index.js';
import { FIXTURE, frame } from './audit/audit-fixture.js';
import { auditContextOf } from './audit/html-context.js';
import { runSignals } from './audit/engine.js';
import { scoreAudit } from './audit/scorer.js';
import { signalsByKey } from './audit/rubric.js';
import {
  bundleAudit,
  manifestFor,
  STATIC_FILES,
} from '../../../integrations/browser-extension/build.mjs';

/** The browser extension (#3467): integrations/browser-extension. */
const root = new URL('../../../integrations/browser-extension/', import.meta.url);
const require = createRequire(import.meta.url);
const Report = require('../../../integrations/browser-extension/src/report.js');
const Vis = require('../../../integrations/browser-extension/src/visibility.js');
const { readPage, checkable } = require('../../../integrations/browser-extension/src/read-page.js');
const text = (path) => readFileSync(new URL(path, root), 'utf8');
const manifest = JSON.parse(text('manifest.json'));
const messages = JSON.parse(text('_locales/en/messages.json'));
const popup = text('popup.js');

const URL_ = 'https://trailhead-gear.com/blog/flat-feet';
const ROBOTS = 'User-agent: ClaudeBot\nDisallow: /\n\nUser-agent: PerplexityBot\nDisallow: /\n';
const prose = (sentence, n) => `<p>${sentence.repeat(n)}</p>`;
/** The page as served, and as a browser renders it once a script added a section. */
const RAW = frame(FIXTURE);
const RENDERED = RAW.replace(
  '</main>',
  `<h2>Our top picks</h2>${prose('The Arc tops our list for cushioning on long runs. ', 60)}</main>`,
);

afterEach(() => vi.restoreAllMocks());

describe('browser extension page check (#3467)', () => {
  it('scores the page as Site Audit does, comparing the served and rendered page', async () => {
    const fetcher = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network'));
    const input = { url: URL_, html: RENDERED, robotsTxt: ROBOTS, llmsTxt: null };
    const context = auditContextOf({ ...input, statusCode: 200 });
    context.rawPage = { html: RAW, from: 'no-js-fetch' };
    const signals = await runSignals(context);
    const report = await auditHtml({ ...input, rawHtml: RAW });

    expect(report).toMatchObject(scoreAudit(signals));
    for (const signal of signals)
      expect(report.signals.find((s) => s.key === signal.key)).toMatchObject(signal);
    const noJs = report.signals.find((s) => s.key === 'no-js-content');
    expect(noJs.status).not.toBe('na');
    expect(noJs.evidence.hiddenPercent).toBeGreaterThan(10);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('leaves the no-JavaScript check out without the served page', async () => {
    const report = await auditHtml({ url: URL_, html: RENDERED, robotsTxt: ROBOTS });
    expect(report.signals.find((s) => s.key === 'no-js-content')).toMatchObject({
      status: 'na',
      evidence: { note: 'Requires a live crawler response' },
    });
    await expect(auditHtml({ url: URL_, html: RENDERED, rawHtml: 42 })).rejects.toThrow('rawHtml');
  });

  it('groups the checks to fix by Site Audit category, worst first, with a fix each', async () => {
    const report = await auditHtml({
      url: URL_,
      html: RENDERED,
      rawHtml: RAW,
      robotsTxt: ROBOTS,
      llmsTxt: null,
    });
    const summary = Report.summarize(report, signalsByKey);

    expect(summary.categories.map((c) => c.key)).toEqual([
      'structure',
      'content',
      'authority',
      'eeat',
      'trust',
    ]);
    expect(summary.score).toBe(Math.round(report.totalScore * 100));
    expect(summary.band).toBe(Report.band(report.totalScore));
    const scored = report.signals.filter((s) => s.status !== 'na');
    expect(summary.applied).toBe(scored.length);
    expect(summary.passed).toHaveLength(scored.filter((s) => s.status === 'pass').length);

    for (const category of summary.categories) {
      expect(category.score).toBe(Report.pct(report.categoryScores[category.key].score));
      const ranks = category.issues.map((i) => (i.status === 'fail' ? 0 : 1));
      expect(ranks).toEqual([...ranks].sort());
      for (const issue of category.issues) {
        expect(signalsByKey[issue.key].category).toBe(category.key);
        expect(issue.fix.length).toBeGreaterThan(0);
        if (issue.detail) expect(messages[issue.detail.id]).toBeTruthy();
      }
    }

    const trust = summary.categories.find((c) => c.key === 'trust').issues;
    expect(trust.find((i) => i.key === 'ai-bot-access')).toMatchObject({
      status: 'fail',
      bots: ['PerplexityBot', 'ClaudeBot'],
      detail: { id: 'fixBotsBlocked', subs: ['PerplexityBot, ClaudeBot'] },
    });
    const noJs = summary.categories.find((c) => c.key === 'structure').issues;
    expect(noJs.find((i) => i.key === 'no-js-content')?.detail?.id).toBe('fixNoJs');

    // Only the checks that need a model or Wikidata are left to a full audit.
    const needFull = report.signals.filter((s) =>
      /Requires a (model assessment|Wikidata lookup)/.test(s.evidence?.note ?? ''),
    );
    expect(summary.fullAudit).toEqual(needFull.map((s) => s.label));
    expect(summary.fullAudit.length).toBeLessThan(20);
  });

  it('uses the score bands and fix lines of Site Audit', () => {
    expect([0.695, 0.4, 0.394, null].map(Report.band)).toEqual(['good', 'needsWork', 'poor', null]);
    expect(Report.firstSentence('Allow them. Then wait.')).toBe('Allow them.');
    expect(Report.firstSentence('No full stop')).toBe('No full stop');
  });
});

describe('browser extension page reading (#3467)', () => {
  it('reads only the page and its site files, without cookies', async () => {
    const calls = [];
    const answers = {
      'https://trailhead-gear.com/blog/flat-feet': [200, 'text/html', '<main>served</main>'],
      '/robots.txt': [200, 'text/plain', ROBOTS],
      '/llms.txt': [404, 'text/html', 'Not found'],
    };
    const fetch = vi.fn(async (path, init) => {
      calls.push([path, init]);
      const [status, type, body] = answers[path];
      return {
        ok: status < 400,
        status,
        headers: { get: () => type },
        text: async () => body,
      };
    });
    const globals = {
      fetch,
      location: { href: URL_ },
      document: {
        doctype: { name: 'html' },
        contentType: 'text/html',
        documentElement: { outerHTML: '<html><main>rendered</main></html>' },
      },
    };
    for (const [key, value] of Object.entries(globals)) vi.stubGlobal(key, value);
    try {
      expect(await readPage()).toEqual({
        url: URL_,
        contentType: 'text/html',
        html: '<!DOCTYPE html><html><main>rendered</main></html>',
        rawHtml: '<main>served</main>',
        rawStatus: 200,
        robotsTxt: ROBOTS,
        llmsTxt: null,
      });
    } finally {
      vi.unstubAllGlobals();
    }
    expect(calls.map(([path]) => path).sort()).toEqual(Object.keys(answers).sort());
    for (const [, init] of calls) expect(init).toMatchObject({ credentials: 'omit' });
  });

  it('takes a site file answered with an HTML page as missing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: { get: () => 'text/html; charset=utf-8' },
        text: async () => '<html>home</html>',
      })),
    );
    vi.stubGlobal('location', { href: URL_ });
    vi.stubGlobal('document', {
      doctype: null,
      contentType: 'text/html',
      documentElement: { outerHTML: '<html></html>' },
    });
    try {
      const page = await readPage();
      expect(page).toMatchObject({ robotsTxt: null, llmsTxt: null, rawHtml: '<html>home</html>' });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('checks web pages only', () => {
    expect(checkable(URL_)).toBe(true);
    expect(checkable('http://localhost:3000/')).toBe(true);
    for (const href of [
      'chrome://settings',
      'file:///Users/me/page.html',
      'https://chromewebstore.google.com/detail/x',
      'https://chrome.google.com/webstore/detail/x',
      'https://addons.mozilla.org/en-US/firefox/',
      'not a url',
    ])
      expect(checkable(href)).toBe(false);
  });
});

describe('browser extension visibility (#3467)', () => {
  it('compares the last 30 days with the 30 before', () => {
    expect(Vis.windows(Date.parse('2026-12-24T09:00:00Z'))).toEqual({
      current: { from: '2026-11-25', to: '2026-12-24' },
      previous: { from: '2026-10-26', to: '2026-11-24' },
    });
  });

  it('takes an https server, or http on this machine, and asks for that origin only', () => {
    expect(Vis.normalizeBase('app.ansvisor.com/dashboard')).toBe('https://app.ansvisor.com');
    expect(Vis.normalizeBase('http://localhost:3000/')).toBe('http://localhost:3000');
    expect(Vis.normalizeBase('http://ansvisor.example.com')).toBeNull();
    expect(Vis.normalizeBase('https://user:pw@ansvisor.example.com')).toBeNull();
    expect(Vis.normalizeBase('')).toBeNull();
    expect(Vis.originPattern('https://app.ansvisor.com')).toBe('https://app.ansvisor.com/*');
    expect(Vis.apiUrl('https://app.ansvisor.com', 'citations', { brand_id: 'b1', x: null })).toBe(
      'https://app.ansvisor.com/api/v1/citations?brand_id=b1',
    );
  });

  it("picks the brand the site was given, else the site's own", () => {
    const brands = [
      { id: 'demo', name: 'Demo', slug: 'demo', is_demo: true },
      { id: 'a', name: 'Arcline', slug: 'arcline' },
      { id: 't', name: 'Trailhead Gear', slug: 'trailhead-gear' },
    ];
    expect(Vis.hostName('shop.trailhead-gear.co.uk')).toBe('trailheadgear');
    expect(Vis.hostName('www.arcline.com.tr')).toBe('arcline');
    expect(Vis.brandForHost(brands, 'www.trailhead-gear.com')).toEqual({
      brand: brands[2],
      matched: true,
    });
    expect(Vis.brandForHost(brands, 'news.site.com', { 'news.site.com': 'a' }).brand.id).toBe('a');
    expect(Vis.brandForHost(brands, 'unrelated.org')).toEqual({ brand: brands[1], matched: false });
    expect(Vis.brandForHost([], 'x.com')).toEqual({ brand: null, matched: false });
  });

  it('builds the tab from the API answers, keeping the brand in the top five', () => {
    const competitors = ['A', 'B', 'C', 'D', 'E', 'F'].map((name, i) => ({
      name,
      ai_visibility_score: 60 - i * 5,
    }));
    const view = Vis.summarize({
      current: {
        brand: { name: 'Trailhead' },
        totals: { aiVisibilityScore: 20.4, totalMentions: 412, totalCitations: 96 },
      },
      previous: { totals: { aiVisibilityScore: 14.1, totalMentions: 425, totalCitations: 0 } },
      comparison: {
        brand: { name: 'Trailhead', ai_visibility_score: 20.4 },
        competitors,
        share_of_voice: { overall_sov_pct: 22.3 },
      },
      citations: {
        top_urls: [
          {
            url: 'https://www.trailhead-gear.com/blog/flat-feet/',
            total_citations: 14,
            results_citing: 11,
          },
        ],
      },
      pageUrl: `${URL_}?utm_source=x#top`,
    });
    expect(view).toMatchObject({
      brand: 'Trailhead',
      visibility: { value: 20.4, change: 6 },
      mentions: { value: 412, change: -3 },
      citations: { value: 96, change: null },
      shareOfVoice: 22.3,
      page: { citations: 14, answers: 11 },
    });
    expect(view.rivals.map((r) => [r.rank, r.name])).toEqual([
      [1, 'A'],
      [2, 'B'],
      [3, 'C'],
      [4, 'D'],
      [7, 'Trailhead'],
    ]);
    expect(Vis.summarize({ pageUrl: URL_ })).toMatchObject({
      visibility: { value: null, change: null },
      rivals: [],
      page: null,
    });
  });
});

describe('browser extension package (#3467)', () => {
  it('asks for the least it needs', () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions.sort()).toEqual(['activeTab', 'scripting', 'storage']);
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.optional_host_permissions).toEqual(['https://*/*', 'http://*/*']);
    for (const key of ['content_scripts', 'background', 'externally_connectable'])
      expect(manifest[key]).toBeUndefined();
    expect(manifestFor('chrome', manifest)).toBe(manifest);
    expect(manifestFor('firefox', manifest).browser_specific_settings.gecko.id).toBeTruthy();
  });

  it('sends the key only to the set server, and never writes HTML from data', () => {
    expect(popup.match(/\bfetch\(/g)).toHaveLength(1);
    expect(popup).toMatch(/Authorization: `Bearer \$\{apiKey\}`/);
    expect(popup).not.toMatch(/innerHTML|insertAdjacentHTML|eval\(/);
    expect(popup).toMatch(/permissions\.request\(\{ origins: \[Vis\.originPattern\(base\)\] \}\)/);
  });

  it('has every message it shows, and ships its files', () => {
    const used = new Set([
      ...[...popup.matchAll(/\bt\(\s*['"]([A-Za-z]+)['"]/g)].map((m) => m[1]),
      ...[...popup.matchAll(/['"](cat[A-Z][a-z]+|[a-z]+Title)['"]/g)].map((m) => m[1]),
      ...[...text('src/report.js').matchAll(/id: ['"]([A-Za-z]+)['"]/g)].map((m) => m[1]),
      ...[...JSON.stringify(manifest).matchAll(/__MSG_(\w+)__/g)].map((m) => m[1]),
    ]);
    for (const id of used) expect(messages[id], id).toBeTruthy();
    for (const file of STATIC_FILES) expect(existsSync(new URL(file, root)), file).toBe(true);
    for (const src of [...text('popup.html').matchAll(/src="([^"]+)"/g)].map((m) => m[1]))
      if (src !== 'audit.js') expect(STATIC_FILES).toContain(src);
  });

  it('runs the bundled rules in a browser, with no Node globals', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ansvisor-ext-'));
    try {
      const file = join(dir, 'audit.js');
      await bundleAudit(file);
      const { TextEncoder, TextDecoder, atob, btoa, queueMicrotask } = globalThis;
      const sandbox = { URL, TextEncoder, TextDecoder, Intl, atob, btoa, console, queueMicrotask };
      sandbox.self = sandbox;
      vm.createContext(sandbox);
      vm.runInContext(await readFile(file, 'utf8'), sandbox);
      const input = { url: URL_, html: RENDERED, rawHtml: RAW, robotsTxt: ROBOTS, llmsTxt: null };
      const inBrowser = await sandbox.AnsvisorAudit.auditHtml(input);
      const inNode = await auditHtml(input);
      expect(JSON.parse(JSON.stringify(inBrowser))).toEqual(JSON.parse(JSON.stringify(inNode)));
      expect(Object.keys(sandbox.AnsvisorAudit.signalsByKey)).toEqual(Object.keys(signalsByKey));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
