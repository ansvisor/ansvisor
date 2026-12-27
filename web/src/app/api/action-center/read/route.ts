import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { getActionProofTags, getActions } from '@/lib/actions/action-center';
import {
  getClosedThisWeekCount,
  getRefreshedThisWeekCount,
} from '@/lib/actions/action-center-counts';
import { getKpiSnapshots } from '@/lib/actions/kpis';
import {
  getAuditInboxPages,
  getContentAreaCard,
  getPromptsAreaCard,
} from '@/lib/actions/suggested-areas';
import { listBrandMembers } from '@/lib/actions/team';
import { getPlaybook } from '@/lib/actions/playbooks';
import { getTodayOverview, getTodayStanding } from '@/lib/actions/today';
import { getTodayDataStatus } from '@/lib/actions/today-data-status';
import { getTodayFocus } from '@/lib/actions/today-focus';
import { getTodayNewAreas } from '@/lib/actions/today-new-areas';
import { getTodayTopic } from '@/lib/actions/today-topic';
import { ACTION_CENTER_READS, type ActionCenterRead } from '@/lib/action-center-reads';

/**
 * POST /api/action-center/read — one of the Action Center's reads, by name,
 * with the server action's own arguments (lib/action-center-reads.ts). A route
 * because the browser runs fetches side by side, where Next runs a page's
 * server actions one at a time.
 *
 * Reads through the signed-in member's session, as the actions do, so RLS
 * and the server's brand checks decide whose brand this is.
 */

export const runtime = 'nodejs';

// Every read takes the brand first.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const READS: Record<ActionCenterRead, (brandId: string, ...rest: any[]) => Promise<unknown>> = {
  actions: getActions,
  actionProofTags: getActionProofTags,
  brandMembers: listBrandMembers,
  closedThisWeek: getClosedThisWeekCount,
  refreshedThisWeek: getRefreshedThisWeekCount,
  auditInboxPages: getAuditInboxPages,
  contentAreaCard: getContentAreaCard,
  promptsAreaCard: getPromptsAreaCard,
  kpiSnapshots: getKpiSnapshots,
  todayFocus: getTodayFocus,
  todayNewAreas: getTodayNewAreas,
  todayTopic: getTodayTopic,
  todayOverview: getTodayOverview,
  todayStanding: getTodayStanding,
  playbook: getPlaybook,
  todayDataStatus: getTodayDataStatus,
};

const ids = z.array(z.string().max(64)).max(5000);
const day = z.string().max(40);

// What each read takes after the brand; one that isn't listed takes nothing.
const REST: Partial<Record<ActionCenterRead, z.ZodType<unknown[]>>> = {
  actionProofTags: z.tuple([ids]),
  // The browser's time zone, or null.
  todayOverview: z.tuple([z.string().max(64).nullable()]),
  // When the person last came, or null.
  todayFocus: z.tuple([z.string().max(64).nullable()]),
  kpiSnapshots: z.union([
    z.tuple([]),
    z.tuple([z.object({ dayFrom: day, dayTo: day }).nullable()]),
  ]),
};
const NOTHING = z.tuple([]);

const body = z.object({
  read: z.enum(ACTION_CENTER_READS),
  args: z.tuple([z.guid()]).rest(z.unknown()),
});

export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'invalid' }, { status: 400 });
  const { read } = parsed.data;
  const [brandId, ...given] = parsed.data.args;
  const rest = (REST[read] ?? NOTHING).safeParse(given);
  if (!rest.success) return Response.json({ error: 'invalid' }, { status: 400 });

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });

  // JSON has no undefined: a period left out arrives as null.
  const args = read === 'kpiSnapshots' ? rest.data.map((arg) => arg ?? undefined) : rest.data;
  try {
    const data = await READS[read](brandId, ...args);
    return Response.json({ data }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    // The page shows its own failed state; the details stay in the log.
    console.error(`[action-center/read] ${read} failed:`, err);
    return Response.json({ error: 'Failed to load' }, { status: 500 });
  }
}
