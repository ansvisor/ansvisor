/** The room a day's label takes on a chart's axis in any language, with the space around it, in pixels. */
const LABEL_ROOM = 72;

/**
 * The days a chart's axis may label (its XAxis `ticks`): as many as fit its
 * width, evenly apart, the latest always one of them. Without it, recharts
 * writes every day's label into the page and measures it to find which ones
 * fit, and each measure makes the browser lay the whole page out again.
 */
export function axisDays(days: string[], width: number): string[] {
  const fit = Math.max(2, Math.floor(width / LABEL_ROOM));
  const step = Math.ceil(days.length / fit);
  return step <= 1 ? days : days.filter((_, i) => (days.length - 1 - i) % step === 0);
}
