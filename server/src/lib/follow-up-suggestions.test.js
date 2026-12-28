import { describe, expect, it, vi } from 'vitest';

const from = vi.fn();
vi.mock('../config/supabase.js', () => ({ default: { from } }));
vi.mock('./logger.js', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }));

const {
  MAX_FOLLOW_UP_CANDIDATES,
  composeFollowUpCandidates,
  followUpKey,
  getFollowUpSuggestionCandidates,
} = await import('./follow-up-suggestions.js');

const answer = (...questions) => ({ follow_up_questions: questions });

describe('followUpKey', () => {
  it('compares questions without case, extra spaces or closing marks', () => {
    expect(followUpKey('  Want A   comparison?! ')).toBe('want a comparison');
    expect(followUpKey(null)).toBe('');
  });
});

describe('composeFollowUpCandidates', () => {
  it('counts the answers that suggested each question, most first', () => {
    const rows = [
      answer('Want a comparison of AEO tools?', 'Need a setup checklist?'),
      answer('want a comparison of AEO tools', 'Need a setup checklist?'),
      answer('Want a comparison of AEO tools?'),
      { follow_up_questions: null },
    ];
    expect(composeFollowUpCandidates(rows, [])).toEqual([
      { question: 'Want a comparison of AEO tools?', answers: 3 },
      { question: 'Need a setup checklist?', answers: 2 },
    ]);
  });

  it('counts a question once per answer and drops one suggested by a single answer', () => {
    const rows = [answer('Need pricing tiers?', 'Need pricing tiers?'), answer('Only once here?')];
    expect(composeFollowUpCandidates(rows, [])).toEqual([]);
  });

  it('skips questions a tracked prompt covers and dismissed ones', () => {
    const rows = [
      answer('Which AEO tools track Google AI Overviews?', 'Need a setup checklist?', 'Pricing?'),
      answer('Which AEO tools track Google AI Overviews?', 'Need a setup checklist?', 'Pricing?'),
    ];
    expect(
      composeFollowUpCandidates(
        rows,
        ['AEO tools that track Google AI Overviews'],
        new Set([followUpKey('Need a setup checklist?')]),
      ),
    ).toEqual([{ question: 'Pricing?', answers: 2 }]);
  });

  it(`keeps at most ${MAX_FOLLOW_UP_CANDIDATES}`, () => {
    const questions = Array.from({ length: 15 }, (_, i) => `Distinct topic ${i} question?`);
    const rows = [answer(...questions), answer(...questions)];
    expect(composeFollowUpCandidates(rows, [])).toHaveLength(MAX_FOLLOW_UP_CANDIDATES);
  });
});

describe('getFollowUpSuggestionCandidates', () => {
  const day = 24 * 60 * 60 * 1000;
  const suggestion = (question, status, daysAgo) => ({
    status,
    updated_at: new Date(Date.now() - daysAgo * day).toISOString(),
    source_data: { question },
  });
  const all = [
    suggestion('Dismissed lately?', 'dismissed', 3),
    suggestion('Dismissed long ago?', 'dismissed', 45),
    suggestion('Already tracked?', 'added', 45),
    suggestion('Still waiting?', 'new', 1),
  ];
  const asked = all.map((s) => s.source_data.question);

  /** The suggestions of the statuses asked for, a page at a time. */
  const reads = (rows) => {
    from.mockImplementation((table) => {
      let statuses = null;
      let range = null;
      const chain = {
        select: () => chain,
        eq: () => chain,
        like: () => chain,
        gte: () => chain,
        not: () => chain,
        order: () => chain,
        limit: () => chain,
        in: (_column, values) => {
          statuses = values;
          return chain;
        },
        range: (a, b) => {
          range = [a, b + 1];
          return chain;
        },
        then: (resolve) =>
          resolve({
            data:
              table === 'prompt_results'
                ? [answer(...asked), answer(...asked)]
                : rows.filter((r) => statuses.includes(r.status)).slice(...range),
            error: null,
          }),
      };
      return chain;
    });
  };
  const questions = async (opts) =>
    (await getFollowUpSuggestionCandidates('b1', [], opts)).map((c) => c.question);

  it('leaves out questions dismissed in the last 30 days', async () => {
    reads(all);
    expect(await questions()).toEqual([
      'Dismissed long ago?',
      'Already tracked?',
      'Still waiting?',
    ]);
  });

  it('leaves out the ones a suggestion was already written from, past 1,000 of them', async () => {
    const many = Array.from({ length: 1000 }, (_, i) => suggestion(`Other ${i}?`, 'added', 1));
    reads([...many, ...all]);
    expect(await questions({ used: ['added', 'new'] })).toEqual(['Dismissed long ago?']);
  });
});
