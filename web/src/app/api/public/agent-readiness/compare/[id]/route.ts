import { isCloud } from '@/config/plans';
import { isComparisonId } from '@/lib/public-tools/compare-readiness';
import { answer, askReadinessApi } from '../../_api';

/**
 * GET /api/public/agent-readiness/compare/<id>: a kept comparison, by its
 * link (#3848). It reads neither site. Kept by no cache, so one taken away is
 * gone at once.
 */
export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isCloud()) return answer(404, 'not_found');
  const { id } = await params;
  if (!isComparisonId(id)) return answer(404, 'gone');
  const { status, body } = await askReadinessApi('/comparison', { id }, request.headers);
  return answer(status, body);
}
