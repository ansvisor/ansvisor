import { describe, expect, it } from 'vitest';
import { TRACK_NOW_ARRIVING_MS, askedAtOnce } from './_track-now';

const NOW = Date.parse('2026-12-29T12:00:00Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const DAY = 24 * 60 * 60 * 1000;
const prompt = (id: string, createdAt: string, isActive = true) => ({ id, createdAt, isActive });

describe('askedAtOnce', () => {
  it("says a new brand's prompts just added are asked now, for a while", () => {
    const prompts = [
      prompt('new', ago(60_000)),
      prompt('old', ago(TRACK_NOW_ARRIVING_MS + 1)),
      prompt('paused', ago(60_000), false),
    ];
    expect([...askedAtOnce(prompts, ago(DAY), NOW)]).toEqual(['new']);
  });

  it('leaves them to the daily run on an older brand, or past its first 50', () => {
    expect(askedAtOnce([prompt('a', ago(0))], ago(20 * DAY), NOW).size).toBe(0);
    expect(askedAtOnce([prompt('a', ago(0))], undefined, NOW).size).toBe(0);
    const many = Array.from({ length: 51 }, (_, i) => prompt(`p${i}`, ago(0)));
    expect(askedAtOnce(many, ago(DAY), NOW).size).toBe(0);
  });
});
