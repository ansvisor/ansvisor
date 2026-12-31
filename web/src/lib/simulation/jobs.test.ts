import { expect, it } from 'vitest';
import { jobsOf } from './jobs';
import type { OwnPage, ResultRow } from './results';

const row = (
  promptKey: string,
  page: Partial<OwnPage>,
  { share = 10, platform = 'chatgpt-web' } = {},
): ResultRow => ({
  id: `${promptKey} ${platform}`,
  promptKey,
  text: `${promptKey}?`,
  topic: null,
  regions: [],
  tags: [],
  platform,
  stage: 'bofu',
  share,
  low: null,
  high: null,
  rival: null,
  reason: null,
  page: {
    pages: [{ url: `https://shop.example/${promptKey}`, answers: 2 }],
    answers: 7,
    named: 3,
    tell: null,
    said: [],
    unmet: [],
    unsaid: ['Dry'],
    best: 40,
    ...page,
  },
});

it('has one job for a page, with what is left out most first', () => {
  const same = [{ url: 'https://shop.example/a', answers: 3 }];
  const jobs = jobsOf([
    row('a', { pages: same, unsaid: ['Light', 'Dry'] }),
    // The same prompt elsewhere cites no page: it still belongs to this one.
    row('a', { pages: [], unsaid: ['Dry'], best: 50 }, { platform: 'gemini-web' }),
    row('b', { pages: same, unsaid: ['Dry'] }),
  ]);
  expect(jobs).toEqual([
    {
      url: 'https://shop.example/a',
      prompts: ['a?', 'b?'],
      unsaid: ['Dry', 'Light'],
      unmet: [],
      effect: 'high',
      open: 'a gemini-web',
    },
  ]);
});

it('keeps the three with the most to win, and none without', () => {
  const jobs = jobsOf([
    row('low', { best: 14 }),
    row('chance', { best: 12 }),
    row('high', { best: 60, pages: [] }),
    row('medium', { best: 25, unsaid: [], unmet: ['Price'] }),
    row('medium too', { best: 24 }),
    row('nothing to say', { best: 90, unsaid: [] }),
  ]);
  expect(jobs.map((j) => [j.prompts[0], j.effect])).toEqual([
    ['high?', 'high'],
    ['medium?', 'medium'],
    ['medium too?', 'medium'],
  ]);
  expect(jobs[0].url).toBeNull();
  expect(jobs[1]).toMatchObject({ unsaid: [], unmet: ['Price'] });
});
