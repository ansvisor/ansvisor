/** A brand's invented customers, as the API gives them (server lib/simulation/personas.js). */

export const READS = ['skims', 'reads', 'studies'] as const;
export const TRUSTS = ['low', 'medium', 'high'] as const;
export const CONVINCED = ['easily', 'normally', 'hardly'] as const;
export const SPENDS = ['little', 'average', 'more'] as const;

export interface CustomerNeed {
  id: string;
  label: string;
  kind: 'price' | null;
  period: 'month' | 'year' | 'once' | null;
}

export interface Customer {
  /** Null until a new one is saved. */
  id: string | null;
  name: string;
  description: string;
  /** Its share of the customers, on any scale: `sharesOf` gives the percent. */
  share: number;
  /** By need, 0 (not at all) to 10. */
  priorities: Record<string, number>;
  mustHave: string | null;
  spends: (typeof SPENDS)[number] | null;
  /** The most it pays, by currency (ISO code): each country's customers count in their own. */
  budgets: Record<string, number>;
  reads: (typeof READS)[number];
  trusts: (typeof TRUSTS)[number];
  convinced: (typeof CONVINCED)[number];
}

export interface CustomerGroup {
  id: string;
  /** Null: the brand's own, for every topic without customers of its own. */
  topic: { id: string; name: string } | null;
  needs: CustomerNeed[];
  /** What an amount can be given in: the tracked countries' own, the main one's first. */
  currencies: string[];
  personas: Customer[];
  /** A person changed it. */
  edited: boolean;
  version: string;
}

export interface CustomerGroups {
  /** Customers one group can have. */
  limit: number;
  groups: CustomerGroup[];
}

/** How much a need matters, in words. */
export const MATTERS = ['none', 'little', 'some', 'lot'] as const;
export type Matters = (typeof MATTERS)[number];

/** What a word is saved as: the middle of the values it stands for. */
export const MATTERS_VALUE: Record<Matters, number> = { none: 0, little: 2, some: 5, lot: 9 };

export function mattersOf(value: number | undefined): Matters {
  if (!value || value <= 0) return 'none';
  if (value <= 3) return 'little';
  return value <= 7 ? 'some' : 'lot';
}

/** Each customer's percent of all. */
export function sharesOf(personas: readonly Customer[]): number[] {
  const total = personas.reduce((sum, p) => sum + p.share, 0);
  return personas.map((p) => (total ? (100 * p.share) / total : 100 / personas.length));
}

/** What is left for the others when one takes all but this. */
const LEAST = 1;
/** Every share has a floor, so no customer is scaled away. */
const FLOOR = 0.01;

/**
 * The customers with one at `percent` of all; the others keep their
 * proportions in what is left. The only one is always 100.
 */
export function withShare(personas: readonly Customer[], at: number, percent: number): Customer[] {
  if (personas.length < 2) return personas.map((p) => ({ ...p, share: 100 }));
  const mine = Math.min(100 - LEAST, Math.max(LEAST, percent));
  const rest = personas.reduce((sum, p, i) => (i === at ? sum : sum + p.share), 0);
  return personas.map((p, i) => ({
    ...p,
    share: i === at ? mine : Math.max(FLOOR, ((100 - mine) * p.share) / rest),
  }));
}

/** A new customer: average in everything, and every need matters some. */
export function newCustomer(needs: readonly CustomerNeed[]): Customer {
  return {
    id: null,
    name: '',
    description: '',
    share: 10,
    priorities: Object.fromEntries(needs.map((n) => [n.id, MATTERS_VALUE.some])),
    mustHave: null,
    spends: needs.some((n) => n.kind === 'price') ? 'average' : null,
    budgets: {},
    reads: 'reads',
    trusts: 'medium',
    convinced: 'normally',
  };
}

/** Whether one can be saved: it has a name and something matters to it. */
export const isComplete = (c: Customer) =>
  Boolean(c.name.trim()) && Object.values(c.priorities).some((v) => v > 0);
