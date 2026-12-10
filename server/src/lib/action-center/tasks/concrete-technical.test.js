import { describe, expect, it } from 'vitest';
import { actionFacts, concreteTask } from './concrete.js';

/**
 * The technical and Site Audit tasks name their pages and what was found on
 * them (AC queue 1, 12-10), where before they named a page only when there
 * was exactly one, and nothing the audit found.
 */

const page = (path, over = {}) => ({
  id: `https://site.example${path}`,
  label: `https://site.example${path}`,
  ...over,
});
const action = (targets, count = targets.length) =>
  actionFacts({ targetEntity: 'pages', targetCount: count, targets }, []);
const task = (key, facts) => concreteTask(key, facts, 'en');

describe('the technical tasks', () => {
  it('lists the pages by path, the first three and how many more', () => {
    const facts = action(
      [page('/pricing'), page('/guides/crm'), page('/blog/a'), page('/blog/b')],
      6,
    );
    expect(task('identify_target_pages', facts)).toMatchObject({
      title: 'Confirm the pages to work on: /pricing, /guides/crm, /blog/a and 3 more',
      where: 'https://site.example/pricing',
    });
    expect(task('analyze_site_audit', facts).title).toBe(
      'Open the Site Audit results for /pricing, /guides/crm, /blog/a and 3 more',
    );
  });

  it('names the AI bots robots.txt blocks, and where to unblock them', () => {
    const blocked = page('/pricing', {
      issues: [
        {
          check: 'ai-crawler-access',
          label: 'AI crawler access',
          evidence: {
            bots: [
              { key: 'gptbot', name: 'GPTBot', robots: 'blocked' },
              { key: 'claudebot', name: 'ClaudeBot', robots: 'blocked' },
            ],
            wafBlockedBots: ['perplexitybot'],
          },
        },
      ],
    });
    expect(task('fix_crawler_access', action([blocked]))).toEqual({
      title: 'Let GPTBot and ClaudeBot crawl /pricing',
      where: 'https://site.example/robots.txt',
      how: [
        'In https://site.example/robots.txt, remove the Disallow rules for GPTBot and ClaudeBot',
        'Ask whoever runs your firewall or CDN to let PerplexityBot in',
        'Open /pricing without logging in and check that it loads',
      ],
      doneWhen: 'GPTBot and ClaudeBot can crawl /pricing.',
    });
  });

  it('asks to check robots.txt where a cited page was never crawled', () => {
    const { title, how } = task('fix_crawler_access', action([page('/docs', { citations: 4 })]));
    expect(title).toBe('Let AI crawlers reach /docs');
    expect(how[0]).toBe(
      'Check https://site.example/robots.txt for rules that keep AI crawlers out',
    );
  });

  it('names a broken page’s status and the working page to redirect it to', () => {
    const broken = page('/old', { status: 404, redirectTo: 'https://site.example/new' });
    expect(task('fix_broken_target', action([broken, page('/gone')]))).toMatchObject({
      title: 'Fix the cited pages that don’t load: /old and /gone',
      where: 'https://site.example/old',
      how: [
        'AI visitors to /old get a 404',
        'Redirect /old to https://site.example/new, the closest working page',
        'Do the same for the other pages',
      ],
    });
  });

  it('says what a canonical tag does wrong', () => {
    const other = page('/a', { issue: 'other_host', canonical: 'https://other.example/a' });
    expect(task('fix_canonical', action([other])).how).toEqual([
      'The canonical tag on /a points to https://other.example/a, on another site: point it to https://site.example/a',
    ]);
    const missing = page('/b', { issue: 'missing', canonical: null });
    expect(task('fix_canonical', action([missing])).how[0]).toBe(
      'Add a canonical tag to /b that points to https://site.example/b',
    );
    const redirect = page('/c', {
      issue: 'redirect',
      canonical: '/c-old',
      to: 'https://site.example/c',
    });
    expect(task('fix_canonical', action([redirect])).how[0]).toBe(
      'The canonical tag on /c points to a redirect: point it to https://site.example/c, where it ends',
    );
  });

  it('keeps the structured data the pages have, and names the failing checks', () => {
    const schema = page('/p', {
      issues: [
        { check: 'json-ld-validity', label: 'Valid JSON-LD', evidence: {} },
        { check: 'json-ld-relevance', label: 'Schema relevance', evidence: { types: ['Product'] } },
      ],
    });
    expect(task('fix_structured_data', action([schema])).how).toEqual([
      'Keep the Product markup the pages have, and make it valid',
      'Fix what Site Audit flags: Valid JSON-LD and Schema relevance',
      'Test /p in Google’s Rich Results Test',
    ]);
  });

  it('counts a page’s internal links, and how old the oldest page is', () => {
    const thin = page('/thin', {
      issues: [
        { check: 'internal-linking', label: 'Internal links', evidence: { internalLinks: 1 } },
      ],
    });
    expect(task('analyze_internal_links', action([thin])).how[0]).toBe('/thin has 1 internal link');
    const old = page('/old', {
      issues: [{ check: 'freshness', label: 'Freshness', evidence: { ageDays: 730 } }],
    });
    expect(task('identify_target_pages', action([old])).how).toContain(
      'The oldest was last updated 730 days ago',
    );
  });

  it('puts several pages in order, and leaves one alone', () => {
    expect(task('prioritize_targets', action([page('/a'), page('/b')])).title).toBe(
      'Put /a and /b in order, the most important first',
    );
    expect(task('prioritize_targets', action([page('/a')]))).toBeNull();
  });

  it('names nothing for an action that isn’t about pages', () => {
    const prompts = actionFacts(
      { targetEntity: 'sources', targetCount: 1, targets: [{ id: 'forum.example' }] },
      [],
    );
    for (const key of ['analyze_site_audit', 'fix_crawler_access', 'validate_technical_fix']) {
      expect(task(key, prompts)).toBeNull();
    }
  });
});
