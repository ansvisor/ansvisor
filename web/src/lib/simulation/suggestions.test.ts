import { expect, it } from 'vitest';
import type { ResultRow } from './results';
import { asksOf, firstSuggestions, MOST_ASKED } from './suggestions';

const row = (n: number, over: Partial<ResultRow> = {}, page: object = {}): ResultRow => ({
  id: `${n} ${over.platform ?? 'chatgpt-web'}`,
  promptKey: `q${n}@TR`,
  promptId: `q${n}`,
  region: 'TR',
  text: `Question ${n}`,
  topic: null,
  regions: [],
  tags: [],
  platform: 'chatgpt-web',
  stage: 'bofu',
  share: 10,
  low: null,
  high: null,
  rival: null,
  reason: null,
  otherMoney: null,
  page: {
    pages: [{ url: `https://shop.example/${n}`, answers: 2 }],
    answers: 7,
    named: 0,
    tell: null,
    said: [],
    unmet: [],
    unsaid: ['Dry'],
    best: 40,
    ...page,
  },
  ...over,
});

it('looks into the prompts that miss the brand on the most platforms, up to a limit', () => {
  const many = Array.from({ length: MOST_ASKED + 3 }, (_, i) => row(i));
  const worst = row(MOST_ASKED + 2, { platform: 'gemini-web' });
  const fine = row(99, {}, { named: 7, tell: 'recommended' });
  const deleted = row(98, { promptId: null });
  const { asks, left } = asksOf([...many, worst, fine, deleted]);
  expect(asks).toHaveLength(MOST_ASKED);
  expect(left).toBe(3);
  expect(asks[0]).toEqual({
    key: `q${MOST_ASKED + 2}@TR`,
    promptId: `q${MOST_ASKED + 2}`,
    region: 'TR',
    platforms: ['chatgpt-web', 'gemini-web'],
    gone: [],
  });
});

it('puts one of each kind first, of the prompts shown', () => {
  const rows = [row(1), row(2), row(3)];
  const site = { site: 'forum.example', kind: 'forum' as const, answers: 3, rival: null };
  const found = {
    articles: [
      { key: 'q9@TR', title: 'Of another stage', prompts: [] },
      { key: 'q1@TR', title: 'Shoes', prompts: ['Question 1'] },
    ],
    sites: [{ key: 'q2@TR', ...site }],
  };
  const first = firstSuggestions(rows, found);
  expect(first.map((s) => s.kind)).toEqual(['page', 'article', 'site']);
  expect(first[1]).toMatchObject({ article: { title: 'Shoes' } });
  // Without those, pages alone.
  expect(firstSuggestions(rows, null).map((s) => s.kind)).toEqual(['page', 'page', 'page']);
});
