import type { Outcome } from './results';

/** A result with the answers changed, as the API gives it (server lib/simulation/what-if.js). */

export interface WhatIfSide {
  share: number;
  low: number | null;
  high: number | null;
  outcomes: Record<Outcome, number>;
}

/** What the answers could say: `need:<id>` for each thing customers care about. */
export type WhatIfId = 'name' | 'recommend' | 'first' | `need:${string}`;

export interface WhatIf {
  before: WhatIfSide;
  /** Null while nothing is changed. */
  after: WhatIfSide | null;
  options: {
    id: WhatIfId;
    on: boolean;
    /** Customers it adds, next to the others chosen. */
    effect: number;
  }[];
  priceEffect: number | null;
  /** The two changes that win the most together; null where no two win anyone. */
  pair: { on: [WhatIfId, WhatIfId]; share: number } | null;
}

export interface WhatIfChoice {
  on: WhatIfId[];
  price: number | null;
}

/** The choice as the API's query. */
export function whatIfQuery({ on, price }: WhatIfChoice): string {
  const query = new URLSearchParams(on.map((id) => ['on', id]));
  if (price) query.set('price', String(price));
  return query.toString();
}

/**
 * How sure the difference is: `clear` only where the two ranges are apart,
 * `none` where nobody was won.
 */
export function verdictOf(before: WhatIfSide, after: WhatIfSide): 'clear' | 'unsure' | 'none' {
  if (after.share <= before.share) return 'none';
  return after.low !== null && before.high !== null && after.low > before.high ? 'clear' : 'unsure';
}

/** Whether two choices change the same, in whatever order they were ticked. */
export const sameChoice = (a: WhatIfChoice, b: WhatIfChoice) =>
  a.price === b.price && [...a.on].sort().join('\n') === [...b.on].sort().join('\n');
