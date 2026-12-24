import { describe, expect, it } from 'vitest';
import { trafficFacts } from './traffic-facts.js';

/**
 * What an AI traffic action's signals say about its pages (AC queue 2), as
 * the detector and the traffic evidence store them (signals/library/detect.js,
 * signals/record.js).
 */

const URL_A = 'https://site.example/pricing';
const pages = (over = {}) => ({
  targetEntity: 'pages',
  targetCount: 2,
  targets: [
    { id: URL_A, label: URL_A },
    { id: 'https://site.example/guides/crm', label: 'https://site.example/guides/crm' },
  ],
  ...over,
});
const slipping = (over = {}) => ({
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
        keyEventsBefore: 5,
        keyRate: 0.05,
      },
    ],
    siteEngagedRate: 0.52,
    siteKeyRate: 0.09,
    ...over,
  },
});

describe('trafficFacts', () => {
  it("reads the first page's visits, rates and the site's, from the detector", () => {
    expect(trafficFacts(pages(), [slipping()])).toMatchObject({
      visits: { now: 12, before: 40 },
      engaged: 0.31,
      siteEngaged: 0.52,
      keyRate: 0.05,
      siteKeyRate: 0.09,
      keyEvents: 2,
      keyEventsBefore: 5,
      platforms: [],
      citable: [],
      links: [],
    });
  });

  it('takes the evidence’s visits and platforms where it has the page, by path', () => {
    const facts = trafficFacts(pages(), [
      slipping({
        referrals: [
          {
            page: '/pricing/',
            sessions: 14,
            before: 44,
            platforms: [
              { platform: 'chatgpt.com', sessions: 9, before: 30 },
              { platform: 'perplexity.ai', sessions: 5, before: 10 },
              { platform: 'gemini.google.com', sessions: 0, before: 4 },
              // A name the source list doesn't have: the snippet's beacon is public.
              { platform: 'evil.example', sessions: 3, before: 0 },
              { platform: 'constructor', sessions: 3, before: 0 },
              { platform: 'unknown', sessions: 2, before: 0 },
            ],
          },
        ],
        citablePrompts: [
          { id: 'p1', text: 'best crm pricing' },
          { id: 'p1', text: 'best crm pricing' },
          { id: 'p2', text: '' },
        ],
        citablePromptsTotal: 6,
      }),
    ]);
    expect(facts.visits).toEqual({ now: 14, before: 44 });
    expect(facts.platforms).toEqual(['ChatGPT', 'Perplexity']);
    expect(facts.citable).toEqual([{ id: 'p1', text: 'best crm pricing' }]);
    expect(facts.citableTotal).toBe(6);
  });

  it('reads a page opportunity, named by its landing page', () => {
    const facts = trafficFacts(
      { targetEntity: 'pages', targetCount: 1, targets: [{ id: '/pricing', label: '/pricing' }] },
      [
        {
          kind: 'page_opportunity',
          payload: {
            landingPage: '/pricing',
            referrals: [{ page: '/pricing', sessions: 30, before: 0, platforms: [] }],
          },
        },
      ],
    );
    expect(facts.visits).toEqual({ now: 30, before: 0 });
  });

  it('keeps a bridge links action’s pairs, with an address at each end', () => {
    const facts = trafficFacts(
      pages({
        linkPairs: [
          { from: URL_A, to: 'https://site.example/plans', anchor: 'Plans', reason: 'converts' },
          { from: URL_A, to: '', anchor: null, reason: 'sells' },
        ],
      }),
      [{ kind: 'bridge_link_gap', payload: { siteKeyRate: 0.04 } }],
    );
    expect(facts.links).toEqual([
      { from: URL_A, to: 'https://site.example/plans', anchor: 'Plans', reason: 'converts' },
    ]);
    expect(facts.siteKeyRate).toBe(0.04);
  });

  it('leaves out what a snippet-only page doesn’t measure', () => {
    const snippet = {
      kind: 'ai_traffic_drop',
      payload: { targets: [{ id: URL_A, label: URL_A, before: 50, now: 20 }] },
    };
    expect(trafficFacts(pages(), [snippet])).toMatchObject({
      visits: { now: 20, before: 50 },
      engaged: null,
      keyRate: null,
      siteKeyRate: null,
      keyEvents: null,
    });
  });

  it('is null with no AI traffic signal, or for an action not about pages', () => {
    expect(trafficFacts(pages(), [{ kind: 'structured_data_issue', payload: {} }])).toBeNull();
    expect(trafficFacts({ targetEntity: 'prompts', targets: [] }, [slipping()])).toBeNull();
    expect(trafficFacts()).toBeNull();
  });
});
