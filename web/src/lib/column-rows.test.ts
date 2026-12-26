import { describe, expect, it } from 'vitest';
import { rowsFromColumns } from './column-rows';

describe('rowsFromColumns', () => {
  it('gives each row its own value of every column', () => {
    expect(rowsFromColumns({ id: ['a', 'b'], runs: [1, null], tags: [['x'], []] })).toEqual([
      { id: 'a', runs: 1, tags: ['x'] },
      { id: 'b', runs: null, tags: [] },
    ]);
  });

  it('gives no rows for empty columns, or none', () => {
    expect(rowsFromColumns({ id: [], runs: [] })).toEqual([]);
    expect(rowsFromColumns({})).toEqual([]);
  });
});
