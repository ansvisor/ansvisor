import {
  perDay,
  type ComparedFigure,
  type ComparedPeriods,
  type CompareState,
} from '@/lib/insights-compare';
import type { KpiKey } from '@/lib/insights-kpi-pins';
import { numberFormat } from '@/lib/number-format';
import { ABOUT_THE_SAME, signedValue, type Change, type ChangeWords } from './kpi-format';

/** What the page's cards and charts say of the period compared with. */
export interface Compared {
  periods: ComparedPeriods;
  state: CompareState;
  /** "Last year", "Other period": short, for the cards and the trend. */
  name: string;
  samePrompts: number;
  figures: Partial<Record<KpiKey, ComparedFigure>>;
}

/**
 * A card's change and line while a period was chosen: both periods' figures
 * on the prompts they share, or that the other one has no data (never a 0).
 */
export function comparedCard(
  compared: Compared,
  key: KpiKey,
  {
    t,
    words,
    locale,
    low,
  }: {
    /** The `insights.compareWith` messages. */
    t: (key: string, values?: Record<string, string>) => string;
    words: ChangeWords;
    locale: string;
    /** Too few answers behind the card to show a change: its own line says so. */
    low: boolean;
  },
): { sub?: string; delta: Change | null } {
  const figure = compared.figures[key];
  if (!figure) return { sub: t('cardNoData', { period: compared.name }), delta: null };
  if (low) return { delta: null };
  const f = numberFormat(locale);
  const write = (value: number) => {
    if (figure.as === 'percent') return f.percent(value, 1);
    if (figure.as === 'signed') return signedValue(value, locale);
    if (figure.as === 'position') return `#${f.number(value)}`;
    if (figure.as === 'count') return f.compact(value);
    return f.number(value);
  };
  const prev = write(figure.prev);
  const steady =
    figure.as === 'count' || figure.as === 'position'
      ? figure.change === 0
      : Math.abs(figure.change) < ABOUT_THE_SAME;
  // A lower position is the better one.
  const better = figure.as === 'position' ? figure.change < 0 : figure.change > 0;
  return {
    sub: t(figure.as === 'count' && perDay(compared.periods) ? 'cardPerDay' : 'card', {
      period: compared.name,
      prev,
      cur: write(figure.cur),
    }),
    delta: steady
      ? { text: words.same, tone: 'neutral' }
      : {
          text: words.from(figure.change > 0 ? 'up' : 'down', prev),
          tone: better ? 'good' : 'bad',
        },
  };
}
