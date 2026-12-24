import { describe, expect, it } from 'vitest';
import { competitorFacts } from './competitor-facts.js';

/**
 * What a competitor action's signals say about the competitor (AC queue 3):
 * read from the figures and evidence the night stored, no fetch.
 */

const P1 = '11111111-1111-4111-8111-111111111111';
const competitors = (...names) => ({
  targetEntity: 'competitors',
  targets: names.map((label, i) => ({ id: `c${i + 1}`, label })),
  competitorNames: names,
});
const leads = (over = {}, payload = {}) => ({
  id: 's1',
  kind: 'competitor_leads',
  previous_value: 40,
  current_value: 95,
  ...over,
  payload: { competitorName: 'Rival One', ...payload },
});

describe('competitorFacts', () => {
  it('is null without a competitor signal, or a competitor to name', () => {
    expect(competitorFacts(competitors('Rival One'), [])).toBeNull();
    expect(competitorFacts(competitors('Rival One'), [{ kind: 'ai_traffic_drop' }])).toBeNull();
    expect(
      competitorFacts({}, [{ kind: 'competitor_high_value_lead', payload: { targets: [] } }]),
    ).toBeNull();
  });

  it('reads how far ahead it is, by what its signal measured', () => {
    const figure = (signal, payload = competitors('Rival One')) =>
      competitorFacts(payload, [signal]).figure;
    expect(figure(leads())).toEqual({ kind: 'mentions', them: 95, you: 40 });
    expect(figure(leads({ kind: 'competitor_momentum', previous_value: 30 }))).toEqual({
      kind: 'rose',
      before: 30,
      now: 95,
    });
    expect(
      figure(leads({ kind: 'competitor_surge', previous_value: 12.5, current_value: 25 })),
    ).toEqual({ kind: 'surge', before: 12.5, now: 25 });
    expect(
      figure(leads({ kind: 'competitor_crossed' }, { competitorRate: '31.2', brandRate: 28 })),
    ).toEqual({ kind: 'crossed', them: 31.2, you: 28 });
    expect(
      figure(leads({ kind: 'competitor_citation_gap', previous_value: 120, current_value: 30 })),
    ).toEqual({ kind: 'cited', them: 120, you: 30 });
    // Without both figures, none.
    expect(figure(leads({ current_value: null }))).toBeNull();
  });

  it('reads the signal of the competitor the action names first', () => {
    const facts = competitorFacts(competitors('Rival Two', 'Rival One'), [
      leads(),
      leads({ id: 's2', current_value: 70 }, { competitorName: 'rival two' }),
    ]);
    expect(facts.name).toBe('Rival Two');
    expect(facts.figure).toEqual({ kind: 'mentions', them: 70, you: 40 });
  });

  it('reads its lead, the sources behind its wins and its pages’ events', () => {
    const facts = competitorFacts(competitors('Rival One'), [
      leads(
        {},
        {
          positions: [
            { promptId: P1, promptText: '', platform: 'chatgpt-web' },
            {
              promptId: P1,
              promptText: 'best crm for agencies',
              platform: 'chatgpt-web',
              competitor: { now: 1.5, before: 2 },
              you: { now: null, before: 4 },
            },
          ],
          winningSources: [
            { domain: 'reviews.example', answers: 7, answersRead: 12 },
            { domain: '' },
            { domain: 'forum.example', answers: 4, answersRead: 12 },
            { domain: 'news.example', answers: 2, answersRead: 12 },
            { domain: 'blog.example', answers: 1, answersRead: 12 },
          ],
          pageEvents: [
            { kind: 'changed', at: '2026-12-02T10:00:00Z', url: 'not a page' },
            {
              kind: 'changed',
              at: '2026-12-02T10:00:00Z',
              url: 'https://rival.example/pricing',
              detail: { gained: [{ key: 'faq', label: 'FAQ schema' }, { key: 'freshness' }] },
            },
            { kind: 'first_cited', at: '2026-12-01T09:00:00Z', url: 'https://rival.example/vs' },
          ],
        },
      ),
    ]);
    expect(facts.lead).toEqual({
      prompt: 'best crm for agencies',
      platform: 'ChatGPT',
      them: 1.5,
      you: null,
    });
    expect(facts.leads).toBe(1);
    expect(facts.sources).toEqual([
      { domain: 'reviews.example', answers: 7, read: 12 },
      { domain: 'forum.example', answers: 4, read: 12 },
      { domain: 'news.example', answers: 2, read: 12 },
    ]);
    expect(facts.cited).toEqual({ url: 'https://rival.example/vs', day: '2026-12-01' });
    expect(facts.changed).toEqual({
      url: 'https://rival.example/pricing',
      day: '2026-12-02',
      gained: ['FAQ schema', 'freshness'],
    });
  });

  it('names the competitor leading a prompt action’s prompts (C05)', () => {
    const facts = competitorFacts(
      {
        targetEntity: 'prompts',
        targets: [{ id: P1, label: 'best crm', competitor: 'Rival One' }],
      },
      [{ id: 's3', kind: 'competitor_high_value_lead', payload: { targets: [] } }],
    );
    expect(facts).toEqual({
      name: 'Rival One',
      figure: null,
      lead: null,
      leads: 0,
      sources: [],
      cited: null,
      changed: null,
    });
  });
});
