import { currencyOfRegion } from '../country-currencies.js';

/**
 * The money one country's customers count in. An audience is written once for
 * every country, so its price need takes the currency of the country being
 * simulated, and a persona the amount given in that currency. Nothing is ever
 * converted: an amount in another currency isn't used there.
 */

const priceOf = (needs) => needs.find((n) => n.kind === 'price');

/** The country's own currency; without a country, the one the audience was written with. */
export const currencyIn = (region, needs) =>
  currencyOfRegion(region) ?? priceOf(needs)?.currency ?? null;

/** The needs as that country's answers are read for them. */
export const needsIn = (needs, region) =>
  needs.map((n) => (n.kind === 'price' ? { ...n, currency: currencyIn(region, needs) } : n));

/** The personas with that country's amount each, for the engine: null where none was given. */
export const personasIn = (personas, needs, region) => {
  const currency = currencyIn(region, needs);
  return personas.map(({ budgets, ...p }) => ({ ...p, budget: budgets?.[currency] ?? null }));
};

/** The currencies an amount can be given in: those of the countries tracked, the main one's first. */
export function currenciesOf(needs, regions, own) {
  if (!priceOf(needs)) return [];
  const all = [...regions].map((region) => currencyIn(region, needs)).filter(Boolean);
  const main = currencyOfRegion(own);
  return [...new Set(all.includes(main) ? [main, ...all] : all)];
}
