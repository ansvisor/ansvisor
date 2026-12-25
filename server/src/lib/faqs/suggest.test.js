import { describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
const { keptQuestions, rankQuestions, relevantTo, sourcesOf, suggestPrompt } =
  await import('./suggest.js');

const searches = [
  { query: 'brewline one noise level db', answers: 9 },
  { query: 'brewline store opening hours', answers: 4 },
];
const followUps = [{ question: 'Can the Brewline One make decaf espresso?', answers: 3 }];

describe('sourcesOf', () => {
  it('keeps the measured rows a question names, when their words are its own', () => {
    expect(
      sourcesOf(['A1', 'b1'], 'What is the noise level of the Brewline One?', {
        searches,
        followUps,
      }),
    ).toEqual([
      { type: 'fanout', text: 'brewline one noise level db', answers: 9 },
      // B1 shares the product's name with it, two words, as its closest claim.
      { type: 'followup', text: followUps[0].question, answers: 3 },
    ]);
  });

  it('drops a number that isn’t on the list, and a row with only the brand in common', () => {
    expect(
      sourcesOf(['A9', 'B0', 'nonsense', 'A2'], 'Is the Brewline descaled at home?', {
        searches,
        followUps,
      }),
    ).toEqual([]);
  });
});

describe('keptQuestions', () => {
  const q = (question, over = {}) => ({ question, search: '', from: [], answered: true, ...over });

  it('drops repeats: its own, the page’s and another page’s', () => {
    const kept = keptQuestions(
      {
        questions: [
          q('How do I clean the Brewline One?'),
          q('How do I clean my Brewline One?'),
          q('Is the Brewline One quiet?'),
          q('Does the Brewline One have a warranty?'),
          q('Not a question'),
        ],
      },
      { leaveOut: ['Is the Brewline One quiet?'] },
    );
    expect(kept.map((k) => k.question)).toEqual([
      'How do I clean the Brewline One?',
      'Does the Brewline One have a warranty?',
    ]);
  });

  it('says which ones need information, and measures only a search in the question’s words', () => {
    const [clean, warranty] = keptQuestions({
      questions: [
        q('How do I clean the Brewline One?', { search: 'clean brewline one', answered: false }),
        q('Does it have a warranty?', { search: 'best espresso machine' }),
      ],
    });
    expect(clean).toMatchObject({ needs_info: true, keyword: 'clean brewline one' });
    expect(warranty).toMatchObject({ needs_info: false, keyword: null });
  });

  it('is empty for no answer', () => {
    expect(keptQuestions(null)).toEqual([]);
  });
});

describe('rankQuestions', () => {
  it('puts measured questions first and says the rest come from the page', () => {
    const ranked = rankQuestions(
      [
        { question: 'page', keyword: 'none', sources: [] },
        { question: 'asked', keyword: null, sources: [{ type: 'fanout', text: 'x', answers: 5 }] },
        { question: 'searched', keyword: 'k', sources: [] },
      ],
      new Map([
        ['k', 320],
        ['none', 0],
      ]),
    );
    expect(ranked.map((r) => r.question)).toEqual(['searched', 'asked', 'page']);
    expect(ranked[0].sources).toEqual([{ type: 'google', volume: 320, text: 'k' }]);
    expect(ranked[2].sources).toEqual([{ type: 'page' }]);
    expect(ranked[0]).not.toHaveProperty('index');
  });
});

describe('the prompt', () => {
  it('gives only the measured rows about the page', () => {
    const page = { name: 'Brewline One', url: 'https://brewline.example/products/one' };
    const rows = relevantTo(
      page,
      [{ query: 'garden chairs', answers: 90 }, ...searches],
      (r) => r.query,
      5,
    );
    expect(rows.map((r) => r.query)).not.toContain('garden chairs');
    expect(rows[0]).toBe(searches[0]);
  });

  it('numbers them and writes in the brand’s language', () => {
    const prompt = suggestPrompt({
      page: { name: 'Brewline One', page_type: 'product', url: 'https://brewline.example/one' },
      text: 'Words',
      searches,
      followUps,
      language: 'tr',
    });
    expect(prompt).toContain('A1. brewline one noise level db');
    expect(prompt).toContain('B1. Can the Brewline One');
    expect(prompt).toContain('Turkish');
  });
});
