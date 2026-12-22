import { describe, expect, it, vi } from 'vitest';

vi.mock('../config/supabase.js', () => ({ default: { from: vi.fn() } }));
vi.mock('./logger.js', () => ({ logger: { error: vi.fn() } }));

const { MAX_FOLLOW_UP_CANDIDATES, composeFollowUpCandidates, followUpKey } =
  await import('./follow-up-suggestions.js');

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
