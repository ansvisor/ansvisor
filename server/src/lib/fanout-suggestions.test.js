import { describe, expect, it, vi } from 'vitest';

vi.mock('../config/supabase.js', () => ({ default: { from: vi.fn(), rpc: vi.fn() } }));

const {
  cleanFanoutText,
  composeFanoutCandidates,
  fanoutKey,
  fanoutSuggestionRows,
  topicOfPrompts,
} = await import('./fanout-suggestions.js');

const row = (query, answers, prompt_ids = []) => ({ query, answers, prompt_ids });

describe('cleanFanoutText', () => {
  it('takes a year out so the prompt does not age', () => {
    expect(cleanFanoutText('best running shoes 2026', 2026)).toBe('best running shoes');
    expect(cleanFanoutText('best running shoes for 2025 reviews', 2026)).toBe(
      'best running shoes reviews',
    );
    expect(cleanFanoutText('top laptops (2026)', 2026)).toBe('top laptops');
    expect(cleanFanoutText("en iyi koşu ayakkabısı 2026'da", 2026)).toBe('en iyi koşu ayakkabısı');
  });

  it('tidies spacing and stray marks, and keeps other numbers', () => {
    expect(cleanFanoutText('  nike pegasus 41   vs  brooks ghost 16 - ', 2026)).toBe(
      'nike pegasus 41 vs brooks ghost 16',
    );
    expect(cleanFanoutText(null)).toBe('');
  });
});

describe('cleanFanoutText and the years looked for', () => {
  it.each([
    '2021 ve üzeri satılık Opel Corsa İstanbul ilanları',
    '2022 üstü satılık Peugeot İzmir',
    '2026 model satılık Fiat Egea',
    'satılık Egea model 2025',
    '2025 sonrası dizel SUV',
    'used SUV 2025 or newer',
    'Toyota Corolla 2025+ for sale',
    'BMW X5 ab 2025 kaufen',
    '2020-2026 used car prices',
    '2008 crisis house prices',
  ])('keeps %s', (text) => {
    expect(cleanFanoutText(text, 2026)).toBe(text);
  });

  it('still takes out the year added for fresh results beside one', () => {
    expect(cleanFanoutText('2021 ve üzeri satılık Doblo fiyatları 2026', 2026)).toBe(
      '2021 ve üzeri satılık Doblo fiyatları',
    );
    expect(cleanFanoutText('Ankara kiralık daire fiyatları Aralık 2026', 2026)).toBe(
      'Ankara kiralık daire fiyatları Aralık',
    );
  });
});

describe('fanoutKey', () => {
  it('compares searches without case, marks, a year or word order', () => {
    expect(fanoutKey('Best running shoes, 2026')).toBe(fanoutKey('running shoes best'));
    expect(fanoutKey('trail shoes waterproof')).not.toBe(fanoutKey('trail shoes'));
  });
});

describe('composeFanoutCandidates', () => {
  it('keeps each search once, as its most searched wording, with every prompt it ran for', () => {
    const rows = [
      row('best running shoes 2026', 23, ['p1', 'p2']),
      row('Running shoes best', 4, ['p2', 'p3']),
      row('trail running shoes waterproof vs gore-tex', 17, ['p4']),
    ];
    expect(composeFanoutCandidates(rows, [])).toEqual([
      { query: 'best running shoes', answers: 23, promptIds: ['p1', 'p2', 'p3'] },
      { query: 'trail running shoes waterproof vs gore-tex', answers: 17, promptIds: ['p4'] },
    ]);
  });

  it('skips names, pasted sentences, excluded searches and ones a tracked prompt covers', () => {
    const rows = [
      row('brooks', 30),
      row('x '.repeat(120), 20),
      row('running shoe store free returns', 9),
      row('stability shoes for overpronation', 8),
      row('marathon taper plan', 7),
    ];
    const excluded = new Set([fanoutKey('marathon taper plan')]);
    const tracked = ['Which stability shoes are best for overpronation?'];
    expect(composeFanoutCandidates(rows, tracked, excluded).map((c) => c.query)).toEqual([
      'running shoe store free returns',
    ]);
  });

  it('gives the most searched first, at most the limit', () => {
    const rows = [row('alpha beta', 2), row('gamma delta', 9), row('epsilon zeta', 5)];
    expect(composeFanoutCandidates(rows, [], new Set(), { limit: 2 })).toEqual([
      { query: 'gamma delta', answers: 9, promptIds: [] },
      { query: 'epsilon zeta', answers: 5, promptIds: [] },
    ]);
  });
});

describe('topicOfPrompts', () => {
  it('takes the topic most of the prompts are in, the first read on a tie', () => {
    const prompts = new Map([
      ['p1', { text: 'a', topic_id: 't1' }],
      ['p2', { text: 'b', topic_id: 't2' }],
      ['p3', { text: 'c', topic_id: 't2' }],
      ['p4', { text: 'd', topic_id: null }],
    ]);
    expect(topicOfPrompts(['p1', 'p2', 'p3'], prompts)).toBe('t2');
    expect(topicOfPrompts(['p1', 'p2'], prompts)).toBe('t1');
    expect(topicOfPrompts(['p4', 'missing'], prompts)).toBeNull();
  });
});

describe('fanoutSuggestionRows', () => {
  it('writes the search as the text, with where it came from and no model fields', () => {
    const own = {
      prompts: new Map([['p1', { text: 'Which running shoes help?', topic_id: 't1' }]]),
      topics: new Map([['t1', 'Running shoes']]),
    };
    const [r] = fanoutSuggestionRows(
      'b1',
      [{ query: 'best running shoes', answers: 23, promptIds: ['p1', 'p9'] }],
      own,
      '2026-12-26T00:00:00.000Z',
    );
    expect(r).toEqual({
      brand_id: 'b1',
      suggested_text: 'best running shoes',
      topic_name: 'Running shoes',
      topic_id: 't1',
      reason: null,
      est_volume: null,
      source: 'fanout',
      source_data: {
        query: 'best running shoes',
        answers: 23,
        prompts: 1,
        examplePrompt: 'Which running shoes help?',
      },
      status: 'new',
      expires_at: '2026-12-26T00:00:00.000Z',
    });
  });
});
