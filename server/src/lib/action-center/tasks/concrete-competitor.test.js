import { describe, expect, it } from 'vitest';
import { actionFacts, concreteTask } from './concrete.js';

/**
 * The competitor tasks name the competitor, how far ahead it is, the prompt
 * it leads most on, the sources cited in the answers it wins, its pages'
 * events and the brand's page for that prompt (AC queue 3, 12-10). Before,
 * they named nothing without a prompt's text.
 */

const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '11111111-1111-4111-8111-111111111112';
const payload = {
  targetEntity: 'competitors',
  targetCount: 1,
  targets: [{ id: 'c1', label: 'Rival One' }],
  competitorNames: ['Rival One'],
};
const evidence = {
  competitorName: 'Rival One',
  positions: [
    {
      promptId: P1,
      promptText: 'best crm for agencies',
      platform: 'chatgpt-web',
      competitor: { now: 1.5, before: 2 },
      you: { now: null, before: 4 },
    },
    {
      promptId: P2,
      promptText: 'agency crm pricing',
      platform: 'perplexity-web',
      competitor: { now: 2, before: 2 },
      you: { now: 4, before: 3 },
    },
  ],
  winningSources: [
    { domain: 'reviews.example', answers: 7, answersRead: 12 },
    { domain: 'forum.example', answers: 4, answersRead: 12 },
  ],
  pageEvents: [
    {
      kind: 'changed',
      at: '2026-12-02T10:00:00Z',
      url: 'https://rival.example/pricing',
      detail: { gained: [{ key: 'faq', label: 'FAQ schema' }], lost: [] },
    },
  ],
};
const signal = (over = {}) => ({
  id: 's1',
  kind: 'competitor_leads',
  previous_value: 40,
  current_value: 95,
  payload: { ...evidence, ...over },
});
const work = (targetPages = []) => ({ prompts: [], siteType: null, pages: [], targetPages });
const task = (key, facts, locale = 'en') => concreteTask(key, facts, locale);

describe('the competitor tasks', () => {
  const facts = actionFacts(payload, [signal()], work());

  it('see where it is named ahead of you: how far, and on which prompt', () => {
    expect(task('analyze_competitor_visibility', facts).how.slice(0, 2)).toEqual([
      'Rival One has 95 mentions in AI answers, you have 40',
      'In the answers to “best crm for agencies” on ChatGPT, Rival One is named at position 1.5 on average, and you aren’t named',
    ]);
  });

  it('name the sources cited in the answers it wins, and pick the first', () => {
    expect(task('analyze_competitor_citations', facts)).toMatchObject({
      title: 'See which sources cite Rival One and not you',
      where: 'Citations',
    });
    expect(task('analyze_competitor_citations', facts).how[0]).toBe(
      'reviews.example and forum.example are cited most in the answers that name Rival One and not you',
    );
    expect(task('identify_citation_gaps', facts).title).toBe(
      'Find what reviews.example and forum.example say about Rival One and not you',
    );
    expect(task('identify_target_sources', facts)).toEqual({
      title: 'Pick the sources to win first, starting with reviews.example',
      where: 'https://reviews.example',
      how: [
        'reviews.example is cited in 7 of the 12 answers that name Rival One and not you',
        'Then forum.example',
        'Note what kind of site each is: a publication, a review site, a forum or a reference',
      ],
      doneWhen: 'You have the sources to work on, in order.',
    });
  });

  it('read what changed on its pages lately', () => {
    expect(task('analyze_competitor_content', facts).how).toContain(
      'Rival One changed /pricing on Dec 2, adding FAQ schema',
    );
  });

  it('start with the prompt it leads most on', () => {
    expect(task('prioritize_targets', facts)).toMatchObject({
      title: 'Start with “best crm for agencies”, where Rival One leads most',
      how: [
        'In the answers to “best crm for agencies” on ChatGPT, Rival One is named at position 1.5 on average, and you aren’t named',
        'Then the other prompt where it leads',
      ],
    });
  });

  it('compare with the figures it opened with', () => {
    expect(task('validate_competitive_gap', facts).how).toContain(
      'Compare with when the action opened: Rival One has 95 mentions in AI answers, you have 40',
    );
  });

  it('name the brand’s page for the first prompt, as its Target URLs do', () => {
    const page = 'https://site.example/guides/crm';
    const mapped = actionFacts(
      payload,
      [signal()],
      work([{ prompt: 'best crm for agencies', url: page }]),
    );
    expect(mapped.page).toBe(page);
    expect(task('strengthen_reference_asset', mapped)).toEqual({
      title: 'Make /guides/crm the page sources can cite on “best crm for agencies”',
      where: page,
      how: [
        'Add the facts and comparisons reviews.example and forum.example cite Rival One for',
        'Keep it public, current and easy to quote, then publish it',
      ],
      doneWhen: '/guides/crm has facts a source can quote on “best crm for agencies”.',
    });
    expect(task('optimize_content', mapped).title).toBe(
      'Update /guides/crm to answer “best crm for agencies” and 1 related prompt',
    );
    // Another prompt's page is not this one's.
    expect(
      actionFacts(payload, [signal()], work([{ prompt: 'agency crm pricing', url: page }])).page,
    ).toBeNull();
  });

  it('name the competitor even with no prompt or evidence', () => {
    const bare = actionFacts(payload, [{ id: 's', kind: 'competitor_leads', payload: {} }]);
    expect(task('analyze_competitor_visibility', bare)).toEqual({
      title: 'See where Rival One is named ahead of you',
      where: 'Competitors',
      how: ['Open the prompts where Rival One is named and you aren’t'],
      doneWhen: 'You can list the prompts where Rival One is named and you aren’t.',
    });
    expect(task('analyze_competitor_citations', bare).how[0]).toBe(
      'Open the answers that name Rival One and not you',
    );
    expect(task('validate_competitive_gap', bare).title).toBe('Check the gap with Rival One again');
    for (const key of [
      'identify_target_sources',
      'strengthen_reference_asset',
      'prioritize_targets',
    ]) {
      expect(task(key, bare)).toBeNull();
    }
  });

  it('write positions and days the locale’s way', () => {
    const de = task('prioritize_targets', facts, 'de').how[0];
    expect(de).toContain('1,5');
    expect(task('analyze_competitor_content', facts, 'de').how.join(' ')).toContain('2. Dez');
  });

  it('name the competitor leading a high-value prompt (C05)', () => {
    const c05 = actionFacts(
      {
        targetEntity: 'prompts',
        targetCount: 1,
        targets: [{ id: P1, label: 'best crm for agencies', competitor: 'Rival One' }],
      },
      [{ id: 's5', kind: 'competitor_high_value_lead', payload: { targets: [] } }],
    );
    expect(c05.competitor).toBe('Rival One');
    expect(task('analyze_competitor_citations', c05).how).toContain(
      'Open the answers to “best crm for agencies” that name Rival One and not you',
    );
  });
});
