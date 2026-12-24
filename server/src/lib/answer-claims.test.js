import { describe, expect, it } from 'vitest';
import { claimAnswers, heldAnswerCount } from './answer-claims.js';

describe('claimAnswers', () => {
  it('leaves out what another run of the brand is asking, and holds the rest', () => {
    const first = claimAnswers('b1', ['p1|chatgpt-web||', 'p2|chatgpt-web||']);
    expect(first.taken).toEqual(new Set());

    const second = claimAnswers('b1', ['p2|chatgpt-web||', 'p3|chatgpt-web||']);
    expect(second.taken).toEqual(new Set(['p2|chatgpt-web||']));
    expect(heldAnswerCount('b1')).toBe(3);

    // Another brand's runs never meet these.
    const other = claimAnswers('b2', ['p2|chatgpt-web||']);
    expect(other.taken).toEqual(new Set());

    first.release();
    second.release();
    other.release();
    expect(heldAnswerCount('b1')).toBe(0);
    expect(heldAnswerCount('b2')).toBe(0);
  });

  it('frees a run’s pairs when it ends, so the next run may ask them', () => {
    const first = claimAnswers('b1', ['p1|gemini-web|TR|']);
    first.release();
    // A second release frees nothing another run holds since.
    const next = claimAnswers('b1', ['p1|gemini-web|TR|']);
    first.release();
    expect(next.taken).toEqual(new Set());
    expect(heldAnswerCount('b1')).toBe(1);
    next.release();
    expect(heldAnswerCount('b1')).toBe(0);
  });
});
