import { describe, expect, it } from 'vitest';
import { pageFacts, robotsTxtOf } from './page-facts.js';

/**
 * What a page action's targets say about its pages (AC queue 1), as the
 * nightly detectors store them (signals/library/detect.js).
 */

const pages = (targets, over = {}) => ({
  targetEntity: 'pages',
  targetCount: targets.length,
  targets,
  ...over,
});

describe('pageFacts', () => {
  it('reads the AI bots robots.txt blocks, and those a firewall refused', () => {
    const facts = pageFacts(
      pages([
        {
          id: 'https://site.example/pricing',
          label: 'https://site.example/pricing',
          checks: ['ai-crawler-access'],
          issues: [
            {
              check: 'ai-crawler-access',
              label: 'AI crawler access',
              evidence: {
                blockedBots: ['gptbot', 'claudebot'],
                bots: [
                  { key: 'gptbot', name: 'GPTBot', robots: 'blocked' },
                  { key: 'claudebot', name: 'ClaudeBot', robots: 'blocked' },
                  { key: 'perplexitybot', name: 'PerplexityBot', robots: 'allowed' },
                ],
                wafBlockedBots: ['perplexitybot'],
              },
            },
          ],
        },
      ]),
    );
    expect(facts).toMatchObject({
      pages: ['https://site.example/pricing'],
      total: 1,
      issues: ['AI crawler access'],
      bots: ['GPTBot', 'ClaudeBot'],
      firewall: ['PerplexityBot'],
    });
  });

  it('names blocked bots by key where the audit kept no names', () => {
    const facts = pageFacts(
      pages([{ id: '/pricing', issues: [{ check: 'x', evidence: { blockedBots: ['gptbot'] } }] }]),
    );
    expect(facts.bots).toEqual(['GPTBot']);
  });

  it('reads a broken page’s status and the page to redirect it to', () => {
    const facts = pageFacts(
      pages([
        {
          id: 'https://site.example/old',
          label: 'https://site.example/old',
          status: 404,
          redirectTo: 'https://site.example/new',
        },
      ]),
    );
    expect(facts.broken).toEqual({
      url: 'https://site.example/old',
      status: 404,
      redirectTo: 'https://site.example/new',
    });
  });

  it('reads the canonical tag’s problem', () => {
    const facts = pageFacts(
      pages([
        {
          id: 'https://site.example/a',
          label: 'https://site.example/a',
          issue: 'other_host',
          canonical: 'https://other.example/a',
        },
      ]),
    );
    expect(facts.canonical).toEqual({
      url: 'https://site.example/a',
      issue: 'other_host',
      canonical: 'https://other.example/a',
      to: null,
    });
  });

  it('keeps the structured data types, the oldest content and the fewest internal links', () => {
    const facts = pageFacts(
      pages([
        {
          id: '/a',
          issues: [
            {
              check: 'json-ld-relevance',
              label: 'Schema relevance',
              evidence: { types: ['Article'] },
            },
            { check: 'freshness', label: 'Freshness', evidence: { ageDays: 400 } },
            { check: 'internal-linking', label: 'Internal links', evidence: { internalLinks: 3 } },
          ],
        },
        {
          id: '/b',
          issues: [
            { check: 'json-ld-relevance', evidence: { types: ['Article', 'FAQPage'] } },
            { check: 'freshness', evidence: { ageDays: 900 } },
            { check: 'internal-linking', evidence: { internalLinks: 1 } },
          ],
        },
      ]),
    );
    expect(facts).toMatchObject({
      types: ['Article', 'FAQPage'],
      ageDays: 900,
      links: 1,
      issues: [
        'Schema relevance',
        'Freshness',
        'Internal links',
        'json-ld-relevance',
        'freshness',
        'internal-linking',
      ],
    });
  });

  it('counts the pages an action keeps only by id', () => {
    const facts = pageFacts(pages([{ id: 'https://site.example/a' }], { targetCount: 12 }));
    expect(facts).toMatchObject({ pages: ['https://site.example/a'], total: 12 });
  });

  it('reads Site Audit’s low scores, which name pages by address only', () => {
    const facts = pageFacts(
      pages([{ id: 'https://site.example/slow', label: 'https://site.example/slow' }]),
    );
    expect(facts).toMatchObject({ pages: ['https://site.example/slow'], issues: [] });
  });

  it('is null for an action about anything but pages, or naming none by address', () => {
    expect(
      pageFacts({ targetEntity: 'prompts', targets: [{ id: 'p1', label: 'Best CRM?' }] }),
    ).toBeNull();
    expect(pageFacts(pages([{ id: 'site', label: '' }]))).toBeNull();
    expect(pageFacts()).toBeNull();
  });
});

describe('robotsTxtOf', () => {
  it('is the site’s robots.txt, for a full address', () => {
    expect(robotsTxtOf('https://site.example/guides/crm')).toBe('https://site.example/robots.txt');
    expect(robotsTxtOf('/guides/crm')).toBeNull();
  });
});
