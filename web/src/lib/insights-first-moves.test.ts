import { describe, expect, it } from 'vitest';
import {
  firstMoves,
  sincePeriod,
  type FirstMovesInput,
  type RankedBrand,
} from './insights-first-moves';
import type { OpportunitySuggestion } from './insights-opportunities';
import type { TopicCompetitors } from './insights-topics';

/** The Overview's "what to do first" band, from what the page already read. */

const brand = (
  name: string,
  score: number | null,
  extra: Partial<RankedBrand> = {},
): RankedBrand => ({
  name,
  score,
  scoreChange: null,
  visiblePrompts: 40,
  isOwnBrand: false,
  competitorId: name.toLowerCase().replace(/\s/g, '-'),
  ...extra,
});
const you = (score: number | null, extra: Partial<RankedBrand> = {}) =>
  brand('Acme', score, { isOwnBrand: true, competitorId: undefined, ...extra });

/** The leaderboard in score order, as the comparison reads it. */
const board = [
  brand('Profound', 45.9),
  brand('Semrush', 43.8),
  brand('Peec AI', 33.2),
  you(27.4),
  brand('Scrunch', 20.9),
];

const providerRows = [
  { provider: 'ChatGPT', Acme: 11, 'Peec AI': 40 },
  { provider: 'Gemini', Acme: 37, 'Peec AI': 39 },
  { provider: 'Perplexity', Acme: 20, 'Peec AI': 60 },
];

/** A topic's components: mentioned in `m` of 100 answers, so a score of 0.6 × m. */
const named = (m: number) => ({
  mentionAnswers: m,
  citationAnswers: 0,
  sumInvPosition: 0,
  positionCount: 0,
});
const topic = (id: string, name: string, own: number, rivals: Record<string, number>) =>
  ({
    topicId: id,
    name,
    prompts: 5,
    answers: 100,
    brand: named(own),
    competitors: Object.fromEntries(Object.entries(rivals).map(([key, m]) => [key, named(m)])),
  }) satisfies TopicCompetitors;

const topics = [
  topic('t1', 'Open Source AEO', 70, { profound: 30 }),
  topic('t2', 'Conversational search', 1, { profound: 100 }),
  topic('t3', 'AI Rank Tracker', 10, { profound: 30 }),
];
const columns = [
  { key: 'you', name: 'Acme' },
  { key: 'profound', name: 'Profound' },
];

const suggestion = (id: string, extra: Partial<OpportunitySuggestion> = {}) =>
  ({
    id,
    text: `Prompt ${id}`,
    topicId: 't9',
    topicName: 'AI Citations',
    estVolume: 8000,
    relevance: 0.9,
    ...extra,
  }) satisfies OpportunitySuggestion;

function input(over: Partial<FirstMovesInput> = {}): FirstMovesInput {
  return {
    brands: board,
    providerRows,
    // Perplexity has too few answers this period to be a lever.
    eligible: (platform) => platform !== 'Perplexity',
    topicMap: { topics, columns },
    opportunities: {
      suggestions: [suggestion('a'), suggestion('b'), suggestion('c', { topicId: 't3' })],
      trackedTopicIds: ['t1', 't2', 't3'],
      topics,
      entities: [{ key: 'profound', name: 'Profound', isOwnBrand: false }],
    },
    canManage: true,
    ...over,
  };
}

describe('the next goal', () => {
  it('is to pass the brand right above, with the same math as Competitors', () => {
    const { goal, count } = firstMoves(input());
    expect(goal).toMatchObject({
      kind: 'pass',
      you: { name: 'Acme', rank: 4, score: 27.4 },
      rival: { name: 'Peec AI', rank: 3, score: 33.2 },
      gap: 5.8,
      progress: 83,
    });
    expect(count).toBe(5);
  });

  it('ranks as Competitors does: a brand named in too few prompts is left off', () => {
    const brands = [
      brand('Profound', 45.9),
      brand('Peec AI', 33.2, { visiblePrompts: 3 }),
      you(27.4),
    ];
    expect(firstMoves(input({ brands })).goal).toMatchObject({
      kind: 'pass',
      you: { rank: 2 },
      rival: { name: 'Profound', rank: 1 },
    });
  });

  it('is to stay #1 at the top, with how far behind the nearest rival is', () => {
    const brands = [you(50.1), brand('Profound', 45.9), brand('Semrush', 43.8)];
    const { goal, moves } = firstMoves(input({ brands }));
    expect(goal).toMatchObject({ kind: 'top', follower: { name: 'Profound' }, gap: 4.2 });
    // Nobody above: no platform to close a gap on.
    expect(moves.map((move) => move.kind)).toEqual(['topic', 'opportunity']);
  });

  it('says so when you are named in too few prompts to rank', () => {
    const brands = [brand('Profound', 45.9), you(12, { visiblePrompts: 4 })];
    expect(firstMoves(input({ brands })).goal).toEqual({ kind: 'lowSample' });
  });

  it('is none without a comparison, or without your score', () => {
    expect(firstMoves(input({ brands: null }))).toMatchObject({ goal: null, count: 0 });
    expect(firstMoves(input({ brands: [brand('Profound', 45.9), you(null)] })).goal).toBeNull();
  });
});

