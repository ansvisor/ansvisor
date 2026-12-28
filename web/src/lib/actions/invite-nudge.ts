'use server';

import { createClient } from '@/lib/supabase/server';
import { dbClient } from '@/lib/supabase/scoped';
import { mayDoAdminWork } from '@/lib/custom-role-permissions';
import { assertWritable } from '@/lib/subscription-guard';
import { firstAnswerOf, summarizeFirstResults, type FirstAnswerRow } from '@/lib/first-results';
import { getLostPrompts } from '@/lib/actions/lost-prompts';
import { getTeamInfo, inviteMember, type InviteMemberResult } from '@/lib/actions/team';
import { isUuid } from '@/lib/user-brand-state';
import {
  INVITE_NUDGE_ANSWER_DAYS,
  INVITE_NUDGE_MAX_ANSWERS,
  inviteNudgeHidden,
  pickInviteFinding,
  type InviteFinding,
} from '@/lib/invite-nudge';

/**
 * "Share this with a teammate" (#3809, lib/invite-nudge.ts). Reads only what
 * the brand already has, as the caller under row-level security: no model
 * call, nothing written. Asked for once per browser session and brand.
 */

/**
 * The finding the popup names for the person on the brand, or null when it
 * isn't theirs to see: not an Admin or a Manager whose custom role holds
 * `members`, a read-only workspace or the demo brand (assertWritable), no
 * seat left, the popup hidden on any of their brands, or nothing found yet.
 * Never throws: a read that fails is no popup.
 */
export async function readInviteNudge(brandId: string): Promise<InviteFinding | null> {
  if (!isUuid(brandId)) return null;
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;
    const { data: profile } = await supabase
      .from('profiles')
      .select('role, organization_id')
      .eq('id', user.id)
      .maybeSingle();
    if (!profile?.organization_id) return null;
    if (!(await mayDoAdminWork(user.id, profile.organization_id, profile.role, 'members'))) {
      return null;
    }
    try {
      await assertWritable({ brandId });
    } catch {
      return null;
    }

    const now = new Date();
    const [states, team] = await Promise.all([
      supabase.from('user_brand_state').select('hidden').eq('user_id', user.id),
      getTeamInfo(),
    ]);
    if (states.error) return null;
    if (
      inviteNudgeHidden(
        (states.data ?? []).map((row) => row.hidden),
        now,
      )
    )
      return null;
    if (!team.canInvite) return null;

    // A competitor ahead on a prompt: the week's answers, newest first.
    const db = await dbClient();
    const since = new Date(now.getTime() - INVITE_NUDGE_ANSWER_DAYS * 86_400_000).toISOString();
    const answers = await db
      .from('prompt_results')
      .select('prompt_id, mention_count, mention_position, competitor_mentions')
      .eq('brand_id', brandId)
      .neq('platform', 'chatgpt-shopping')
      .gte('created_at', since)
      .not('prompt_id', 'is', null)
      .order('created_at', { ascending: false })
      .limit(INVITE_NUDGE_MAX_ANSWERS);
    if (answers.error) return null;
    const topRival = summarizeFirstResults(
      ((answers.data ?? []) as FirstAnswerRow[]).map(firstAnswerOf),
      // Only who is ahead: how many answers are due isn't said here.
      [],
    ).topRival;
    if (topRival) return pickInviteFinding({ topRival, lostPrompts: 0, firstVisit: null });

    // Else a prompt lost this week (Visibility › Lost), else the brand's first AI visit.
    const lost = await getLostPrompts(brandId).catch(() => null);
    const lostPrompts = new Set((lost?.cells ?? []).map((cell) => cell.promptId)).size;
    if (lostPrompts > 0)
      return pickInviteFinding({ topRival: null, lostPrompts, firstVisit: null });

    const visit = await supabase
      .from('ai_traffic_logs')
      .select('source_platform')
      .eq('brand_id', brandId)
      .is('visit_of', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (visit.error || !visit.data) return null;
    return pickInviteFinding({
      topRival: null,
      lostPrompts: 0,
      firstVisit: { platform: (visit.data.source_platform as string | null) ?? null },
    });
  } catch (error) {
    console.error('[invite-nudge] could not read the finding:', error);
    return null;
  }
}

/**
 * Invites a teammate from the popup through the member invite (inviteMember:
 * its roles, seat limit and plan check) as an Analyst. With every brand when
 * the inviter may share them all, else with the brand the finding is on.
 */
export async function inviteFromNudge(brandId: string, email: string): Promise<InviteMemberResult> {
  await assertWritable({ brandId });
  if (!isUuid(brandId)) return { error: 'Not found', code: 'not_found' };
  const everyBrand = await inviteMember(email, 'analyst');
  if (!('error' in everyBrand) || everyBrand.code !== 'beyond_own_access') return everyBrand;
  return inviteMember(email, 'analyst', { scope: 'selected', brandIds: [brandId] });
}
