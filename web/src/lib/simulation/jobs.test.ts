import { createTranslator } from 'next-intl';
import { expect, it } from 'vitest';
import messages from '../../../messages/en.json';
import { jobsOf } from './jobs';
import type { OwnPage, ResultRow } from './results';
import { jobSteps, type SimulationText } from './words';

const t = createTranslator({
  locale: 'en',
  messages,
  namespace: 'simulation',
}) as unknown as SimulationText;

const row = (
  promptKey: string,
  page: Partial<OwnPage>,
  { share = 10, platform = 'chatgpt-web' } = {},
): ResultRow => ({
  id: `${promptKey} ${platform}`,
  promptKey,
  promptId: promptKey,
  region: '',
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
  otherMoney: null,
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

it('says what the page itself has of what a job is about', () => {
  const url = 'https://shop.example/a';
  const facts = [
    { need: 'Dry', says: 'missing' as const },
    { need: 'Light', says: 'yes' as const, quote: 'Only 200 g' },
    { need: 'Warm', says: 'no' as const },
  ];
  const pages = [{ url, answers: 3, state: 'read' as const, facts }];
  const [job] = jobsOf([row('a', { pages, unsaid: ['Light', 'Dry'] })]);
  expect(job.says).toEqual({ yes: ['Light'], no: [], missing: ['Dry'], unsure: [] });
  expect(jobSteps(t, job)).toEqual([
    "Not on this page: Dry. Add it, as long as it's true.",
    'Already on this page: Light. Make it easier to find.',
  ]);
  // Not read: only the answers are known.
  expect(jobSteps(t, jobsOf([row('b', {})])[0])).toEqual([
    'Check whether this page says it clearly.',
  ]);
});
