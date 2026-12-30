/**
 * Customer simulation's results as the screens show them. Everything is
 * worked out on the server (server/src/lib/simulation); here rows are only
 * grouped and averaged.
 */

import type { WhatIfId, WhatIfSide } from './what-if';

export type ResultStage = 'tofu' | 'mofu' | 'bofu';
/** Closest to a purchase first: the stage a person opens on. */
export const RESULT_STAGES: ResultStage[] = ['bofu', 'mofu', 'tofu'];

export interface ResultRow {
  id: string;
  promptKey: string;
  text: string;
  topic: { id: string; name: string } | null;
  platform: string;
  stage: ResultStage;
  /** Percent of the customers. */
  share: number;
  low: number | null;
  high: number | null;
  rival: { name: string; share: number } | null;
}

export interface SimulationResults {
  run: { id: string; fromDay: string; toDay: string; finishedAt: string; customers: number } | null;
  rows: ResultRow[];
}

export interface ResultNeed {
  id: string;
  label: string;
  kind: 'price' | null;
  currency: string | null;
  period: 'month' | 'year' | 'once' | null;
}

export type Tell = 'best' | 'recommended' | 'reserved' | 'mentioned' | 'against';

export interface ResultBrand {
  id: string;
  name: string;
  own: boolean;
  share: number;
  /** What the answers say of it; null where none names it. */
  facts: {
    answers: number;
    tell: Tell;
    place: number;
    price: number | null;
    link: boolean;
    needs: Record<string, boolean | null>;
  } | null;
}

/** One main reason a customer didn't end up with the brand. */
export interface SimulationReason {
  key: ReasonKey;
  needId?: string;
}

export type ReasonKey = 'absent' | 'unseen' | 'must' | 'opinion' | 'unsaid' | 'unmet' | 'taste';

export type Outcome = 'own' | 'rival' | 'asked' | 'kept_looking' | 'nobody';
export const OUTCOMES: Outcome[] = ['own', 'rival', 'asked', 'kept_looking', 'nobody'];

export interface SavedTry {
  id: string;
  on: WhatIfId[];
  price: number | null;
  after: WhatIfSide;
}

export interface PredictionDetail {
  id: string;
  text: string;
  platform: string;
  stage: ResultStage;
  customers: number;
  share: number;
  low: number | null;
  high: number | null;
  outcomes: Record<Outcome, number>;
  answers: number;
  needs: ResultNeed[];
  brands: ResultBrand[];
  /** Null for a run of older rules. */
  why: { missed: number; reasons: (SimulationReason & { count: number })[] } | null;
  /** The "what if" tries saved for it, the oldest first. */
  tries: SavedTry[];
}

export interface QuestionResult {
  key: string;
  text: string;
  byPlatform: Map<string, ResultRow>;
  /** The competitor with the highest share on any one platform. */
  rival: { name: string; share: number; platform: string } | null;
}

export interface TopicResult {
  topic: { id: string; name: string } | null;
  questions: QuestionResult[];
}

export const average = (list: number[]) =>
  list.length ? list.reduce((sum, n) => sum + n, 0) / list.length : null;

/** The mean share of the questions with an answer there; null without any. */
export const platformAverage = (questions: QuestionResult[], platform: string) =>
  average(questions.flatMap((q) => q.byPlatform.get(platform)?.share ?? []));

/** One stage's rows as questions under their topics, those without one last. */
export function groupResults(rows: ResultRow[]): TopicResult[] {
  const topics = new Map<string, TopicResult>();
  const questions = new Map<string, QuestionResult>();
  for (const row of rows) {
    let question = questions.get(row.promptKey);
    if (!question) {
      question = { key: row.promptKey, text: row.text, byPlatform: new Map(), rival: null };
      questions.set(row.promptKey, question);
      const id = row.topic?.id ?? '';
      if (!topics.has(id)) topics.set(id, { topic: row.topic, questions: [] });
      topics.get(id)!.questions.push(question);
    }
    question.byPlatform.set(row.platform, row);
    if (row.rival && row.rival.share > (question.rival?.share ?? 0))
      question.rival = { ...row.rival, platform: row.platform };
  }
  return [...topics.values()].sort(
    (a, b) =>
      Number(!a.topic) - Number(!b.topic) ||
      (a.topic?.name ?? '').localeCompare(b.topic?.name ?? ''),
  );
}
