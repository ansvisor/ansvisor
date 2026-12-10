import { describe, expect, it } from 'vitest';
import { headingTag, spotMessage, targetCopyKind, visibilityText } from './target-prompts';

describe('targetCopyKind', () => {
  it.each([
    ['ecommerce', 'ecommerce'],
    ['b2b', 'b2b'],
    ['b2c', 'b2c'],
    ['app', 'app'],
  ] as const)('reads a %s site its own copy', (siteType, kind) => {
    expect(targetCopyKind(siteType)).toBe(kind);
  });

  it('reads neutral copy when the brand has no site type, or one it does not know', () => {
    expect(targetCopyKind(null)).toBe('neutral');
    expect(targetCopyKind(undefined)).toBe('neutral');
    expect(targetCopyKind('marketplace')).toBe('neutral');
  });
});

describe('headingTag', () => {
  it('names a heading level as people read it, kept to H1–H6', () => {
    expect(headingTag(2)).toBe('H2');
    expect(headingTag(0)).toBe('H1');
    expect(headingTag(9)).toBe('H6');
    expect(headingTag(Number.NaN)).toBe('H1');
  });
});

describe('spotMessage', () => {
  it('names the heading the answer is under', () => {
    expect(spotMessage({ kind: 'heading', level: 3, heading: 'Sizes' })).toEqual({
      key: 'underHeading',
      values: { tag: 'H3', heading: 'Sizes' },
    });
  });

  it('names the opening text, or only the menu and footer', () => {
    expect(spotMessage({ kind: 'intro' })).toEqual({ key: 'intro', values: {} });
    expect(spotMessage({ kind: 'rest' })).toEqual({ key: 'rest', values: {} });
    expect(spotMessage(null)).toBeNull();
  });
});

describe('visibilityText', () => {
  it('shows answers naming the brand out of all, none before any answer', () => {
    expect(visibilityText({ mentioned: 2, answers: 5 })).toBe('2/5');
    expect(visibilityText({ mentioned: 0, answers: 3 })).toBe('0/3');
    expect(visibilityText({ mentioned: 0, answers: 0 })).toBeNull();
  });
});
