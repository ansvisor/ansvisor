import { describe, expect, it } from 'vitest';
import {
  googleQuestions,
  nextQuestions,
  standingLevel,
  trackedAs,
  trackedSpellings,
  type StoredAnswer,
} from './next-questions';

const asked = (platform: string, ...follow_up_questions: string[]): StoredAnswer => ({
  platform,
  mention_count: 0,
  citation_count: 0,
  competitor_mentions: [],
  follow_up_questions,
});
const texts = (answers: StoredAnswer[], google: string[] = [], limit = 9) =>
  nextQuestions({ answers, google }, 'Best trail shoes', limit).map((q) => [
    q.text,
    q.sources.join('+'),
  ]);

describe('the questions asked next', () => {
  it('are ChatGPT’s most suggested first, the same one counted once however it is written', () => {
    expect(
      texts([
        asked('chatgpt-web', 'Which last longest?', 'which  last longest', 'Best trail shoes?'),
        asked('chatgpt-web', 'Are they warm?'),
        asked('chatgpt-web', 'Are they warm'),
        asked('gemini-web', 'Not shared by Gemini?'),
      ]),
    ).toEqual([
      ['Are they warm?', 'chatgpt'],
      ['Which last longest?', 'chatgpt'],
    ]);
  });

  it('merge one both sources ask, put it first, and take the rest in turn', () => {
    expect(
      texts(
        [asked('chatgpt-web', 'One?', 'Two?', 'Which trail shoes are waterproof and light?')],
        ['Three?', 'Are waterproof trail shoes light?', 'Four?'],
        4,
      ),
    ).toEqual([
      ['Which trail shoes are waterproof and light?', 'chatgpt+google'],
      ['One?', 'chatgpt'],
      ['Three?', 'google'],
      ['Two?', 'chatgpt'],
    ]);
  });

  it('keep apart questions that differ in a number or a word', () => {
    expect(
      texts([], ['Best running shoes under 100?', 'Best running shoes under 200?', 'Best tents?']),
    ).toHaveLength(3);
  });

  it('come from either source alone, or not at all', () => {
    expect(texts([], ['One?'])).toEqual([['One?', 'google']]);
    expect(texts([])).toEqual([]);
    expect(googleQuestions(null)).toEqual([]);
    expect(
      googleQuestions({ questions: [{ question: ' A  b? ' }, { question: 3 }, null] }),
    ).toEqual(['A b?']);
  });

  it('are found among the tracked prompts in any of their spellings', () => {
    const [question] = nextQuestions(
      { answers: [asked('chatgpt-web', 'Are they warm?'), asked('chatgpt-web', 'are they warm')] },
      'x',
      5,
    );
    expect(trackedSpellings([question])).toContain('are they warm');
    expect(trackedAs(question, [{ text: 'Other' }, { text: 'are they warm' }])).toEqual({
      text: 'are they warm',
    });
    expect(trackedAs(question, [{ text: 'Other' }])).toBeUndefined();
  });
});

it('calls half the answers or more strong, and says nothing without answers', () => {
  const level = (present: number, answers: number) =>
    standingLevel({ answers, present, rival: null });
  expect([level(2, 4), level(1, 4), level(0, 4), level(0, 0), standingLevel(null)]).toEqual([
    'strong',
    'few',
    'absent',
    'unknown',
    'unknown',
  ]);
});
