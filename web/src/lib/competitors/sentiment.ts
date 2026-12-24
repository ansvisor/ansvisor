/** Answers by tone, as competitor_sentiment_daily (00688) counts them. */
export interface ToneCounts {
  positive: number;
  neutral: number;
  negative: number;
}

/** Each tone's whole-number share of the answers, adding up to 100, with n, the answers behind them. */
export interface ToneSplit {
  positive: number;
  neutral: number;
  negative: number;
  n: number;
}

const TONES = ['positive', 'neutral', 'negative'] as const;

/**
 * The tone of a brand's analysed answers as whole percentages that add up to
 * 100, by largest remainder, so a card's three numbers never read 101. Null
 * with no analysed answers: the card then shows no bar.
 */
export function toneSplit(counts: ToneCounts | null | undefined): ToneSplit | null {
  if (!counts) return null;
  const n = counts.positive + counts.neutral + counts.negative;
  if (n <= 0) return null;
  const exact = TONES.map((tone) => (counts[tone] * 100) / n);
  const pct = exact.map(Math.floor);
  const left = 100 - pct.reduce((a, b) => a + b, 0);
  exact
    .map((value, i) => ({ i, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest || a.i - b.i)
    .slice(0, left)
    .forEach(({ i }) => (pct[i] += 1));
  return { positive: pct[0], neutral: pct[1], negative: pct[2], n };
}
