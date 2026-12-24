import { afterEach, describe, expect, it } from 'vitest';
import { forgetReads, peekRead, readKey, rememberRead } from './read-cache';

afterEach(() => forgetReads());

describe('read cache', () => {
  it('serves what was kept, per brand and arguments', () => {
    rememberRead(readKey('b1', 'usage'), { left: 753 });
    expect(peekRead(readKey('b1', 'usage'))).toEqual({ left: 753 });
    expect(peekRead(readKey('b2', 'usage'))).toBeUndefined();
    expect(peekRead(readKey('b1', 'usage', 30))).toBeUndefined();
  });

  it('stops serving an entry after 30 minutes', () => {
    rememberRead(readKey('b1', 'counts'), 3, 0);
    expect(peekRead(readKey('b1', 'counts'), 30 * 60_000)).toBe(3);
    expect(peekRead(readKey('b1', 'counts'), 30 * 60_000 + 1)).toBeUndefined();
  });

  it("forgets one brand's reads, or all", () => {
    rememberRead(readKey('b1', 'a'), 1);
    rememberRead(readKey('b10', 'a'), 10);
    rememberRead(readKey('b2', 'a'), 2);
    forgetReads('b1');
    expect(peekRead(readKey('b1', 'a'))).toBeUndefined();
    expect(peekRead(readKey('b10', 'a'))).toBe(10);
    forgetReads();
    expect(peekRead(readKey('b2', 'a'))).toBeUndefined();
  });

  it('keeps at most 200 entries, dropping the oldest', () => {
    for (let i = 0; i <= 200; i++) rememberRead(readKey('b1', 'n', i), i);
    expect(peekRead(readKey('b1', 'n', 0))).toBeUndefined();
    expect(peekRead(readKey('b1', 'n', 200))).toBe(200);
  });
});
