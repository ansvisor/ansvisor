/**
 * AI Traffic's thank-you survey (00613): "How did you hear about us?", asked
 * by the snippet after an order or a form on a brand that turned it on. The
 * answers show the effect of AI that brings no click: people who name an AI
 * assistant though their browser has no visit from one on the site.
 *
 * No response rate is shown: the cards shown aren't counted, and most
 * conversions of visitors who didn't come from AI aren't stored, so there is
 * nothing true to divide by.
 */

/** What a visitor can answer, as the snippet sends it (server lib/traffic-survey.js). */
export const SURVEY_ANSWERS = [
  'chatgpt',
  'gemini',
  'perplexity',
  'copilot',
  'google',
  'social',
  'recommendation',
  'other',
] as const;

export type SurveyAnswer = (typeof SURVEY_ANSWERS)[number];

/** The answers that name an AI assistant. */
export const AI_SURVEY_ANSWERS: readonly SurveyAnswer[] = [
  'chatgpt',
  'gemini',
  'perplexity',
  'copilot',
];

export function isSurveyAnswer(value: unknown): value is SurveyAnswer {
  return typeof value === 'string' && (SURVEY_ANSWERS as readonly string[]).includes(value);
}

/** One count of brand_survey_answers: an answer, whether the browser had an AI visit, how many. */
export interface SurveyCount {
  answer: string;
  ai_visit: boolean;
  answers: number | string;
}

export interface SurveyRow {
  answer: SurveyAnswer;
  count: number;
  /** Its part of all answers, 0 to 1. */
  share: number;
  /** It names an AI assistant. */
  ai: boolean;
}

export interface SurveySummary {
  /** Answers in the range. */
  total: number;
  /** Each answer given, most first, Other last. */
  rows: SurveyRow[];
  /** People who named an AI assistant, and their part of all answers. */
  ai: number;
  aiShare: number;
  /** Of those, the ones whose browser had no AI visit on the site: they came without a click. */
  noClick: number;
}

/** The card's figures from the read's counts; an answer off the list is left out. */
export function summarizeSurvey(counts: readonly SurveyCount[]): SurveySummary {
  const byAnswer = new Map<SurveyAnswer, number>();
  let ai = 0;
  let noClick = 0;
  for (const count of counts) {
    if (!isSurveyAnswer(count.answer)) continue;
    const n = Number(count.answers) || 0;
    if (n <= 0) continue;
    byAnswer.set(count.answer, (byAnswer.get(count.answer) ?? 0) + n);
    if (AI_SURVEY_ANSWERS.includes(count.answer)) {
      ai += n;
      if (!count.ai_visit) noClick += n;
    }
  }
  const total = [...byAnswer.values()].reduce((sum, n) => sum + n, 0);
  const rows = [...byAnswer.entries()]
    .map(([answer, count]) => ({
      answer,
      count,
      share: total ? count / total : 0,
      ai: AI_SURVEY_ANSWERS.includes(answer),
    }))
    .sort(
      (a, b) =>
        Number(a.answer === 'other') - Number(b.answer === 'other') ||
        b.count - a.count ||
        SURVEY_ANSWERS.indexOf(a.answer) - SURVEY_ANSWERS.indexOf(b.answer),
    );
  return { total, rows, ai, aiShare: total ? ai / total : 0, noClick };
}
