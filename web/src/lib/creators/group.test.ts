import { describe, expect, it } from 'vitest';
import type { CreatorChannelId } from './address';
import {
  compareSamePrompts,
  creatorTrend,
  groupCreators,
  isBrandAccount,
  isGap,
  kindOfKey,
  rankDay,
  splitChannels,
  stagesOf,
  tellsBrand,
  type CreatorUrlRow,
} from './group';

const row = (id: number, url: string, answers: number, more: Partial<CreatorUrlRow> = {}) => ({
  id,
  url,
  title: `Title ${id}`,
  answers,
  previous: 0,
  week: 0,
  week_before: 0,
  ranked: 0,
  models: ['chatgpt'],
  ...more,
});

describe('groupCreators', () => {
  it('folds the addresses of one person, and of one piece', () => {
    const [jane, reel] = groupCreators(
      [
        row(1, 'https://medium.com/@jane/a-0123456789ab', 3, { previous: 2 }),
        row(2, 'https://medium.com/@jane/a-0123456789ab?source=x', 2, { models: ['gemini'] }),
        row(3, 'https://medium.com/@jane/b-0123456789ac', 4),
        row(4, 'https://www.instagram.com/reel/AbC/', 2),
        row(5, 'https://www.instagram.com/reel/aBc/', 1),
        row(6, 'https://example.com/', 9),
      ],
      new Map(),
    );
    expect(jane).toMatchObject({
      key: 'medium:@jane',
      label: '@jane',
      answers: 9,
      previous: 2,
      urlIds: [1, 2, 3],
      models: ['chatgpt', 'gemini'],
    });
    expect(jane.items.map((i) => i.answers)).toEqual([5, 4]);
    // Nobody is named: the piece goes by its own title, and codes keep their letters apart.
    expect(reel).toMatchObject({ kind: 'post', label: 'Title 4', answers: 2 });
  });

  it('puts a video under its channel once it is known', () => {
    const urls = [
      row(1, 'https://www.youtube.com/watch?v=abcdefghijk', 3),
      row(2, 'https://youtu.be/abcdefghijk', 1),
      row(3, 'https://www.youtube.com/watch?v=bbbbbbbbbbb', 2),
      row(4, 'https://www.youtube.com/watch?v=ccccccccccc', 1),
    ];
    const channel = { name: 'Coffee Diary', url: 'https://www.youtube.com/@coffeediary' };
    const groups = groupCreators(
      urls,
      new Map([
        ['abcdefghijk', channel],
        ['bbbbbbbbbbb', channel],
        ['ccccccccccc', null],
      ]),
    );
    expect(groups.map((g) => [g.key, g.label, g.answers, g.items.length])).toEqual([
      ['youtube:@coffeediary', 'Coffee Diary', 6, 2],
      ['youtube:video/ccccccccccc', 'Title 4', 1, 1],
    ]);
  });

  it('counts a joined account with the main one, under the main one’s name', () => {
    const groups = groupCreators(
      [
        row(1, 'https://x.com/janedoe/status/1', 5),
        row(2, 'https://medium.com/@jane/a-0123456789ab', 3),
      ],
      new Map(),
      new Map([['x:@janedoe', 'medium:@jane']]),
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ key: 'medium:@jane', channel: 'medium', answers: 8 });
  });
});

