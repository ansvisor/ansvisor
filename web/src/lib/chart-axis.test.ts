import { expect, it } from 'vitest';
import { axisDays } from './chart-axis';

const days = (n: number) => Array.from({ length: n }, (_, i) => `d${i}`);

it('labels every day while they fit', () => {
  expect(axisDays(days(7), 700)).toEqual(days(7));
  expect(axisDays([], 700)).toEqual([]);
});

it('labels as many as fit the width, evenly, the latest one of them', () => {
  const shown = axisDays(days(90), 700);
  expect(shown).toHaveLength(9);
  expect(shown.at(-1)).toBe('d89');
  expect(shown.at(-2)).toBe('d79');
  expect(axisDays(days(90), 300)).toHaveLength(4);
});

it('labels two on a chart too narrow for more', () => {
  expect(axisDays(days(90), 40)).toEqual(['d44', 'd89']);
});
