import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import {
  getContentUsage,
  getOpportunities,
  getOpportunityAvailability,
  getOpportunityColumns,
  getOpportunityPrompts,
  getOpportunityTopics,
  getWorkflowDestination,
} from '@/lib/actions/content';
import { getOpportunityDrafts } from '@/lib/actions/content-drafts';
import { getPlanPriorities } from '@/lib/actions/content-plan';
import { CONTENT_READS, type ContentRead } from '@/lib/content-reads';

/**
 * POST /api/content/read — one of Content › Opportunities' reads, by name,
 * with the server action's own arguments (lib/content-reads.ts). A route
 * because the browser runs fetches side by side, where Next runs a page's
 * server actions one at a time.
 *
 * Reads through the signed-in member's session, as the actions do, so RLS
 * and the server's brand checks decide whose brand this is.
 */

export const runtime = 'nodejs';

// Every read takes the brand first.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const READS: Record<ContentRead, (brandId: string, ...rest: any[]) => Promise<unknown>> = {
  opportunities: getOpportunities,
  opportunityColumns: getOpportunityColumns,
  opportunityDrafts: getOpportunityDrafts,
  planPriorities: getPlanPriorities,
  opportunityPrompts: getOpportunityPrompts,
  opportunityTopics: getOpportunityTopics,
  opportunityAvailability: getOpportunityAvailability,
  // The workspace's quota: the brand only names the page it was read for.
  contentUsage: () => getContentUsage(),
  workflowDestination: getWorkflowDestination,
};

const body = z.object({
  read: z.enum(CONTENT_READS),
  args: z
    .tuple([z.guid()])
    .rest(z.unknown())
    .refine((args) => args.length <= 4),
});

export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'invalid' }, { status: 400 });

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });

  const [brandId, ...rest] = parsed.data.args;
  // JSON has no undefined: an argument left out arrives as null.
  const args = rest.map((arg) => (arg === null ? undefined : arg));
  try {
    const data = await READS[parsed.data.read](brandId, ...args);
    return Response.json({ data }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    // The page shows its own failed state; the details stay in the log.
    console.error(`[content/read] ${parsed.data.read} failed:`, err);
    return Response.json({ error: 'Failed to load' }, { status: 500 });
  }
}
