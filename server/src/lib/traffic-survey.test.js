import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CONVERSION_GOALS, EMAIL_SEGMENT, VISITOR_LIMITS } from './traffic-events.js';
import {
  SURVEY_ANSWERS,
  SURVEY_COPY,
  SURVEY_ORIGINS,
  surveyCopy,
  surveyRow,
} from './traffic-survey.js';

/**
 * The thank-you survey (00613): an answer is read with a schema and stored
 * only as the table takes it, with nothing of the visitor but a random id.
 */

const ID = 'Vq3xT0mZ8kLp2RwYbN5sQa';
const answer = (body = {}) => ({
  k: 'sv',
  id: ID,
  u: 'https://acme.example/order/thanks?email=ann@example.com#top',
  a: 'google',
  g: 'order',
  o: 'form',
  ...body,
});

describe('surveyRow', () => {
  it('keeps the answer, its conversion and its page, without the query string', () => {
    expect(surveyRow('b1', answer({ val: 129.5, cur: ' eur ' }))).toEqual({
      brand_id: 'b1',
      visitor_id: ID,
      answer: 'google',
      ai_visit: false,
      ai_source: null,
      goal: 'order',
      origin: 'form',
      value: 129.5,
      currency: 'EUR',
      url: 'https://acme.example/order/thanks',
    });
  });

  it('keeps no email in the page: its segment goes as a placeholder', () => {
    expect(surveyRow('b1', answer({ u: 'https://acme.example/welcome/ann@example.com' })).url).toBe(
      `https://acme.example/welcome/${EMAIL_SEGMENT}`,
    );
  });

  it('counts an AI visit only from a source on the list, stored under its key', () => {
    expect(surveyRow('b1', answer({ a: 'chatgpt', s: 'chat.openai.com' }))).toMatchObject({
      ai_visit: true,
      ai_source: 'chatgpt.com',
    });
    expect(surveyRow('b1', answer({ s: 'google.com' }))).toMatchObject({
      ai_visit: false,
      ai_source: null,
    });
  });

  it('keeps a currency only with an amount, and only a three-letter code', () => {
    expect(surveyRow('b1', answer({ cur: 'EUR' })).currency).toBeNull();
    expect(surveyRow('b1', answer({ val: 10, cur: 'euro' })).currency).toBeNull();
    expect(surveyRow('b1', answer({ val: 0 }))).toMatchObject({ value: 0, currency: null });
  });

  it('takes no answer off the list, no Shopify order and nothing malformed', () => {
    for (const body of [
      answer({ a: 'tiktok' }),
      answer({ o: 'shopify' }),
      answer({ g: 'purchase' }),
      answer({ g: undefined }),
      answer({ id: 'short' }),
      answer({ u: 'javascript:alert(1)' }),
      answer({ val: -1 }),
      answer({ val: 2e9 }),
      answer({ k: 'cv' }),
      null,
      'sv',
    ]) {
      expect(surveyRow('b1', body)).toBeNull();
    }
  });

  it('never keeps what the schema doesn’t name', () => {
    const row = surveyRow('b1', answer({ email: 'ann@example.com', n: 'Ann', ip: '203.0.113.7' }));
    expect(JSON.stringify(row)).not.toMatch(/ann|203\.0/i);
  });

  // 00615: the card may show in a test from the Settings card's Test link.
  it('keeps no answer sent from a test', () => {
    expect(surveyRow('b1', answer({ id: 'ansvisor-test-abc12345', s: 'test' }))).not.toBeNull();
    expect(
      surveyRow('b1', answer({ id: 'ansvisor-test-abc12345', s: 'test', test: 1 })),
    ).toBeNull();
  });
});

describe('the survey’s lists', () => {
  it('match the table’s checks (00613)', () => {
    const sql = readFileSync(
      new URL('../../../supabase/migrations/00613_ai_survey_answers.sql', import.meta.url),
      'utf8',
    );
    const list = (values) => values.map((v) => `'${v}'`).join(', ');
    expect(sql.replace(/\s+/g, ' ')).toContain(`answer in ( ${list(SURVEY_ANSWERS)} )`);
    expect(sql).toContain(`origin in (${list(SURVEY_ORIGINS)})`);
    expect(sql).toContain(`goal in (${list(CONVERSION_GOALS)})`);
  });

  it('let a visitor id store a few answers a day', () => {
    expect(VISITOR_LIMITS.survey).toEqual({ max: 3, windowMs: 24 * 60 * 60 * 1000 });
  });
});

describe('surveyCopy', () => {
  it('has the card’s six words in each of the app’s 13 languages', () => {
    expect(Object.keys(SURVEY_COPY).sort()).toEqual(
      ['ar', 'de', 'en', 'es', 'fr', 'it', 'ja', 'ko', 'nl', 'pl', 'pt', 'tr', 'zh'].sort(),
    );
    for (const [lang, words] of Object.entries(SURVEY_COPY)) {
      expect(words, lang).toHaveLength(6);
      for (const word of words) expect(word.trim(), lang).not.toBe('');
      // Unbranded: the card never names Ansvisor.
      expect(words.join(' '), lang).not.toMatch(/ansvisor/i);
    }
  });

  it('reads a page’s language by its first two letters, else English', () => {
    expect(surveyCopy('tr')[0]).toBe('Bizi nereden duydunuz?');
    expect(surveyCopy('pt-BR')).toBe(SURVEY_COPY.pt);
    expect(surveyCopy('ZH')).toBe(SURVEY_COPY.zh);
    expect(surveyCopy('xx')).toBe(SURVEY_COPY.en);
    expect(surveyCopy('')).toBe(SURVEY_COPY.en);
    expect(surveyCopy(undefined)).toBe(SURVEY_COPY.en);
    expect(surveyCopy('constructor')).toBe(SURVEY_COPY.en);
  });
});
