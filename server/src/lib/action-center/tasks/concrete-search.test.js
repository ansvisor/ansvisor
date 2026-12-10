import { describe, expect, it, vi } from 'vitest';

// loadDefinitions reaches sources.js, which imports the admin client.
vi.mock('../../../config/supabase.js', () => ({ default: { from: vi.fn(), rpc: vi.fn() } }));

import { loadDefinitions } from '../definitions/index.js';
import { actionFacts, concreteTask } from './concrete.js';

/**
 * The search tasks name the Google searches or the AI fan-out searches an
 * action is about, what Search Console measured on them or how many of the
 * brand's prompts' answers ran them, the prompts they match and the page
 * those prompts target (AC queue 5, 12-10). Before, they named nothing.
 */

const P1 = '11111111-1111-4111-8111-111111111111';
const PROMPT = 'What is the best CRM for agencies?';
const gscTargets = [
  {
    id: 'crm for agencies',
    label: 'crm for agencies',
    impressions: 4200,
    clicks: 38,
    prompt: PROMPT,
    promptId: P1,
    position: 4.3,
    prevClicks: 120,
  },
  {
    id: 'agency crm pricing',
    label: 'agency crm pricing',
    prompt: 'How much does an agency CRM cost?',
  },
  { id: 'crm portal', label: 'crm portal' },
];
const gsc = (kind, targets = gscTargets, count = 5) =>
  actionFacts(
    { targetEntity: 'queries', targetCount: count, targets },
    [{ id: 's', kind, payload: { entity: 'queries', targets } }],
    {
      prompts: [{ id: P1, text: PROMPT }],
      pages: [],
      targetPages: [{ prompt: PROMPT, url: 'https://site.example/guides/crm' }],
    },
  );
const fanoutTargets = [
  { id: 'best crm 2026', label: 'best crm 2026', prompts: 4, answers: 9, competitorOnly: 6 },
  { id: 'crm comparison', label: 'crm comparison', prompts: 2 },
];
const fanout = (work) =>
  actionFacts(
    { targetEntity: 'queries', targetCount: 2, targets: fanoutTargets },
    [
      {
        id: 's',
        kind: 'competitor_fanout_gap',
        payload: { entity: 'queries', targets: fanoutTargets },
      },
    ],
    work,
  );
const task = (key, facts, locale = 'en') => concreteTask(key, facts, locale);

describe('Search Console steps', () => {
  it('names the search, its figures and the prompt it matches', () => {
    expect(task('analyze_gsc_demand', gsc('gsc_decline'))).toEqual({
      title: 'See how people search for “crm for agencies” in Google',
      where: 'Google Search Console',
      how: [
        '“crm for agencies” had 4,200 impressions and 38 clicks in Google in the last week',
        'Clicks fell from 120 to 38 against the week before',
        'Your result ranks 4.3 on average',
        'It matches your prompt “What is the best CRM for agencies?”',
        'Then “agency crm pricing”, “crm portal” and 2 more',
      ],
      doneWhen:
        'You know how often people search “crm for agencies”, how often they click you, and which prompt tracks it.',
    });
  });

  it('compares the click rate with what the position usually earns', () => {
    const facts = gsc('gsc_low_ctr');
    expect(task('analyze_gsc_ctr', facts).how[0]).toBe(
      '0.9% of searchers click your result, where about 6% usually do at that position',
    );
    expect(task('validate_gsc', facts).doneWhen).toBe(
      'More than 0.9% of searchers click your result for “crm for agencies”.',
    );
  });

  it('matches each search to its prompt, and works on the page that prompt targets', () => {
    const facts = gsc('gsc_demand_gap');
    expect(task('map_queries_to_prompts', facts).how).toEqual([
      '“crm for agencies” matches your prompt “What is the best CRM for agencies?”',
      '“agency crm pricing” matches your prompt “How much does an agency CRM cost?”',
      '“crm portal” has no prompt yet: add one that asks it',
      'Check the other 2 searches the same way',
    ]);
    expect(task('optimize_content', facts).title).toBe(
      'Update /guides/crm to answer “What is the best CRM for agencies?” and 1 related prompt',
    );
    expect(task('prioritize_targets', facts).title).toBe(
      'Start with the search “crm for agencies”',
    );
  });

  it('asks for the clicks back after a decline', () => {
    expect(task('validate_gsc', gsc('gsc_decline'))).toMatchObject({
      where: 'Google Search Console',
      doneWhen: 'Clicks on “crm for agencies” are back to 120 a week.',
    });
    expect(task('validate_gsc', gsc('gsc_risk')).doneWhen).toBe(
      'Clicks on “crm for agencies” hold or grow.',
    );
  });

  it('names a search with no stored figures', () => {
    const bare = gsc('gsc_risk', [{ id: 'crm for agencies' }], 1);
    expect(task('analyze_gsc_demand', bare).how).toEqual([]);
    expect(task('analyze_gsc_ctr', bare).how).toEqual([
      'Search “crm for agencies” in Google and read your result’s title and description',
      'Compare them with the results above yours: what do they promise that yours doesn’t?',
    ]);
    expect(task('validate_gsc', bare).how).toEqual(['Wait two weeks after your changes are live']);
    expect(task('prioritize_targets', bare)).toBeNull();
  });

  it('writes the figures in the brand’s language', () => {
    const de = task('analyze_gsc_demand', gsc('gsc_decline'), 'de');
    expect(de.how[0]).toContain('4.200');
    expect(de.how[2]).toContain('4,3');
    expect(task('analyze_gsc_ctr', gsc('gsc_low_ctr'), 'de').how[0]).toContain('0,9');
  });
});

