import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { COUNTRY_CURRENCY, currencyOfRegion } from './country-currencies.js';

it('has the first currency the web lists for each country', () => {
  const web = readFileSync(
    new URL('../../../web/src/lib/shopping/country-currencies.ts', import.meta.url),
    'utf8',
  );
  const first = [...web.matchAll(/\b([A-Z]{2}): \['([A-Z]{3})'/g)].map((m) => [m[1], m[2]]);
  expect(first.length).toBeGreaterThan(200);
  expect(COUNTRY_CURRENCY).toEqual(Object.fromEntries(first));
});

it('knows a country, its states and its cities', () => {
  expect(['TR', 'US-CA', 'TR~ISTANBUL', '', null, 'XX'].map(currencyOfRegion)).toEqual([
    'TRY',
    'USD',
    'TRY',
    null,
    null,
    null,
  ]);
});
