import { NextResponse } from 'next/server';
import { jsonToCsv } from '@/lib/csv';

/** The `format` query parameter: JSON unless it asks for CSV; a 400 for anything else. */
export function parseCsvFormat(url: URL): 'json' | 'csv' | NextResponse {
  const format = url.searchParams.get('format') ?? 'json';
  if (format === 'json' || format === 'csv') return format;
  return NextResponse.json({ error: 'format must be "json" or "csv"' }, { status: 400 });
}

/**
 * A CSV answer of `/api/v1`, saved as `<name>.csv`. With `nextCursor`, the next
 * page of `url` is in the Link header: relative, since the host the server sees
 * behind a proxy may not be the public one.
 */
export function csvResponse(
  url: URL,
  name: string,
  columns: readonly string[],
  rows: readonly object[],
  nextCursor?: string | null,
): NextResponse {
  const headers: Record<string, string> = {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${name}.csv"`,
  };
  if (nextCursor) {
    const next = new URL(url);
    next.searchParams.set('cursor', nextCursor);
    headers.Link = `<${next.pathname}${next.search}>; rel="next"`;
  }
  return new NextResponse(jsonToCsv(rows, columns), { headers });
}
