import { NextResponse } from 'next/server';
import { authenticateMcpRequest } from '@/lib/mcp-auth';
import { csvResponse, parseCsvFormat } from '@/lib/api/csv-response';
import { getVisibilityTrendFor, type VisibilityTrendGranularity } from '@/lib/mcp/data';

const CSV_COLUMNS = [
  'date',
  'result_count',
  'avg_visibility_score',
  'total_mentions',
  'total_citations',
  'avg_competitor_score',
  'ai_visibility_score',
];

/**
 * GET /api/mcp/visibility-trend
 *
 * Parallel REST surface for the `get_visibility_trend` MCP tool — same
 * data-layer function, same ownership guarantee. Query params mirror the
 * MCP args: brand_id (required), date_from, date_to, granularity, model,
 * region, topic_id.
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

  const granularityParam = url.searchParams.get('granularity');
  let granularity: VisibilityTrendGranularity | undefined;
  if (granularityParam !== null) {
    if (granularityParam !== 'day' && granularityParam !== 'week') {
      return NextResponse.json({ error: 'granularity must be "day" or "week"' }, { status: 400 });
    }
    granularity = granularityParam;
  }

  try {
    const result = await getVisibilityTrendFor(auth, {
      brandId,
      dateFrom: url.searchParams.get('date_from') ?? undefined,
      dateTo: url.searchParams.get('date_to') ?? undefined,
      model: url.searchParams.get('model') ?? undefined,
      region: url.searchParams.get('region') ?? undefined,
      topicId: url.searchParams.get('topic_id') ?? undefined,
      granularity,
    });
    if (!result) {
      return NextResponse.json({ error: 'Brand not found' }, { status: 404 });
    }
    if (format === 'csv') {
      return csvResponse(url, 'visibility-trend', CSV_COLUMNS, result.buckets);
    }
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
