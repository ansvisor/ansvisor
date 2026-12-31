import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import messages from '../../../messages/en.json';
import { countOf, furthestBehind, passes, questionOf, stateOf } from './journey';
import { journeyWorkbook } from './journey-file';
import type { StoredAnswer } from './next-questions';

const answer = (
  named: boolean,
  rival: boolean,
  over: Partial<StoredAnswer> = {},
): StoredAnswer => ({
  platform: 'chatgpt-web',
  mention_count: named ? 1 : 0,
  citation_count: 0,
  competitor_mentions: rival ? [{ name: 'Rival Inc', mention_count: 1 }] : [],
  citations: [{ url: 'https://www.forum.example/a' }],
  ...over,
});
const answers = (named: number, rival: number, of: number) =>
  Array.from({ length: of }, (_, i) => answer(i < named, i < rival));
const question = (of: StoredAnswer[], tracked = true, active = true) =>
  questionOf(
    {
      text: 'Which last longest?',
      sources: ['google'],
      step: 'compare',
      prompt: tracked ? { id: 'q', active } : null,
      result: null,
    },
    of,
  );

describe('how a question stands', () => {
  it('never calls one absent that is not tracked or has no answers', () => {
    expect(stateOf(question([], false))).toBe('untracked');
    expect(stateOf(question([]))).toBe('unknown');
    expect(stateOf(question([], true, false))).toBe('paused');
    expect(stateOf(question(answers(0, 0, 2)))).toBe('absent');
    expect(stateOf(question(answers(1, 0, 3)))).toBe('few');
    expect(stateOf(question(answers(2, 0, 4)))).toBe('strong');
  });

  it('is counted by platform, with the competitor and site most answers have', () => {
    const one = question([
      ...answers(1, 2, 3),
      answer(false, false, { platform: 'gemini-web', citation_count: 1 }),
    ]);
    expect(one).toMatchObject({
      standing: { answers: 4, present: 2, rival: 'Rival Inc' },
      platforms: [
        { id: 'chatgpt-web', answers: 3, present: 1, named: 1 },
        { id: 'gemini-web', answers: 1, present: 1, named: 0 },
      ],
      rivalAnswers: 2,
      site: 'forum.example',
    });
  });

  it('is filtered and counted without guessing', () => {
    const all = [question([], false), question(answers(0, 0, 2)), question(answers(2, 0, 2))];
    expect(all.map((q) => passes(q, 'behind'))).toEqual([false, true, false]);
    expect(all.map((q) => passes(q, 'untracked'))).toEqual([true, false, false]);
    expect(countOf(all)).toEqual({ strong: 1, few: 0, absent: 1, unknown: 1 });
  });
});

describe('the step furthest behind', () => {
  it('is the one a competitor leads the most, by its part of the answers', () => {
    expect(
      furthestBehind({
        learn: answers(2, 5, 10),
        compare: answers(0, 5, 5),
        choose: answers(9, 10, 10),
      }),
    ).toEqual({ behind: { step: 'compare', rival: 'Rival Inc' }, tooFew: false });
  });

  it('is none when nobody leads, or with too few answers', () => {
    const none = { learn: [], compare: [], choose: [] };
    expect(furthestBehind({ ...none, learn: answers(5, 5, 5) })).toEqual({
      behind: null,
      tooFew: false,
    });
    expect(furthestBehind({ ...none, learn: answers(0, 4, 4) })).toEqual({
      behind: null,
      tooFew: true,
    });
  });
});

it('saves a row for each question, with only what is known', () => {
  const t = createTranslator({ locale: 'en', messages, namespace: 'simulation.journey' });
  const known = {
    ...question(answers(1, 2, 4)),
    result: { stage: 'mofu' as const, share: 12.4, rival: { name: 'Rival Inc', share: 50 } },
  };
  const { sheets, rows } = journeyWorkbook(
    { prompt: { id: 'p', text: 'Best shoes?' }, questions: [known, question([], false)] },
    t as never,
  );
  const data = sheets[0].data as unknown as { value: string }[][];
  expect(rows).toBe(2);
  expect(data[0].map((c) => c.value).slice(4, 7)).toEqual([
    'Where you stand',
    'ChatGPT',
    'Most named competitor',
  ]);
  expect(data[1]).toEqual([
    'Best shoes?',
    'Compare',
    'Which last longest?',
    'Google',
    'Few: 1 / 4',
    '1 / 4',
    'Rival Inc',
    '2 / 4',
    'forum.example',
    12,
    50,
  ]);
  expect(data[2].slice(4)).toEqual(['Not tracked', null, null, null, null, null, null]);
});
