import { describe, expect, it } from 'vitest';
import { loneDot } from './chart-dot';

describe('loneDot', () => {
  it('marks a series’ only value, whatever other days have none', () => {
    const rows = [{ v: null }, { v: 38.2 }, { v: null }];
    expect(loneDot(rows, 'v', 'red')).toMatchObject({ r: 4, fill: 'red' });
    expect(loneDot([{ v: 0 }], 'v', 'red')).toMatchObject({ r: 4 });
  });

  it('leaves a line, and an empty chart, without dots', () => {
    expect(loneDot([{ v: 1 }, { v: null }, { v: 2 }], 'v', 'red')).toBe(false);
    expect(loneDot([{ v: null }], 'v', 'red')).toBe(false);
    expect(loneDot([] as { v: number }[], 'v', 'red')).toBe(false);
  });
});
