/**
 * A line needs two points: with one, recharts draws nothing and the chart
 * looks empty. This gives the series a dot when it has a single value (a
 * brand's first day), and none otherwise.
 */
export function loneDot<Row extends object>(
  rows: readonly Row[],
  key: keyof Row & string,
  color: string,
): false | { r: number; fill: string; fillOpacity: number; strokeWidth: number } {
  let values = 0;
  for (const row of rows) {
    if (typeof row[key] === 'number' && ++values > 1) return false;
  }
  return values === 1 ? { r: 4, fill: color, fillOpacity: 1, strokeWidth: 0 } : false;
}
