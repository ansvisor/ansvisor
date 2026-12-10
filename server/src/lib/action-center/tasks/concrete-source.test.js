import { describe, expect, it } from 'vitest';
import g18 from '../definitions/g18-earn-third-party-presence.js';
import g19 from '../definitions/g19-earn-third-party-citations.js';
import { actionFacts, concreteTask } from './concrete.js';

/**
 * The third-party source tasks name the site, the role it plays, how many
 * AI answers to the brand's prompts cite it and name the brand, the
 * competitor named there, its cited pages and the prompts they answer (AC
 * queue 4, 12-10). Requests go through the site's own pages: no step names
 * a person or an address to write to.
 */

const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '11111111-1111-4111-8111-111111111112';
const payload = {
  targetEntity: 'sources',
  targetCount: 3,
  targets: [
    { id: 'reviews.example', label: 'reviews.example' },
    { id: 'forum.example', label: 'forum.example' },
    { id: 'news.example', label: 'news.example' },
  ],
};
const signal = (kind, extra = {}) => ({
  id: 's1',
  kind,
  current_value: 14,
  previous_value: kind === 'third_party_citation_gap' ? 2 : 0,
  change_value: 9,
  payload: {
    domain: 'reviews.example',
    prompts: 4,
    results: 14,
    role: 'review',
    exampleUrls: [
      { url: 'https://www.reviews.example/best-crm-2026/', answers: 8 },
      { url: 'https://reviews.example/crm/agencies', answers: 3 },
    ],
    examplePrompts: [
      { id: P1, text: 'best crm for agencies', answers: 6 },
      { id: P2, text: 'agency crm pricing', answers: 2 },
    ],
    ...extra,
  },
});
const work = {
  prompts: [],
  pages: [],
  targetPages: [],
  sourceRival: { name: 'Rival One', answers: 7, read: 12 },
};
const task = (key, facts, locale = 'en') => concreteTask(key, facts, locale);
const text = (out) => [out.title, out.where, ...out.how, out.doneWhen].join(' | ');

describe('third-party source steps (G18)', () => {
  const facts = actionFacts(payload, [signal('competitor_winning_source')], work);

  it('says how answers use the site, and who is named there', () => {
    expect(task('analyze_third_party_sources', facts)).toEqual({
      title: 'See how AI answers use reviews.example',
      where: 'https://www.reviews.example/best-crm-2026/',
      how: [
        'reviews.example is cited in 14 AI answers to your prompts: none names you, and a competitor is named in 9',
        'Rival One is named in 7 of the 12 latest answers citing reviews.example',
        'The pages AI cites there most: reviews.example/best-crm-2026 and reviews.example/crm/agencies',
        'Read the answers to “best crm for agencies” and “agency crm pricing” that cite it',
        'Then do the same for the other 2 sites',
      ],
      doneWhen: 'You know which pages on reviews.example AI cites, and what they say.',
    });
  });

  it('orders the sites, and reads what the site says about the competitor', () => {
    expect(task('identify_target_sources', facts).how[1]).toBe(
      'Then forum.example and news.example',
    );
    expect(task('analyze_competitor_content', facts)).toMatchObject({
      title: 'See what reviews.example says about Rival One',
      how: [
        'Open reviews.example/best-crm-2026 and find where it names Rival One',
        'List what they say about Rival One: facts, comparisons, prices, reviews',
        'Keep the three points you could match there',
      ],
    });
  });

  it('goes through the site’s own pages, by its role', () => {
    expect(task('identify_inclusion_path', facts).how[0]).toBe(
      'Check whether you have a listing on reviews.example: claim or create it, and ask customers for reviews the way the site allows',
    );
    expect(task('prepare_outreach', facts).how).toEqual([
      'Say what you would add, and how it helps its readers',
      'Name the page it would fit: reviews.example/best-crm-2026',
      'Plan to send it through the site’s own submission or contact page',
    ]);
    expect(task('execute_outreach', facts).title).toBe('Send your request to reviews.example');
    expect(task('validate_third_party_presence', facts)).toMatchObject({
      where: 'Citations',
      doneWhen: 'At least one AI answer citing reviews.example names you.',
    });
  });

  it('writes a step for every role, never a contact’s details', () => {
    for (const role of ['publication', 'community', 'social', 'review', 'reference', 'unknown']) {
      const f = actionFacts(payload, [signal('third_party_presence_gap', { role })], null);
      for (const key of [...g18.tasks, ...g19.tasks]) {
        if (key === 'measure_action_outcome') continue;
        const out = task(key, f);
        if (!out) continue;
        expect(text(out)).not.toMatch(/@|\{|\}|undefined|null/);
      }
      expect(task('identify_inclusion_path', f).how[0]).toBeTruthy();
      expect(task('prepare_contribution', f).how[0]).toBeTruthy();
    }
  });
});

describe('third-party source steps (G19)', () => {
  const facts = actionFacts(
    payload,
    [signal('third_party_citation_gap', { role: 'community' })],
    null,
  );

  it('counts the answers that name the brand, and asks for more', () => {
    expect(task('analyze_third_party_sources', facts).how[0]).toBe(
      'reviews.example is cited in 14 AI answers to your prompts, and you are named in 2 of them',
    );
    expect(task('validate_third_party_citation', facts).doneWhen).toBe(
      'More than 2 AI answers citing reviews.example name you.',
    );
    expect(task('identify_citation_gaps', facts)).toMatchObject({
      title: 'Find the pages on reviews.example that leave you out',
      where: 'https://www.reviews.example/best-crm-2026/',
    });
    expect(task('strengthen_reference_asset', facts).how[0]).toBe(
      'Add facts, figures and comparisons reviews.example could quote',
    );
    expect(task('prepare_contribution', facts).how).toEqual([
      'Draft a helpful answer to the top thread, saying who you are',
      'Make it answer “best crm for agencies”',
    ]);
  });

  it('names the site with no stored pages or prompts', () => {
    const bare = actionFacts(
      { targetEntity: 'sources', targetCount: 1, targets: [{ id: 'reviews.example' }] },
      [{ id: 's', kind: 'authority_citation_gap', payload: {} }],
      null,
    );
    const analyze = task('analyze_third_party_sources', bare);
    expect(analyze.where).toBe('https://reviews.example');
    expect(analyze.how).toEqual(['Read the answers that cite it, and what they quote from it']);
    expect(task('identify_inclusion_path', bare).how[0]).toBe(
      'Look for how a brand gets onto it: a listing, a contributor page or a page comparing options',
    );
    expect(task('validate_third_party_citation', bare).how).toEqual([
      'Wait two weeks after your changes on reviews.example',
    ]);
  });

  it('writes the steps in the brand’s language', () => {
    const de = task('analyze_third_party_sources', facts, 'de');
    expect(de.title).toContain('reviews.example');
    expect(de.how[0]).toContain('14');
    expect(task('analyze_third_party_sources', facts, 'tr').title).toContain('reviews.example');
  });
});
