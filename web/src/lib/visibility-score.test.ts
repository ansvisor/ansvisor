import { describe, expect, it } from 'vitest';
import {
  computeAiVisibilityScore,
  POSITION_SUPPORT_ANSWERS,
  VISIBILITY_SCORE_WEIGHTS,
  visibilityScoreParts,
} from './visibility-score';

describe('computeAiVisibilityScore', () => {
  it('blends the three components with the canonical weights', () => {
    // position support: 5/(5+20) = 0.2 → effective pf = 0.8×0.2 = 0.16
    // 100 × (0.6×0.5 + 0.25×0.2 + 0.15×0.16) = 30 + 5 + 2.4 = 37.4
    expect(
      computeAiVisibilityScore({
        answers: 10,
        mentionAnswers: 5,
        citationAnswers: 2,
        positionFactor: 0.8,
      }),
    ).toBe(37.4);
  });

  it('treats a null position factor as zero contribution', () => {
    expect(
      computeAiVisibilityScore({
        answers: 10,
        mentionAnswers: 0,
        citationAnswers: 1,
        positionFactor: null,
      }),
    ).toBe(2.5);
  });

  it('returns null for an empty scope instead of a fake zero', () => {
    expect(
      computeAiVisibilityScore({
        answers: 0,
        mentionAnswers: 0,
        citationAnswers: 0,
        positionFactor: null,
      }),
    ).toBeNull();
  });

  it('approaches 100 as a perfect entity accumulates evidence', () => {
    // Large perfect scope: support 10000/10010 ≈ 1 → rounds to 100.
    expect(
      computeAiVisibilityScore({
        answers: 10_000,
        mentionAnswers: 10_000,
        citationAnswers: 10_000,
        positionFactor: 1,
      }),
    ).toBe(100);
    // Small perfect scope: the position term is still earning trust.
    // 100 × (0.6 + 0.25 + 0.15 × 7/27) = 88.9
    expect(
      computeAiVisibilityScore({
        answers: 7,
        mentionAnswers: 7,
        citationAnswers: 7,
        positionFactor: 1,
      }),
    ).toBe(88.9);
  });

  it('damps a perfect position average built on a thin sample', () => {
    // A competitor named first in 6 of 16k answers used to score a flat
    // 15-point position floor and outrank one named in 500+. Support 6/26
    // caps its position term at 3.5 points — below entities that are
    // actually present (an entity mentioned 25× in mid positions now ranks
    // above this one, which K=10 still got backwards).
    expect(
      computeAiVisibilityScore({
        answers: 16_332,
        mentionAnswers: 6,
        citationAnswers: 4,
        positionFactor: 1,
      }),
    ).toBe(3.5);
    // A high-volume competitor is effectively untouched by the shrinkage:
    // support 3892/3902 ≈ 0.997.
    expect(
      computeAiVisibilityScore({
        answers: 16_332,
        mentionAnswers: 3892,
        citationAnswers: 2608,
        positionFactor: 0.791,
      }),
    ).toBe(30.1);
  });

  it('rounds to one decimal', () => {
    // 100 × (0.6×1/3 + 0.25×1/3) = 28.333… → 28.3
    expect(
      computeAiVisibilityScore({
        answers: 3,
        mentionAnswers: 1,
        citationAnswers: 1,
        positionFactor: null,
      }),
    ).toBe(28.3);
  });

  it('weights sum to 1 so the score stays on a 0-100 scale', () => {
    const { mention, citation, position } = VISIBILITY_SCORE_WEIGHTS;
    expect(mention + citation + position).toBe(1);
    expect(POSITION_SUPPORT_ANSWERS).toBeGreaterThan(0);
  });
});

describe('visibilityScoreParts', () => {
  it('adds up to the score shown, to the tenth', () => {
    // Named 1st, 1st and 3rd in 3 of 6 answers, cited in 2: 30 + 8.33 + 1.52.
    const answers = { answers: 6, mentionAnswers: 3, citationAnswers: 2, positionFactor: 7 / 9 };
    expect(computeAiVisibilityScore(answers)).toBe(39.9);
    expect(visibilityScoreParts(answers)).toEqual({
      mention: 30,
      citation: 8.4,
      position: 1.5,
      gap: 'mention',
      fewMentions: true,
    });
    for (let mentionAnswers = 0; mentionAnswers <= 41; mentionAnswers += 1) {
      for (const citationAnswers of [0, 7, 41]) {
        const c = {
          answers: 41,
          mentionAnswers,
          citationAnswers,
          positionFactor: mentionAnswers ? 0.37 : null,
        };
        const { mention, citation, position } = visibilityScoreParts(c)!;
        expect(Math.round((mention + citation + position) * 10) / 10).toBe(
          computeAiVisibilityScore(c),
        );
      }
    }
  });

  it('says where the most points are missing', () => {
    const of = (mentionAnswers: number, citationAnswers: number) =>
      visibilityScoreParts({ answers: 30, mentionAnswers, citationAnswers, positionFactor: 1 })!;
    expect(of(15, 5).gap).toBe('mention');
    expect(of(30, 5).gap).toBe('citation');
    expect(of(30, 30).gap).toBeNull();
    expect(of(30, 30).fewMentions).toBe(false);
  });

  it('has nothing to say about no answers', () => {
    expect(
      visibilityScoreParts({
        answers: 0,
        mentionAnswers: 0,
        citationAnswers: 0,
        positionFactor: null,
      }),
    ).toBeNull();
  });
});
