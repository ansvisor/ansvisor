import { describe, expect, it } from 'vitest';
import en from '../../../messages/en.json';
import {
  buildActionTargets,
  isTopicTargetPayload,
  keptPromptIds,
  targetTopics,
  targetWindow,
  type TargetAnswerRow,
} from './topic-targets';

const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';
const P1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const P2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const P3 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';
const P4 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';

const answer = (
  promptId: string,
  platform: string,
  day: string,
  extra: Partial<TargetAnswerRow> = {},
): TargetAnswerRow => ({
  prompt_id: promptId,
  platform,
  created_at: `${day}T06:00:00Z`,
  mention_count: 0,
  citation_count: 0,
  citations: [],
  ...extra,
});

const base = {
  window: { from: '2026-12-04', to: '2026-12-10' },
  topicNames: new Map([
    [T1, 'Topic one'],
    [T2, 'Topic two'],
  ]),
  topics: [
    { id: T2, label: 'Second, as kept' },
    { id: T1, label: '' },
  ],
  links: [] as { prompt_id: string; url: string }[],
  pages: [] as string[],
};

describe('topic target payloads', () => {
  it('reads a topic action only', () => {
    expect(isTopicTargetPayload({ targetEntity: 'topics' })).toBe(true);
    expect(isTopicTargetPayload({ targetEntity: 'prompts' })).toBe(false);
    expect(isTopicTargetPayload(null)).toBe(false);
  });

  it('keeps valid prompt ids once, at most 50', () => {
    const many = Array.from(
      { length: 60 },
      (_, i) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(i).padStart(12, '0')}`,
    );
    expect(keptPromptIds({ promptIds: [P1, P1, 'nope', 7, P2] })).toEqual([P1, P2]);
    expect(keptPromptIds({ promptIds: many })).toHaveLength(50);
    expect(keptPromptIds({})).toEqual([]);
  });

  it('names its topics in its own order, every one it counts when it shows fewer', () => {
    expect(
      targetTopics({
        targets: [{ id: T1, label: 'One' }],
        targetIds: [T2, T1, 'not-an-id'],
      }),
    ).toEqual([
      { id: T2, label: '' },
      { id: T1, label: 'One' },
    ]);
  });

  it('counts the last 7 days, today included', () => {
    expect(targetWindow(new Date('2026-12-10T15:00:00Z'))).toEqual({
      from: '2026-12-04',
      to: '2026-12-10',
      since: '2026-12-04T00:00:00Z',
    });
  });
});

describe('buildActionTargets', () => {
  it('counts the days seen per platform, of the days it answered', () => {
    const out = buildActionTargets({
      ...base,
      prompts: [{ id: P1, text: 'Prompt one', topicId: T1 }],
      rows: [
        answer(P1, 'chatgpt', '2026-12-08', { mention_count: 1 }),
        // Two answers one day (two regions): one day.
        answer(P1, 'chatgpt', '2026-12-09'),
        answer(P1, 'chatgpt', '2026-12-09', { citation_count: 1 }),
        answer(P1, 'gemini', '2026-12-09'),
        answer(P1, 'gemini', '2026-12-10'),
        answer(P1, 'gemini', '2026-12-08'),
      ],
    });
    const row = out.topics[0].prompts[0];
    expect(row.platforms).toEqual([
      { platform: 'chatgpt', seen: 2, days: 2 },
      { platform: 'gemini', seen: 0, days: 3 },
    ]);
    expect(row.answers).toBe(6);
    expect(row.seen).toBe(2);
    expect(out.platforms).toEqual(['chatgpt', 'gemini']);
    expect(out).toMatchObject({ promptCount: 1, answers: 6, seen: 2 });
  });

  it("names the sites cited where the brand isn't, the most often first", () => {
    const cite = (...urls: string[]) => urls.map((url) => ({ url, title: '' }));
    const out = buildActionTargets({
      ...base,
      prompts: [{ id: P1, text: 'Prompt one', topicId: T1 }],
      rows: [
        answer(P1, 'chatgpt', '2026-12-08', {
          citations: cite('https://www.rival-a.example/x', 'https://rival-b.example/y'),
        }),
        answer(P1, 'chatgpt', '2026-12-09', {
          // The same site twice in one answer counts once.
          citations: cite('https://rival-b.example/1', 'https://rival-b.example/2'),
        }),
        answer(P1, 'gemini', '2026-12-09', { citations: cite('https://rival-b.example/z') }),
        // An answer that cites the brand says nothing of who took its place.
        answer(P1, 'gemini', '2026-12-10', {
          citation_count: 1,
          citations: cite('https://rival-c.example/a', 'https://rival-c.example/b'),
        }),
        answer(P1, 'gemini', '2026-12-08', { citations: cite('not a url') }),
      ],
    });
    expect(out.topics[0].prompts[0].citedInstead).toEqual(['rival-b.example', 'rival-a.example']);
  });

  it("groups by topic, the action's own topics first in its order", () => {
    const out = buildActionTargets({
      ...base,
      prompts: [
        { id: P1, text: 'In topic one', topicId: T1 },
        { id: P2, text: 'In topic two', topicId: T2 },
        { id: P3, text: 'No topic', topicId: null },
      ],
      rows: [],
    });
    expect(out.topics.map((topic) => [topic.id, topic.name])).toEqual([
      [T2, 'Second, as kept'],
      // A topic it kept without a name takes the topic's own.
      [T1, 'Topic one'],
      [null, null],
    ]);
  });

  it('leaves out a topic with none of its prompts left', () => {
    const out = buildActionTargets({
      ...base,
      prompts: [{ id: P1, text: 'In topic one', topicId: T1 }],
      rows: [],
    });
    expect(out.topics.map((topic) => topic.id)).toEqual([T1]);
  });

  it('puts the least seen prompts first and those with no answers last', () => {
    const out = buildActionTargets({
      ...base,
      prompts: [
        { id: P1, text: 'Seen always', topicId: T1 },
        { id: P2, text: 'No answers', topicId: T1 },
        { id: P3, text: 'Never seen, fewer answers', topicId: T1 },
        { id: P4, text: 'Never seen, more answers', topicId: T1 },
      ],
      rows: [
        answer(P1, 'chatgpt', '2026-12-08', { mention_count: 2 }),
        answer(P3, 'chatgpt', '2026-12-08'),
        answer(P4, 'chatgpt', '2026-12-08'),
        answer(P4, 'chatgpt', '2026-12-09'),
      ],
    });
    expect(out.topics[0].prompts.map((row) => row.text)).toEqual([
      'Never seen, more answers',
      'Never seen, fewer answers',
      'Seen always',
      'No answers',
    ]);
    expect(out.topics[0].prompts[3]).toMatchObject({ answers: 0, platforms: [] });
  });

  it("gives each topic its prompts' pages once, and keeps the action's other pages", () => {
    const out = buildActionTargets({
      ...base,
      prompts: [
        { id: P1, text: 'One', topicId: T1 },
        { id: P2, text: 'Two', topicId: T1 },
        { id: P3, text: 'Three', topicId: T2 },
      ],
      rows: [],
      links: [
        { prompt_id: P1, url: 'https://site.example/guide' },
        { prompt_id: P2, url: 'https://site.example/guide/' },
        { prompt_id: P2, url: 'https://site.example/pricing' },
        { prompt_id: P3, url: 'relative/path' },
      ],
      pages: [
        'https://site.example/GUIDE',
        'https://site.example/compare',
        'https://site.example/compare#top',
        '/a-path',
      ],
    });
    const [two, one] = out.topics;
    expect(one.pages).toEqual(['https://site.example/guide', 'https://site.example/pricing']);
    expect(one.prompts.find((row) => row.id === P2)?.pages).toEqual([
      'https://site.example/guide/',
      'https://site.example/pricing',
    ]);
    expect(two.pages).toEqual([]);
    expect(out.otherPages).toEqual(['https://site.example/compare']);
  });

  it("ignores answers to prompts it wasn't given", () => {
    const out = buildActionTargets({
      ...base,
      prompts: [{ id: P1, text: 'One', topicId: T1 }],
      rows: [answer(P2, 'chatgpt', '2026-12-08', { mention_count: 1 })],
    });
    expect(out).toMatchObject({ answers: 0, seen: 0, platforms: [] });
  });
});

describe('copy', () => {
  // The rows read the brand's own data for any kind of site: a store, a B2B
  // or B2C service, or an app. Its words say nothing of shops.
  it('fits every kind of site', () => {
    const copy = JSON.stringify(en.actionCenter.actionsPage.drawer.targets).toLowerCase();
    for (const word of ['product', 'category', 'cart', 'shop', 'store']) {
      expect(copy).not.toContain(word);
    }
  });
});