describe('the moves', () => {
  it('come in a fixed order: the platform lever, the topic gap, the first opportunity', () => {
    const { moves } = firstMoves(input());
    expect(moves.map((move) => move.kind)).toEqual(['platform', 'topic', 'opportunity']);
  });

  it('① names the platform where the rival leads you most, and your strongest one', () => {
    const [move] = firstMoves(input()).moves;
    expect(move).toEqual({
      kind: 'platform',
      lever: { platform: 'ChatGPT', you: 11, them: 40 },
      rival: expect.objectContaining({ name: 'Peec AI', rank: 3 }),
      rank: 3,
      stronger: { platform: 'Gemini', you: 37 },
    });
  });

  it('① counts only platforms with enough answers, and has no stronger one when the lever is yours best', () => {
    const rows = [
      { provider: 'ChatGPT', Acme: 30, 'Peec AI': 40 },
      { provider: 'Gemini', Acme: 20, 'Peec AI': 22 },
      { provider: 'Perplexity', Acme: 0, 'Peec AI': 90 },
    ];
    const [move] = firstMoves(input({ providerRows: rows })).moves;
    expect(move).toMatchObject({
      kind: 'platform',
      lever: { platform: 'ChatGPT' },
      stronger: null,
    });
  });

  it('① is left out when the rival leads you on no platform', () => {
    const rows = [{ provider: 'ChatGPT', Acme: 50, 'Peec AI': 40 }];
    const kinds = firstMoves(input({ providerRows: rows })).moves.map((move) => move.kind);
    expect(kinds).toEqual(['topic', 'opportunity']);
  });

  it('② is the topic you trail its leader in most, with both scores', () => {
    const move = firstMoves(input()).moves[1];
    expect(move).toEqual({
      kind: 'topic',
      topicId: 't2',
      topic: 'Conversational search',
      you: 0.6,
      leader: 'Profound',
      them: 60,
    });
  });

  it('② is left out where Topics vs competitors isn’t shown, or you lead every topic', () => {
    expect(firstMoves(input({ topicMap: null })).moves.map((m) => m.kind)).toEqual([
      'platform',
      'opportunity',
    ]);
    const leading = { topics: [topic('t1', 'Open Source AEO', 70, { profound: 30 })], columns };
    expect(firstMoves(input({ topicMap: leading })).moves.map((m) => m.kind)).toEqual([
      'platform',
      'opportunity',
    ]);
  });

  it('③ is Opportunities’ first item, ranked as the card ranks it', () => {
    const move = firstMoves(input()).moves[2];
    expect(move).toMatchObject({
      kind: 'opportunity',
      item: { kind: 'topic', title: 'AI Citations', suggestionIds: ['a', 'b'] },
    });
  });

  it('③ is left out when no suggestion is ready', () => {
    const none = input({
      opportunities: { suggestions: [], trackedTopicIds: [], topics: null, entities: null },
    });
    expect(firstMoves(none).moves.map((m) => m.kind)).toEqual(['platform', 'topic']);
    expect(firstMoves(input({ opportunities: null })).moves.map((m) => m.kind)).toEqual([
      'platform',
      'topic',
    ]);
  });

  it('leave out writing content and tracking for anyone but admins and managers', () => {
    expect(firstMoves(input({ canManage: false })).moves.map((m) => m.kind)).toEqual(['platform']);
  });

  it('are none when nothing they need is there', () => {
    const moves = firstMoves(
      input({ brands: null, topicMap: null, opportunities: null, providerRows: [] }),
    ).moves;
    expect(moves).toEqual([]);
  });
});

describe('the period the change compares', () => {
  it('reads as yesterday, last week, last month or the period before', () => {
    expect(['24h', '7d', '30d', '90d', 'custom', 'all'].map(sincePeriod)).toEqual([
      'day',
      'week',
      'month',
      'other',
      'other',
      'other',
    ]);
  });
});
