/**
 * Simulation packs (00840) as the screens use them: more prompts to simulate,
 * bought once in Settings › Billing › Add-ons. Nothing here knows a price: the
 * catalog's come with what is on sale.
 */

/** What the workspace can do for more: buy packs, or move to Growth, which can. Null: neither. */
export type PackOffer = 'buy' | 'growth' | null;

export interface PackSize {
  units: number;
  priceCents: number;
}

/** How many of each size, by its units ("100"). */
export type SimulationCounts = Record<string, number>;

/** How many of one size a payment takes, as a content pack (00749). */
export const MAX_PER_SIZE = 10;

/** The packs in a cart, in the sizes' order, and what they come to. */
export function simulationCart(sizes: readonly PackSize[], counts: SimulationCounts) {
  const lines = sizes
    .map((size) => ({ size, count: counts[size.units] ?? 0 }))
    .filter((line) => line.count > 0)
    .map((line) => ({ ...line, cents: line.size.priceCents * line.count }));
  return {
    lines,
    units: lines.reduce((sum, l) => sum + l.size.units * l.count, 0),
    cents: lines.reduce((sum, l) => sum + l.cents, 0),
  };
}

/**
 * What the cart opens with for someone short of `need`: the smallest pack that
 * covers it, or as many of the largest as it takes. Nothing without a need.
 */
export function packsFor(sizes: readonly PackSize[], need: number | null): SimulationCounts {
  if (!need || !sizes.length) return {};
  const sorted = [...sizes].sort((a, b) => a.units - b.units);
  const one = sorted.find((size) => size.units >= need);
  if (one) return { [one.units]: 1 };
  const largest = sorted.at(-1)!;
  return { [largest.units]: Math.min(MAX_PER_SIZE, Math.ceil(need / largest.units)) };
}

/** The side of the simulation someone came from, and goes back to. */
export type PackReturn = 'people' | 'agents';

const PATH = '/dashboard/settings/billing';
export const PACKS_ANCHOR = 'simulation-packs';

/** Billing's packs, with as many picked as `need` takes and a way back to `from`. */
export function packsHref(from: PackReturn, need: number): string {
  const query = new URLSearchParams({ view: 'addons', back: from });
  if (need > 0) query.set('need', String(need));
  return `${PATH}?${query}#${PACKS_ANCHOR}`;
}

/** Billing's plans, for a plan that can't buy packs. */
export const PLANS_HREF = `${PATH}?view=plans`;

/** What an address made by packsHref asks for. */
export function askedForPacks(search: string): { from: PackReturn | null; need: number | null } {
  const query = new URLSearchParams(search);
  const from = query.get('back');
  const need = Number(query.get('need'));
  return {
    from: from === 'people' || from === 'agents' ? from : null,
    need: Number.isInteger(need) && need > 0 && need <= 1_000_000 ? need : null,
  };
}

export const backHref = (from: PackReturn) =>
  from === 'agents' ? '/dashboard/simulation?side=agents' : '/dashboard/simulation';
