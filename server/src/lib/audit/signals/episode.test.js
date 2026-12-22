import { describe, expect, it } from 'vitest';
import { durationSeconds, transcriptSpeakers } from './episode.js';

describe('durationSeconds', () => {
  it.each([
    ['PT45M', 2700],
    ['PT1H2M3S', 3723],
    ['PT90S', 90],
    ['PT1.5M', 90],
    ['P1DT1H', 90000],
  ])('reads %s', (value, seconds) => {
    expect(durationSeconds(value)).toBe(seconds);
  });

  it.each(['', 'PT', 'P', '45 minutes', null, 12])('reads %s as none', (value) => {
    expect(durationSeconds(value)).toBeNull();
  });
});

describe('transcriptSpeakers', () => {
  it('names speakers who open at least two lines, after an optional timestamp', () => {
    expect(
      transcriptSpeakers([
        'Jane Doe: Welcome to the show.',
        '[00:12] Ali Veli: Thanks for having me.',
        'Jane Doe: Let us start.',
        '(01:05) Ali Veli: Sure.',
        'Note: edited for length.',
        'Q: one letter is not a name.',
        'Q: still not.',
      ]),
    ).toEqual(['Jane Doe', 'Ali Veli']);
  });

  it('reads no speaker in plain prose or a list of steps', () => {
    expect(
      transcriptSpeakers(['Step 1: open the app.', 'Step 2: sign in.', 'it was great: really']),
    ).toEqual([]);
  });
});