describe('who is listed', () => {
  it('leaves out the brand’s own and its rivals’ accounts, not people who share a word', () => {
    const account = (key: string, label = '') => ({ key, label, kind: 'person' as const });
    expect(isBrandAccount(account('x:@acme'), ['Acme'])).toBe(true);
    expect(isBrandAccount(account('linkedin:company/acme-official'), ['Acme'])).toBe(true);
    expect(isBrandAccount(account('youtube:@x1', 'Acme TV'), ['Acme'])).toBe(true);
    expect(isBrandAccount(account('youtube:@x2', 'acme Akademi Eğitim Videoları'), ['Acme'])).toBe(
      true,
    );
    expect(isBrandAccount(account('youtube:@x3', 'Acme with Jane'), ['Acme'])).toBe(false);
    expect(isBrandAccount(account('youtube:@x4', 'Academy of Acme'), ['Acme'])).toBe(false);
    expect(isBrandAccount(account('x:@acmefan'), ['Acme'])).toBe(false);
    expect(isBrandAccount(account('x:@hpjane'), ['HP'])).toBe(false);
  });

  it('calls it a gap only where a rival is named', () => {
    expect(isGap({ named: 0, topRival: 4 })).toBe(true);
    expect(isGap({ named: 2, topRival: 6 })).toBe(true);
    expect(isGap({ named: 3, topRival: 6 })).toBe(false);
    expect(isGap({ named: 0, topRival: 0 })).toBe(false);
  });

  it('reads a change only where there were days to compare with', () => {
    expect(creatorTrend({ answers: 15, previous: 10 }, true)).toBe(50);
    expect(creatorTrend({ answers: 5, previous: 0 }, true)).toBe('new');
    expect(creatorTrend({ answers: 5, previous: 0 }, false)).toBeNull();
  });

  it('finds the brand in a cited title, as a whole word', () => {
    const item = (title: string) => ({ url: '', title, answers: 1, videoId: null });
    expect(tellsBrand([item('I used Acme for a month')], ['Acme'])).toBe(true);
    expect(tellsBrand([item('Acmeology')], ['Acme'])).toBe(false);
  });
});

describe('splitChannels', () => {
  const counts = (list: Array<[CreatorChannelId, number]>) =>
    new Map(list.map(([id, n]) => [id, { answers: n, ranked: n }]));

  it('keeps the five most cited and the always open ones in view', () => {
    const { open, more, none } = splitChannels(
      counts([
        ['github', 90],
        ['reddit', 80],
        ['youtube', 70],
        ['medium', 60],
        ['linkedin', 50],
        ['substack', 40],
        ['quora', 30],
        ['x', 1],
      ]),
    );
    expect(open.map((c) => c.id)).toEqual([
      'github',
      'reddit',
      'youtube',
      'medium',
      'linkedin',
      'x',
      'instagram',
      'tiktok',
      'facebook',
    ]);
    expect(more.map((c) => c.id)).toEqual(['substack', 'quora']);
    expect(none).toContain('Threads');
    expect(none).not.toContain('TikTok');
  });

  it('orders by the week’s ranking, not by today’s counts', () => {
    const { open } = splitChannels(
      new Map([
        ['reddit', { answers: 10, ranked: 5 }],
        ['youtube', { answers: 8, ranked: 9 }],
      ] as Array<[CreatorChannelId, { answers: number; ranked: number }]>),
    );
    expect(open.slice(0, 2).map((c) => c.id)).toEqual(['youtube', 'reddit']);
    expect(rankDay('2027-01-01')).toBe('2026-12-27');
    expect(rankDay('2027-01-03')).toBe('2027-01-03');
  });
});

it('gives a community two stages and a person five', () => {
  expect(stagesOf(kindOfKey('reddit:r/coffee'))).toEqual(['following', 'contacted']);
  expect(stagesOf(kindOfKey('quora:question/which'))).toHaveLength(2);
  expect(stagesOf(kindOfKey('medium:@jane'))).toHaveLength(5);
  expect(stagesOf(kindOfKey('instagram:post/AbC'))).toHaveLength(5);
});

it('compares only the prompts asked on both sides', () => {
  expect(
    compareSamePrompts(
      [
        { id: 'a', answers: 10, named: 1 },
        { id: 'b', answers: 9, named: 9 },
      ],
      [
        { id: 'a', answers: 12, named: 6 },
        { id: 'c', answers: 5, named: 5 },
      ],
    ),
  ).toEqual({
    prompts: 1,
    before: { answers: 10, named: 1 },
    after: { answers: 12, named: 6 },
  });
});
