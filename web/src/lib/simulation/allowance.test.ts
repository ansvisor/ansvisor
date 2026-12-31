import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { MONTHLY_SIMULATED_PROMPTS, planPrompts, shortOf } from './allowance';

it('gives the numbers the server holds a workspace to', () => {
  const server = readFileSync(
    join(process.cwd(), '..', 'server', 'src', 'config', 'simulation-allowance.js'),
    'utf8',
  );
  const numbers = [...server.matchAll(/^ {2}(\w+): (\d+),$/gm)].map(([, k, n]) => [k, Number(n)]);
  expect(Object.fromEntries(numbers)).toEqual(MONTHLY_SIMULATED_PROMPTS);
});

it('reads an agency contract before its Enterprise plan', () => {
  expect(planPrompts('enterprise', 'agency_10')).toBe(250);
  expect(planPrompts('enterprise', null)).toBe(0);
  expect(planPrompts('starter', null)).toBe(MONTHLY_SIMULATED_PROMPTS.starter);
});

it('says why a start does not fit', () => {
  const of = (limit: number, left: number) => ({ limit, left, used: limit - left, resetsAt: '' });
  expect(shortOf(null, 1000)).toBeNull();
  expect(shortOf(of(20, 5), 5)).toBeNull();
  expect(shortOf(of(20, 5), 6)).toBe('over');
  expect(shortOf(of(20, 0), 1)).toBe('used');
  expect(shortOf(of(0, 0), 1)).toBe('none');
});
