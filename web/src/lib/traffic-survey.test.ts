import { describe, expect, it } from 'vitest';
import {
  AI_SURVEY_ANSWERS,
  SURVEY_ANSWERS,
  isSurveyAnswer,
  summarizeSurvey,
} from './traffic-survey';

/**
 * The thank-you survey's card figures (00613) from brand_survey_answers'
 * counts: each answer's share, most first and Other last, how many named an
 * AI assistant, and how many of those came without a click.
 */

describe('summarizeSurvey', () => {
  it('ranks the answers, keeps Other last and counts the AI ones without a click', () => {
    const summary = summarizeSurvey([
      { answer: 'google', ai_visit: false, answers: 6 },
      { answer: 'chatgpt', ai_visit: true, answers: 3 },
      { answer: 'chatgpt', ai_visit: false, answers: 4 },
      { answer: 'other', ai_visit: false, answers: 9 },
      { answer: 'gemini', ai_visit: false, answers: '2' },
      { answer: 'social', ai_visit: true, answers: 1 },
    ]);
    expect(summary.total).toBe(25);
    expect(summary.rows.map((r) => [r.answer, r.count, r.ai])).toEqual([
      ['chatgpt', 7, true],
      ['google', 6, false],
      ['gemini', 2, true],
      ['social', 1, false],
      ['other', 9, false],
    ]);
    expect(summary.rows[0].share).toBeCloseTo(0.28);
    expect(summary.ai).toBe(9);
    expect(summary.aiShare).toBeCloseTo(0.36);
    // An AI visit with an AI answer isn't "without a click"; social media never counts.
    expect(summary.noClick).toBe(6);
  });

  it('breaks a tie in the list’s own order', () => {
    const summary = summarizeSurvey([
      { answer: 'recommendation', ai_visit: false, answers: 2 },
      { answer: 'perplexity', ai_visit: false, answers: 2 },
    ]);
    expect(summary.rows.map((r) => r.answer)).toEqual(['perplexity', 'recommendation']);
  });

  it('leaves out an answer off the list, and empty counts', () => {
    const summary = summarizeSurvey([
      { answer: 'tiktok', ai_visit: false, answers: 5 },
      { answer: 'copilot', ai_visit: false, answers: 0 },
    ]);
    expect(summary).toEqual({ total: 0, rows: [], ai: 0, aiShare: 0, noClick: 0 });
  });

  it('knows the eight answers, four of them AI assistants', () => {
    expect(SURVEY_ANSWERS).toHaveLength(8);
    expect(AI_SURVEY_ANSWERS).toEqual(['chatgpt', 'gemini', 'perplexity', 'copilot']);
    expect(isSurveyAnswer('google')).toBe(true);
    expect(isSurveyAnswer('Google')).toBe(false);
    expect(isSurveyAnswer(undefined)).toBe(false);
  });
});
