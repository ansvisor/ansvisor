import { describe, expect, it } from 'vitest';
import type { HeadToHeadGroup } from '@/lib/head-to-head';
import { rankWithYou } from './grid-rank';
import {
  boardOf,
  nextGoal,
  passedRivals,
  platformLever,
  roadToTop,
  trailingTopics,
  type Board,
} from './next-goal';

type Rival = {
  id: string;
  name: string;
  score: number | null;
  change?: number | null;
  seen?: number;
};

/** The board as the page builds it: rankWithYou over the competitors, then boardOf. */
function board(
  rivals: Rival[],
  you: { score: number | null; change?: number | null; seen?: number } | null,
): Board {
  const stats = (r: { score: number | null; seen?: number } | null) =>
    r === null ? null : { score: r.score, visiblePrompts: r.seen ?? 20 };
  return boardOf(
    rankWithYou(rivals, stats, (r) => r.name, stats(you)),
    (r) =>
      r === null
        ? { id: null, name: 'Acme', score: you?.score ?? null, scoreChange: you?.change ?? null }
        : { id: r.id, name: r.name, score: r.score, scoreChange: r.change ?? null },
  );
}

const rivals: Rival[] = [
  { id: 'p', name: 'Profound', score: 44.1 },
  { id: 's', name: 'Semrush', score: 40.2 },
  { id: 'o', name: 'Otterly', score: 32.2 },
  { id: 'a', name: 'Ahrefs', score: 31.7 },
  { id: 'e', name: 'Peec AI', score: 31.6 },
  { id: 'g', name: 'GetCito', score: 22.3 },
];

describe('the next goal', () => {
  it('is the rival right above you: the points between you and your score as a % of theirs', () => {
    const goal = nextGoal(board(rivals, { score: 28.2 }));
    expect(goal).toMatchObject({
      kind: 'pass',
      you: { rank: 6, score: 28.2 },
      rival: { id: 'e', name: 'Peec AI', rank: 5, score: 31.6 },
      gap: 3.4,
      progress: 89,
    });
  });

  it('at #1 is staying there, with the nearest follower and how far behind', () => {
    const goal = nextGoal(board(rivals, { score: 50 }));
    expect(goal).toMatchObject({
      kind: 'top',
      you: { rank: 1 },
      follower: { name: 'Profound', rank: 2 },
      gap: 5.9,
    });
  });

  it('on the same score as a rival says you are level, at the place you share', () => {
    const goal = nextGoal(board(rivals, { score: 31.7 }));
    expect(goal).toMatchObject({ kind: 'level', you: { rank: 4 }, rival: { name: 'Ahrefs' } });
    // Level at the top too, rather than "0 pts behind".
    expect(nextGoal(board(rivals, { score: 44.1 }))).toMatchObject({
      kind: 'level',
      you: { rank: 1 },
      rival: { name: 'Profound' },
    });
  });

  it('sets none on a low sample, and says so', () => {
    expect(nextGoal(board(rivals, { score: 60, seen: 3 }))).toEqual({ kind: 'lowSample' });
  });

  it('is none without a score, or first with no ranked competitor after you', () => {
    expect(nextGoal(board(rivals, null))).toBeNull();
    expect(nextGoal(board(rivals, { score: null }))).toBeNull();
    expect(
      nextGoal(board([{ id: 'x', name: 'Tiny', score: 90, seen: 2 }], { score: 10 })),
    ).toBeNull();
  });

  it('passes over unranked competitors: a low sample above you is no goal', () => {
    const goal = nextGoal(
      board([...rivals, { id: 't', name: 'Tiny', score: 29, seen: 2 }], { score: 28.2 }),
    );
    expect(goal).toMatchObject({ kind: 'pass', rival: { name: 'Peec AI' } });
  });
});

describe('the Road to #1', () => {
  it('lists each brand above you, the nearest first, the ones within 4 pts near', () => {
    const road = roadToTop(board(rivals, { score: 28.2 }))!;
    expect(road.you).toMatchObject({ rank: 6, score: 28.2 });
    expect(road.rungs.map(({ row, gap, near }) => [row.rank, row.name, gap, near])).toEqual([
      [5, 'Peec AI', 3.4, true],
      [4, 'Ahrefs', 3.5, true],
      [3, 'Otterly', 4, true],
      [2, 'Semrush', 12, false],
      [1, 'Profound', 15.9, false],
    ]);
    expect(road.near).toBe(3);
  });

  it('counts one near rival as one, and none when all are far', () => {
    expect(roadToTop(board(rivals, { score: 41 }))!.near).toBe(1);
    expect(roadToTop(board(rivals.slice(0, 2), { score: 20 }))!.near).toBe(0);
  });

  it('is none at #1, on a low sample or without a score', () => {
    expect(roadToTop(board(rivals, { score: 50 }))).toBeNull();
    expect(roadToTop(board(rivals, { score: 28.2, seen: 3 }))).toBeNull();
    expect(roadToTop(board(rivals, null))).toBeNull();
  });
});

