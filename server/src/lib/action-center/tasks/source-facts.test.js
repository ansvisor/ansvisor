import { describe, expect, it } from 'vitest';
import { RIVAL_SOURCE_KINDS, SOURCE_KINDS, sourceFacts } from './source-facts.js';

/**
 * What a third-party source action's signals say about its site (AC queue
 * 4): read from what the nightly pass stored, with no fetch and no model.
 */

const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '11111111-1111-4111-8111-111111111112';

const payload = (...domains) => ({
  targetEntity: 'sources',
  targetCount: domains.length,
  targets: domains.map((domain) => ({ id: domain, label: domain })),
});
const source = (kind, domain, extra = {}) => ({
  id: `s-${domain}`,
  kind,
  current_value: 14,
  previous_value: kind === 'third_party_citation_gap' ? 2 : 0,
  change_value: 9,
  payload: {
    domain,
    prompts: 4,
    results: 14,
    role: 'review',
    exampleUrls: [
      { url: 'https://reviews.example/a', answers: 8 },
      { url: 'not a page', answers: 5 },
      { url: 'https://reviews.example/b', answers: 3 },
      { url: 'https://reviews.example/c', answers: 2 },
      { url: 'https://reviews.example/d', answers: 1 },
    ],
    examplePrompts: [
      { id: P1, text: 'best crm for agencies', answers: 6 },
      { id: P1, text: 'best crm for agencies', answers: 6 },
      { id: P2, text: ' ', answers: 1 },
    ],
    ...extra,
  },
});

describe('sourceFacts', () => {
  it('reads nothing for an action not about sources, or with no source signal', () => {
    expect(sourceFacts(payload('reviews.example'), [])).toBeNull();
    expect(
      sourceFacts({ targetEntity: 'prompts' }, [source('third_party_presence_gap', 'a.example')]),
    ).toBeNull();
    expect(
      sourceFacts(payload('a.example'), [{ kind: 'competitor_leads', payload: {} }]),
    ).toBeNull();
    expect(SOURCE_KINDS.size).toBe(5);
    expect([...RIVAL_SOURCE_KINDS].every((kind) => SOURCE_KINDS.has(kind))).toBe(true);
  });

  it('names the first site, its figures, pages and prompts', () => {
    const facts = sourceFacts(
      payload('www.reviews.example', 'forum.example'),
      [
        source('competitor_cited_source', 'forum.example'),
        source('competitor_winning_source', 'reviews.example'),
      ],
      { sourceRival: { name: ' Rival One ', answers: 7, read: 12 } },
    );
    expect(facts).toEqual({
      domain: 'reviews.example',
      role: 'review',
      kind: 'rival',
      answers: 14,
      withBrand: 0,
      rivalOnly: 9,
      pages: [
        { url: 'https://reviews.example/a', answers: 8 },
        { url: 'https://reviews.example/b', answers: 3 },
        { url: 'https://reviews.example/c', answers: 2 },
      ],
      prompts: [{ id: P1, text: 'best crm for agencies' }],
      others: ['forum.example'],
      total: 2,
      rival: { name: 'Rival One', answers: 7, read: 12 },
    });
  });

  it('tells a site that never names the brand from one that rarely does', () => {
    expect(
      sourceFacts(payload('a.example'), [source('third_party_presence_gap', 'a.example')]).kind,
    ).toBe('absent');
    const rare = sourceFacts(payload('a.example'), [source('authority_citation_gap', 'a.example')]);
    expect(rare.kind).toBe('rare');
    expect(rare.rival).toBeNull();
  });

  it("keeps only an earnable role, and counts the action's sites", () => {
    const facts = sourceFacts({ ...payload('a.example'), targetCount: 6 }, [
      source('third_party_presence_gap', 'a.example', { role: 'commerce', exampleUrls: null }),
    ]);
    expect(facts.role).toBeNull();
    expect(facts.pages).toEqual([]);
    expect(facts.total).toBe(6);
  });

  it("falls back to the signal's site and figures", () => {
    const facts = sourceFacts({ targetEntity: 'sources' }, [
      {
        kind: 'third_party_citation_gap',
        payload: { domain: 'https://www.wiki.example/page', results: 30 },
      },
    ]);
    expect(facts.domain).toBe('wiki.example');
    expect(facts.answers).toBe(30);
    expect(facts.withBrand).toBeNull();
    expect(facts.total).toBe(1);
  });
});
