import { describe, expect, it } from 'vitest';
import { ROW_HEIGHT, WINDOW_MARGIN, drawnRuns, rowOffsets, rowsInSight } from './windowed-rows';

const keys = Array.from({ length: 1000 }, (_, i) => `p${i}`);

describe('which rows of a long table are drawn', () => {
  it('places each row by its own height, else the average, else a guess', () => {
    expect(rowOffsets(['a', 'b', 'c'], new Map([['b', 90]]), 40)).toEqual([0, 40, 130, 170]);
    expect(rowOffsets(['a'], new Map(), null)).toEqual([0, ROW_HEIGHT]);
  });

  it('takes the rows in sight and a margin on each side, however many there are', () => {
    const offsets = rowOffsets(keys, new Map(), 50);
    const margin = Math.ceil(WINDOW_MARGIN / 50);
    const { start, end } = rowsInSight(offsets, 20_000, 600);
    expect(start).toBeGreaterThanOrEqual(400 - margin);
    expect(start).toBeLessThan(400);
    expect(end).toBeGreaterThan(412);
    expect(end).toBeLessThanOrEqual(412 + margin);
  });

  it('stops at the first and the last row, past them too', () => {
    const offsets = rowOffsets(keys, new Map(), 50);
    expect(rowsInSight(offsets, -500, 600).start).toBe(0);
    expect(rowsInSight(offsets, 49_400, 600).end).toBe(1000);
    expect(rowsInSight(offsets, 90_000, 600)).toEqual({ start: 999, end: 1000 });
    expect(rowsInSight([0], 0, 600)).toEqual({ start: 0, end: 0 });
  });

  it('joins the runs that touch and cuts them to the rows there are', () => {
    expect(
      drawnRuns(100, [
        { start: 40, end: 60 },
        { start: 0, end: 21 },
        { start: 60, end: 61 },
        { start: 98, end: 120 },
      ]),
    ).toEqual([
      { start: 0, end: 21 },
      { start: 40, end: 61 },
      { start: 98, end: 100 },
    ]);
  });
});