describe('the rivals you passed', () => {
  it('are those below you now that were ahead of you the period before', () => {
    const passed = passedRivals(
      board(
        [
          { id: 'a', name: 'Above', score: 40, change: 1 },
          { id: 'b', name: 'Surfer', score: 27, change: -3 }, // 30 before
          { id: 'c', name: 'Searchable', score: 25, change: 0 }, // 25 before
          { id: 'd', name: 'Always below', score: 10, change: 0 },
          { id: 'e', name: 'No change known', score: 20, change: null },
        ],
        { score: 28.2, change: 4 }, // 24.2 before
      ),
    );
    expect(passed.map((row) => row.name)).toEqual(['Surfer', 'Searchable']);
  });

  it('are none without your change (All time) or a ranked score', () => {
    const rows: Rival[] = [{ id: 'b', name: 'Surfer', score: 27, change: -3 }];
    expect(passedRivals(board(rows, { score: 28.2, change: null }))).toEqual([]);
    expect(passedRivals(board(rows, { score: 28.2, change: 4, seen: 3 }))).toEqual([]);
  });
});

describe('the fastest platform', () => {
  const rows = [
    { provider: 'ChatGPT', Acme: 24, 'Peec AI': 38 },
    { provider: 'Gemini', Acme: 30, 'Peec AI': 31 },
    { provider: 'Perplexity', Acme: 50, 'Peec AI': 20 },
    { provider: 'Unknown', Acme: 0, 'Peec AI': 90 },
  ];

  it("is where the rival's share leads yours most", () => {
    expect(platformLever(rows, 'Acme', 'Peec AI')).toEqual({
      platform: 'ChatGPT',
      you: 24,
      them: 38,
    });
  });

  it("keeps to the plan's platforms, and is none where they lead on none", () => {
    expect(platformLever(rows, 'Acme', 'Peec AI', (p) => p !== 'ChatGPT')).toEqual({
      platform: 'Gemini',
      you: 30,
      them: 31,
    });
    expect(platformLever([rows[2]], 'Acme', 'Peec AI')).toBeNull();
  });
});

describe('the topics where you can pass them', () => {
  const parts = (answers: number, mentionAnswers: number) => ({
    answers,
    mentionAnswers,
    citationAnswers: 0,
    invPosition: mentionAnswers,
    positionCount: mentionAnswers,
  });
  const group = (
    promptId: string,
    promptCategory: string | undefined,
    runs: number,
    you: number,
    them: number,
  ): HeadToHeadGroup => ({
    promptId,
    promptText: promptId,
    promptCategory,
    platform: 'ChatGPT',
    rawPlatform: 'chatgpt',
    modelUsed: '',
    rawModelUsed: null,
    runs,
    brandScore: 0,
    competitorScore: 0,
    diff: 0,
    latestAt: '2026-11-30T10:00:00Z',
    parts: { brand: parts(runs, you), competitor: parts(runs, them) },
  });

  it('are those where they score higher, the widest gap first, at most three', () => {
    const topics = trailingTopics([
      group('p1', 'AI rank tracking', 12, 2, 10),
      group('p2', 'Open source AEO', 6, 1, 4),
      group('p3', 'Open source AEO', 6, 1, 3),
      group('p4', 'AI citations', 20, 5, 8),
      group('p5', 'Pricing', 20, 9, 9),
      group('p6', 'Ahead here', 20, 15, 2),
      group('p7', 'Narrow', 20, 9, 10),
    ]);
    expect(topics.map((topic) => topic.topic)).toEqual([
      'AI rank tracking',
      'Open source AEO',
      'AI citations',
    ]);
    expect(topics[0].you).toBeLessThan(topics[0].them);
  });

  it('leave out a topic with fewer than 10 runs and prompts without one', () => {
    expect(
      trailingTopics([group('p1', 'Small', 9, 0, 9), group('p2', undefined, 50, 0, 50)]),
    ).toEqual([]);
  });
});
