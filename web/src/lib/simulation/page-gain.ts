/** What one page could bring in if its suggestions were done, from the brand's own Google Analytics. */

/** The days looked back on, today left out: it isn't over. */
export const GAIN_DAYS = 30;

/** What AI brought to the page in those days. */
export interface PageTraffic {
  visits: number;
  /** The site sells online: Analytics counted a purchase on it in those days. */
  sells: boolean;
  sales: number;
  revenue: number;
  keyEvents: number;
  currency: string | null;
}

/** The average times chosen of 100, now and with every suggestion done. */
export interface PageRise {
  from: number;
  to: number;
}

export type PageGain =
  | {
      /** What the range counts: an amount, sales without one, or key events. */
      of: 'money' | 'sales' | 'keyEvents';
      least: number;
      most: number;
      /** It rests on so few that it is a rough idea at best. */
      few: boolean;
    }
  | { none: 'older' | 'notChosen' | 'noRise' | 'noSales' | 'small' };

/** However much the chosen times may rise, no more than this much more is said. */
const MOST_MORE = 3;
const FEW = 5;

/** Two digits are all an estimate knows. */
function rough(n: number) {
  const step = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(n, 1))) - 1);
  return Math.round(n / step) * step;
}

/**
 * What more the page could bring in a month: half to all of the rise in how
 * often it is chosen, on top of what its AI visits bring today. Those are the
 * visits times the page's own conversion rate and basket, so nothing is taken
 * from other pages or brands. No range without a sale or without being chosen
 * today: there is nothing to work it out from.
 */
export function gainOf(
  rise: PageRise | null,
  { sells, sales, revenue, keyEvents }: PageTraffic,
): PageGain {
  if (!rise) return { none: 'older' };
  if (rise.from <= 0) return { none: 'notChosen' };
  if (rise.to <= rise.from) return { none: 'noRise' };
  const count = sells ? sales : keyEvents;
  if (count <= 0) return { none: 'noSales' };
  // Refunds can take the amount below nothing: the sales are counted then.
  const of = !sells ? 'keyEvents' : revenue > 0 ? 'money' : 'sales';
  const most = Math.min(MOST_MORE, rise.to / rise.from - 1) * (of === 'money' ? revenue : count);
  if (Math.round(most) < 1) return { none: 'small' };
  return { of, least: rough(most / 2), most: rough(most), few: count < FEW };
}
