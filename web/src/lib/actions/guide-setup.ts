'use server';

import type { SupabaseClient } from '@supabase/supabase-js';
import { getGettingStartedFacts } from '@/lib/actions/getting-started';
import { getNotificationPreferences } from '@/lib/actions/notification-preferences';
import { readBrandIntegrations } from '@/lib/brand-integrations';
import { contentRulesOf } from '@/lib/content/content-rules';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import type { GuideSetupKey, GuideSetupState } from '@/lib/guide-setup';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/** A part that couldn't be read is not done, and never fails the list. */
async function part(read: () => PromiseLike<boolean>, what: string): Promise<boolean> {
  try {
    return await read();
  } catch (error) {
    console.error(`[guide-setup] could not read ${what}:`, error);
    return false;
  }
}

const some = (reply: { count: number | null; error: { message: string } | null }, over = 0) => {
  if (reply.error) throw new Error(reply.error.message);
  return (reply.count ?? 0) > over;
};

/**
 * What of the Guide's "Recommended setup" the brand already has; null for a
 * brand the person can't see. Only yes or no comes back. The person's own
 * client reads the brand (RLS), so its workspace is one they belong to: the
 * service role counts only that workspace's people and invitations, which
 * nobody else's row shows.
 */
export async function getGuideSetup(brandId: string): Promise<GuideSetupState | null> {
  // Untyped: some of these tables aren't in the generated types.
  const supabase = (await createClient()) as unknown as SupabaseClient;
  const [facts, brand] = await Promise.all([
    getGettingStartedFacts(brandId).catch((error) => {
      console.error('[guide-setup] could not read the facts:', error);
      return null;
    }),
    supabase
      .from('brands')
      .select('organization_id, content_rules')
      .eq('id', brandId)
      .maybeSingle(),
  ]);
  if (!facts || !brand.data) return null;
  const org = brand.data.organization_id as string;
  const rules = contentRulesOf(brand.data.content_rules);

  const [members, invited, keywords, cms, bots, slack, choices, plan] = await Promise.all([
    part(
      async () =>
        some(
          await supabaseAdmin
            .from('profiles')
            .select('id', { count: 'exact', head: true })
            .eq('organization_id', org),
          1,
        ),
      'the team',
    ),
    part(
      async () =>
        some(
          await supabaseAdmin
            .from('invitations')
            .select('id', { count: 'exact', head: true })
            .eq('organization_id', org)
            .eq('status', 'pending'),
        ),
      'the invitations',
    ),
    part(
      async () =>
        some(
          await supabase
            .from('keyword_imports')
            .select('id', { count: 'exact', head: true })
            .eq('brand_id', brandId)
            .neq('status', 'failed'),
        ),
      'the keywords',
    ),
    part(
      async () =>
        some(
          await supabase
            .from('brand_cms_connections')
            .select('id', { count: 'exact', head: true })
            .eq('brand_id', brandId)
            .eq('status', 'connected'),
        ),
      'the CMS',
    ),
    part(
      async () =>
        some(
          await supabase
            .from('ai_bot_connections')
            .select('id', { count: 'exact', head: true })
            .eq('brand_id', brandId)
            .is('revoked_at', null)
            .not('last_event_at', 'is', null),
        ),
      'the bot logs',
    ),
    part(
      () =>
        readBrandIntegrations(supabase, brandId).then(
          (found) => found.get('slack')?.connected === true,
        ),
      'Slack',
    ),
    part(() => getNotificationPreferences().then((p) => p.saved), 'the notifications'),
    getOrgPlan(org).catch(() => null),
  ]);

  const state: Record<GuideSetupKey, boolean> = {
    snippet: facts.firstVisit,
    gsc: facts.gsc,
    ga: facts.ga,
    feed: facts.catalogSynced,
    team: members || invited,
    keywords,
    rules:
      rules.bannedPhrases.length + rules.blockedDomains.length + rules.allowedDomains.length > 0,
    audit: facts.audits > 0,
    cms,
    bots,
    alerts: slack || choices,
  };
  return {
    done: (Object.keys(state) as GuideSetupKey[]).filter((key) => state[key]),
    // Starter and the trial have no bot report (plan-limits' maxBotEventsPerMonth).
    locked: plan?.limits.maxBotEventsPerMonth === 0 ? ['bots'] : [],
  };
}