describe('fan-out steps', () => {
  const work = {
    prompts: [{ id: P1, text: PROMPT }],
    pages: [],
    targetPages: [],
    fanoutRival: { name: 'Rival One', answers: 5, read: 7 },
  };

  it('names the search AI ran, the prompts it ran for and the competitor named there', () => {
    const facts = fanout(work);
    expect(task('analyze_fanout_gap', facts)).toEqual({
      title: 'See what AI finds when it searches “best crm 2026”',
      where: 'AI answers to “What is the best CRM for agencies?”',
      how: [
        'AI searched “best crm 2026” while answering 4 of your prompts, and none of those answers names you',
        'Rival One is named in 5 of the 7 latest answers that searched “best crm 2026”',
        'It ran the search while answering “What is the best CRM for agencies?”',
        'Open those answers and note the pages the search found, and whether one is yours',
        'Then “crm comparison”',
      ],
      doneWhen: 'You know which pages AI finds for “best crm 2026”, and whether one is yours.',
    });
    expect(task('analyze_competitor_visibility', facts).title).toContain('Rival One');
    expect(task('prioritize_targets', facts).where).toBe(
      'AI answers to “What is the best CRM for agencies?”',
    );
  });

  it('names the search with no prompts read', () => {
    const facts = fanout(null);
    const out = task('analyze_fanout_gap', facts);
    expect(out.where).toBe('Prompts');
    expect(out.how).toEqual([
      'AI searched “best crm 2026” while answering 4 of your prompts, and none of those answers names you',
      'Open those answers and note the pages the search found, and whether one is yours',
      'Then “crm comparison”',
    ]);
    expect(task('analyze_gsc_demand', facts)).toBeNull();
  });
});

describe('every search kind names a working step', async () => {
  const definitions = await loadDefinitions();
  const kinds = {
    align_search_and_ai_content: 'search_ai_misalignment',
    convert_search_demand: 'gsc_demand_gap',
    improve_low_ctr_pages: 'gsc_low_ctr',
    protect_organic_on_ai_pages: 'gsc_risk',
    recover_search_performance: 'gsc_decline',
    capture_fanout_opportunities: 'fanout_gap',
  };
  for (const [id, kind] of Object.entries(kinds)) {
    it(id, () => {
      const definition = definitions.find((d) => d.id === id);
      const facts = kind === 'fanout_gap' ? fanout(null) : gsc(kind);
      const keys = definition.tasks.flatMap((t) => (typeof t === 'string' ? [t] : t.branch.flat()));
      const named = keys.map((key) => task(key, facts)).filter(Boolean);
      expect(named.length).toBeGreaterThan(1);
      for (const out of named) {
        expect([out.title, out.where, ...out.how, out.doneWhen].join(' ')).not.toMatch(
          /\{|\}|undefined|null|NaN/,
        );
      }
    });
  }
});
