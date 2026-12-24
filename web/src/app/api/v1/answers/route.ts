import { NextResponse } from 'next/server';
import { authenticateMcpRequest } from '@/lib/mcp-auth';
import { csvResponse, parseCsvFormat } from '@/lib/api/csv-response';
import {
  ANSWERS_MAX_LIMIT,
  decodeAnswersCursor,
  isDateParam,
  isPlatformParam,
  isUuid,
  listAnswersFor,
  type AnswersCursor,
} from '@/lib/mcp/answers-export';

const CSV_COLUMNS = [
  'id',
  'prompt.id',
  'prompt.text',
  'platform',
  'model',
  'region',
  'created_at',
  'run',
  'brand.mention_count',
  'brand.position',
  'brand.brands_named',
  'visibility_score',
  'sentiment',
  'response',
  'citations',
  'competitors',
  'brand.citation_position',
  'fan_outs',
  'follow_up_questions',
];

/**
 * GET /api/v1/answers
 *
 * Every stored AI answer of a brand in full, cursor-paged oldest first:
 * the prompt, the response text, its citations, the competitors it names,
 * the brand's mentions and position, visibility score and sentiment, the
 * web searches the platform ran (fan-outs) and ChatGPT's follow-up questions. For
 * moving the answers into the customer's own systems.
 * Query params: brand_id (required), date_from, date_to, platform,
 * prompt_id, limit (1-500, default 100), cursor (the last page's next_cursor).
 */
export async function GET(req: Request) {
  const auth = await authenticateMcpRequest(req);
  if (auth instanceof NextResponse) return auth;

  const url = new URL(req.url);
  const bad = (error: string) => NextResponse.json({ error }, { status: 400 });

  const format = parseCsvFormat(url);
  if (format instanceof NextResponse) return format;

  const brandId = url.searchParams.get('brand_id');
  if (!brandId) return bad('brand_id is required');
  if (!isUuid(brandId)) return bad('brand_id must be a UUID');

  const dateFrom = url.searchParams.get('date_from') || undefined;
  const dateTo = url.searchParams.get('date_to') || undefined;
  if (dateFrom && !isDateParam(dateFrom)) {
    return bad('date_from must be a date (YYYY-MM-DD) or an ISO timestamp');
  }
  if (dateTo && !isDateParam(dateTo)) {
    return bad('date_to must be a date (YYYY-MM-DD) or an ISO timestamp');
  }

  const platform = url.searchParams.get('platform') || undefined;
  if (platform && !isPlatformParam(platform)) return bad('platform is not valid');

  const promptId = url.searchParams.get('prompt_id') || undefined;
  if (promptId && !isUuid(promptId)) return bad('prompt_id must be a UUID');

  let limit: number | undefined;
  const limitParam = url.searchParams.get('limit');
  if (limitParam !== null) {
    limit = Number(limitParam);
    if (!Number.isInteger(limit) || limit < 1 || limit > ANSWERS_MAX_LIMIT) {
      return bad(`limit must be a number between 1 and ${ANSWERS_MAX_LIMIT}`);
    }
  }

  let cursor: AnswersCursor | null = null;
  const cursorParam = url.searchParams.get('cursor');
  if (cursorParam) {
    cursor = decodeAnswersCursor(cursorParam);
    if (!cursor) return bad('cursor is not valid: pass the next_cursor of the last page');
  }

  try {
    const result = await listAnswersFor(auth, {
      brandId,
      dateFrom,
      dateTo,
      platform,
      promptId,
      limit,
      cursor,
    });
    if (!result) {
      return NextResponse.json({ error: 'Brand not found' }, { status: 404 });
    }
    if (format === 'csv') {
      return csvResponse(url, 'answers', CSV_COLUMNS, result.answers, result.next_cursor);
    }
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
