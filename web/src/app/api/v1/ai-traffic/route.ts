import { NextResponse } from 'next/server';
import { authenticateMcpRequest } from '@/lib/mcp-auth';
import { csvResponse, parseCsvFormat } from '@/lib/api/csv-response';
import { getAiTrafficFor } from '@/lib/mcp/data';

const CSV_COLUMNS = ['list', 'name', 'visits'];

/**
 * GET /api/v1/ai-traffic
 *
 * AI-referred traffic breakdown for the Public Metrics API — total visits
 * plus platform / top-page / country splits from the tracking pixel. Same
 * data-layer function the MCP `get_ai_traffic` tool uses, same ownership
 * guarantee. Query params: brand_id (required), date_from, date_to.
 */
export async function GET(req: Request) {
  const auth = await authenticateMcpRequest(req);
  if (auth instanceof NextResponse) return auth;

  const url = new URL(req.url);
  const format = parseCsvFormat(url);
  if (format instanceof NextResponse) return format;

  const brandId = url.searchParams.get('brand_id');
  if (!brandId) {
    return NextResponse.json({ error: 'brand_id is required' }, { status: 400 });
  }

  try {
    const result = await getAiTrafficFor(auth, {
      brandId,
      dateFrom: url.searchParams.get('date_from') ?? undefined,
      dateTo: url.searchParams.get('date_to') ?? undefined,
    });
    if (!result) {
      return NextResponse.json({ error: 'Brand not found' }, { status: 404 });
    }
    if (format === 'csv') {
      return csvResponse(url, 'ai-traffic', CSV_COLUMNS, [
        ...result.platform_breakdown.map((p) => ({ list: 'platform', name: p.platform, ...p })),
        ...result.top_pages.map((p) => ({ list: 'page', name: p.url, ...p })),
        ...result.country_breakdown.map((c) => ({ list: 'country', name: c.country, ...c })),
      ]);
    }
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
