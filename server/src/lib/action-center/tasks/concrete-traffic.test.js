import { describe, expect, it } from 'vitest';
import { actionFacts, concreteTask } from './concrete.js';

/**
 * The AI traffic tasks name their pages, AI visits, platforms and Google
 * Analytics figures (AC queue 2, 12-10), from the traffic signals the night
 * stored, where before they named a page only when there was exactly one.
 */

const URL_A = 'https://site.example/pricing';
const URL_B = 'https://site.example/guides/crm';
const pages = (over = {}) => ({
  targetEntity: 'pages',
  targetCount: 2,
  targets: [
    { id: URL_A, label: URL_A },
    { id: URL_B, label: URL_B },
  ],
  ...over,
});
const slipping = (over = {}) => ({
  id: 's1',
  kind: 'ai_traffic_slipping',
  payload: {
    entity: 'pages',
    targets: [
      {
        id: URL_A,
        label: URL_A,
        before: 40,
        now: 12,
        engagedRate: 0.31,
        keyEvents: 2,
        keyRate: 0.05,
      },
    ],
    siteEngagedRate: 0.52,
    siteKeyRate: 0.09,
    referrals: [
      {
        page: URL_A,
        sessions: 12,
        before: 40,
        platforms: [
          { platform: 'chatgpt.com', sessions: 9, before: 30 },
          { platform: 'perplexity.ai', sessions: 3, before: 10 },
        ],
      },
    ],
    ...over,
  },
});
const task = (key, facts, locale = 'en') => concreteTask(key, facts, locale);

describe('the AI traffic tasks', () => {
  const facts = actionFacts(pages(), [slipping()]);

  it('read the AI visits to the pages, how they moved and from where', () => {
    expect(task('analyze_ai_traffic', facts)).toEqual({
      title: 'Read the AI visits to /pricing and /guides/crm',
      where: 'AI Referral Traffic',
      how: [
        'AI visits to /pricing fell from 40 to 12',
        'Most came from ChatGPT and Perplexity',
        'Check whether the other pages moved the same way',
      ],
      doneWhen: 'You know how AI visits to /pricing and /guides/crm changed, and from where.',
    });
  });

  it('compare what AI visitors do with the whole site, in Google Analytics', () => {
    expect(task('analyze_ga4_outcomes', facts).how).toEqual([
      '31% of AI visits to /pricing engaged, against 52% across the site',
      '/pricing had 2 key events from AI visits: 5 per 100 visits, against 9 across the site',
      'Note where AI visitors leave, and what they click first',
    ]);
    expect(task('improve_cta_path', facts).how).toContain(
      'Aim for the site’s 9 key events per 100 visits: /pricing has 5',
    );
  });

  it('check the same figures again after the change', () => {
    expect(task('validate_ai_traffic', facts).how[0]).toBe(
      'Compare with the 12 AI visits /pricing has now',
    );
    expect(task('validate_ga4', facts).how[0]).toBe(
      'Compare with the 2 key events /pricing has now',
    );
  });

  it('write the figures in the locale’s digits', () => {
    const fine = actionFacts(pages(), [
      slipping({
        siteEngagedRate: 0.525,
        targets: [{ id: URL_A, label: URL_A, engagedRate: 0.315 }],
      }),
    ]);
    expect(task('analyze_ga4_outcomes', fine, 'de').how[0]).toContain('31,5');
  });

  it('name the prompts naming the pages as their target URL', () => {
    const cited = actionFacts(pages(), [
      slipping({
        citablePrompts: [{ id: 'p1', text: 'best crm pricing' }],
        citablePromptsTotal: 4,
      }),
    ]);
    expect(cited.prompt).toBe('best crm pricing');
    expect(cited.more).toBe(3);
    // Several pages: still the pages, not "find your page".
    expect(task('identify_target_pages', cited).title).toBe(
      'Confirm the pages to work on: /pricing and /guides/crm',
    );
  });

  it('leave out what a snippet-only page doesn’t measure', () => {
    const snippet = actionFacts(pages(), [
      {
        id: 's2',
        kind: 'ai_traffic_drop',
        payload: { targets: [{ id: URL_A, label: URL_A, before: 50, now: 20 }] },
      },
    ]);
    expect(task('analyze_ga4_outcomes', snippet).how).toEqual([
      'Note where AI visitors leave, and what they click first',
    ]);
    expect(task('improve_cta_path', snippet).how).not.toContain(expect.stringContaining('per 100'));
  });

  it('review a bridge link plan, pair by pair', () => {
    const bridge = actionFacts(
      pages({
        linkPairs: [
          {
            from: URL_A,
            to: 'https://site.example/plans',
            anchor: 'Plans and prices',
            reason: 'converts',
          },
          { from: URL_B, to: 'https://site.example/demo', anchor: null, reason: 'sales_page' },
        ],
      }),
      [{ id: 's3', kind: 'bridge_link_gap', payload: { siteKeyRate: 0.04 } }],
    );
    expect(task('review_link_plan', bridge)).toEqual({
      title: 'Review the suggested links, starting on /pricing',
      where: URL_A,
      how: [
        'On /pricing, add a link to /plans',
        'Use link text such as “Plans and prices”',
        '/plans turns visits into key events better than most of your pages',
        'Check the other suggested link the same way, and drop it if it doesn’t fit',
      ],
      doneWhen: 'You have kept the suggested links that fit, and dropped the rest.',
    });
  });

  it('update several pages with no prompt to answer, by name', () => {
    expect(task('optimize_content', actionFacts(pages(), []))).toMatchObject({
      title: 'Update /pricing and /guides/crm so AI can quote them',
      where: URL_A,
    });
  });

  it('name the prompts a product page group’s products are asked in', () => {
    const products = actionFacts(
      {
        targetEntity: 'pages',
        targetCount: 1,
        targets: [{ id: URL_A, label: 'Kettle' }],
        pages: [URL_A],
        products: [
          { url: URL_A, askedIn: ['best gooseneck kettle'] },
          { url: URL_B, askedIn: ['not in this group'] },
        ],
      },
      [],
    );
    expect(products.prompts).toEqual(['best gooseneck kettle']);
  });

  it('name nothing without an AI traffic signal', () => {
    const none = actionFacts(pages(), []);
    for (const key of [
      'analyze_ai_traffic',
      'analyze_ga4_outcomes',
      'validate_ga4',
      'review_link_plan',
    ]) {
      expect(task(key, none)).toBeNull();
    }
  });
});
