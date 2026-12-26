/**
 * Rows sent as an array per column (00716): a large brand's read writes each
 * column's name once instead of once a row. These turn them back into rows.
 */

/** Rows as columns: every array holds one value a row, in the same order. */
export type ColumnRows<T> = { [K in keyof T]-?: T[K][] };

export function rowsFromColumns<T extends object>(columns: Partial<ColumnRows<T>>): T[] {
  const entries = Object.entries(columns) as [string, unknown[]][];
  const count = entries[0]?.[1].length ?? 0;
  const rows: T[] = new Array(count);
  for (let i = 0; i < count; i += 1) {
    const row: Record<string, unknown> = {};
    for (const [name, values] of entries) row[name] = values[i];
    rows[i] = row as T;
  }
  return rows;
}
