import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

/**
 * GET /api/prompts/counts?brandId=…
 *
 * The counts beside the Prompts page's Suggestions and Topics tabs (the
 * owner's one-row mockup, 2026-11-30); Tracked's comes with the table's own
 * read. A route rather than a server action, as /api/prompts/usage is, so the
 * page fires it alongside its table load: Next.js runs a client's server
 * actions one at a time, and this request must never hold the table up.
 *
 * Suggestions counts what the Suggestions tab lists (the API's GET
 * /api/prompts/suggestions/:brandId): the brand's new suggestions, less a
 * Business Hub one past its 30 days. Topics counts the brand's active topics,
 * as the Topics tab lists them. Each tab sends its own count once it has read
 * its list, so the numbers follow what is added or dismissed there.
 */
// Any 8-4-4-4-12 hex id, as /api/prompts/usage takes: zod 4's uuid() rejects
// ids without a version digit, such as the seeded demo brands'.
const query = z.object({
  brandId: z
    .string()
    .regex(/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/),
});

/** The source of ChatGPT Business Hub's suggestions, listed for 30 days only. */
const BUSINESS_HUB_SOURCE = 'business_hub';

export async function GET(req: Request) {
  const parsed = query.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) {
    return NextResponse.json({ error: 'brandId must be a brand id' }, { status: 400 });
  }
  const { brandId } = parsed.data;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    // RLS: only a brand of the caller's own organization comes back, and the
    // counts are of rows the caller may read.
    const now = new Date().toISOString();
    const [brand, suggestions, topics] = await Promise.all([
      supabase.from('brands').select('id').eq('id', brandId).maybeSingle(),
      supabase
        .from('prompt_suggestions')
        .select('id', { count: 'exact', head: true })
        .eq('brand_id', brandId)
        .eq('status', 'new')
        .or(`source.neq.${BUSINESS_HUB_SOURCE},expires_at.gt."${now}"`),
      supabase
        .from('topics')
        .select('id', { count: 'exact', head: true })
        .eq('brand_id', brandId)
        .eq('is_active', true),
    ]);
    for (const res of [brand, suggestions, topics]) {
      if (res.error) throw new Error(res.error.message);
    }
    if (!brand.data) return NextResponse.json({ error: 'Brand not found' }, { status: 404 });

    return NextResponse.json(
      { suggestions: suggestions.count ?? 0, topics: topics.count ?? 0 },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (err) {
    console.error('[prompts/counts]', err);
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
