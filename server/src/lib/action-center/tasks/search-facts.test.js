import { describe, expect, it } from 'vitest';
import { FANOUT_KINDS, GSC_KINDS, searchFacts } from './search-facts.js';

/**
 * What a search action's signals say about its queries (AC queue 5): what
 * Search Console measured and the prompt each matches, or how many prompts'
 * answers ran a fan-out search. Read from what the nightly pass stored.
 */

const P1 = '11111111-1111-4111-8111-111111111111';
const gsc = [
  {
    id: 'crm for agencies',
    label: 'crm for agencies',
    impressions: 4200,
    clicks: 38,
    prompt: 'What is the best CRM for agencies?',
    promptId: P1,
    position: 4.3,
    prevClicks: 120,
  },
  {
    id: 'agency crm pricing',
    label: 'agency crm pricing',
    impressions: 900,
    clicks: 4,
    prompt: '',
  },
  { id: 'Crm For Agencies', label: 'Crm For Agencies' },
  { id: 'crm portal', label: 'crm portal', prompt: 'Which CRM has a client portal?' },
  { id: 'crm demo', label: 'crm demo' },
];
const payload = (targets, extra = {}) => ({
  targetEntity: 'queries',
  targetCount: 9,
  targets,
  ...extra,
});
const signal = (kind, targets = gsc) => ({ kind, payload: { entity: 'queries', targets } });

describe('searchFacts', () => {
  it('reads nothing for an action not about queries, or with no search signal', () => {
    expect(searchFacts(payload(gsc), [])).toBeNull();
    expect(searchFacts({ targetEntity: 'prompts' }, [signal('gsc_decline')])).toBeNull();
    expect(searchFacts(payload(gsc), [{ kind: 'competitor_leads', payload: {} }])).toBeNull();
    expect(searchFacts(payload([]), [signal('gsc_risk', [])])).toBeNull();
    expect(GSC_KINDS.size).toBe(5);
    expect(FANOUT_KINDS.size).toBe(2);
  });

  it('names the first queries, their figures and matched prompts', () => {
    const facts = searchFacts(payload(gsc), [signal('gsc_low_ctr')]);
    expect(facts.origin).toBe('gsc');
    expect(facts.kind).toBe('gsc_low_ctr');
    expect(facts.total).toBe(9);
    expect(facts.queries.map((row) => row.query)).toEqual([
      'crm for agencies',
      'agency crm pricing',
      'crm portal',
    ]);
    const [first, second] = facts.queries;
    expect(first).toMatchObject({
      impressions: 4200,
      clicks: 38,
      position: 4.3,
      prevClicks: 120,
      prompt: 'What is the best CRM for agencies?',
      promptId: P1,
      expectedCtr: 0.06,
    });
    expect(first.ctr).toBeCloseTo(38 / 4200);
    expect(second).toMatchObject({
      prompt: null,
      position: null,
      expectedCtr: null,
      prevClicks: null,
    });
    expect(facts.prompts).toEqual([
      'What is the best CRM for agencies?',
      'Which CRM has a client portal?',
    ]);
    expect(facts.rival).toBeNull();
  });

  it("fills in an action's bare names from the signal's targets", () => {
    const facts = searchFacts(payload([{ id: 'crm for agencies' }], { targetCount: 1 }), [
      signal('gsc_decline'),
    ]);
    expect(facts.queries).toHaveLength(1);
    expect(facts.queries[0]).toMatchObject({ impressions: 4200, prevClicks: 120 });
    expect(searchFacts({ targetEntity: 'queries' }, [signal('gsc_decline')]).total).toBe(4);
  });

  it('reads a fan-out, and the competitor named where it ran', () => {
    const fanout = [
      { id: 'best crm 2026', label: 'best crm 2026', prompts: 4, answers: 9, competitorOnly: 6 },
    ];
    const work = { fanoutRival: { name: ' Rival One ', answers: 5, read: 7 } };
    const facts = searchFacts(
      payload(fanout, { targetCount: 1 }),
      [signal('competitor_fanout_gap', fanout)],
      work,
    );
    expect(facts).toMatchObject({ origin: 'fanout', total: 1, prompts: [] });
    expect(facts.queries[0]).toMatchObject({
      prompts: 4,
      answers: 9,
      competitorOnly: 6,
      ctr: null,
    });
    expect(facts.rival).toEqual({ name: 'Rival One', answers: 5, read: 7 });
    // A Search Console action never names a fan-out's competitor.
    expect(searchFacts(payload(gsc), [signal('gsc_risk')], work).rival).toBeNull();
  });
});
