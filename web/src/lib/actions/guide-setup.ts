'use server';

import type { SupabaseClient } from '@supabase/supabase-js';
import { getGettingStartedFacts } from '@/lib/actions/getting-started';
import { getNotificationPreferences } from '@/lib/actions/notification-preferences';
import { readBrandIntegrations } from '@/lib/brand-integrations';
import { contentRulesOf } from '@/lib/content/content-rules';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { DEFAULT_CHAT_SETTINGS } from '@/lib/chat/precedence';
import type {
  GuideSetupKey,
  GuideSetupState,
  GuideTeamKey,
  GuideTeamState,
} from '@/lib/guide-setup';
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

const hasSlack = (supabase: SupabaseClient, brandId: string) =>
  part(
    () =>
      readBrandIntegrations(supabase, brandId).then(
        (found) => found.get('slack')?.connected === true,
      ),
    'Slack',
  );

/** Whether the person saved which e-mails they get. */
const hasOwnChoices = () =>
  part(() => getNotificationPreferences().then((p) => p.saved), 'the notifications');

/**
 * What of the Guide's "Recommended setup" the brand already has; null for a
 * brand the person can't see. Only yes or no comes back. The person's own
 * client reads it all (RLS).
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

  const [keywords, cms, bots, slack, choices, plan] = await Promise.all([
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
    hasSlack(supabase, brandId),
    hasOwnChoices(),
    getOrgPlan(org).catch(() => null),
  ]);

  const state: Record<GuideSetupKey, boolean> = {
    snippet: facts.firstVisit,
    gsc: facts.gsc,
    ga: facts.ga,
    feed: facts.catalogSynced,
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

/**
 * What of the Guide's "For your team" is set; null for anyone but an Admin of
 * the brand's workspace. Only yes or no comes back. The service role reads
 * one workspace, the Admin's own from their profile, never one from the page.
 * E-mails and two-factor are the Admin's own.
 */
export async function getGuideTeam(brandId: string): Promise<GuideTeamState | null> {
  // Untyped: some of these tables aren't in the generated types.
  const supabase = (await createClient()) as unknown as SupabaseClient;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const [me, brand] = await Promise.all([
    supabase.from('profiles').select('role, organization_id').eq('id', user.id).maybeSingle(),
    supabase.from('brands').select('organization_id').eq('id', brandId).maybeSingle(),
  ]);
  const org = me.data?.organization_id as string | undefined;
  if (!org || me.data?.role !== 'admin' || brand.data?.organization_id !== org) return null;

  const admin = supabaseAdmin as unknown as SupabaseClient;
  const rows = (table: string) =>
    admin
      .from(table)
      .select('organization_id', { count: 'exact', head: true })
      .eq('organization_id', org);
  const waiting = () => rows('invitations').eq('status', 'pending');
  const both = async (...reads: PromiseLike<boolean>[]) => (await Promise.all(reads)).some(Boolean);

  const [invite, menu, roles, brands, slack, emails, chat, sso, ip] = await Promise.all([
    part(
      () =>
        both(
          rows('profiles').then((r) => some(r, 1)),
          waiting().then((r) => some(r)),
        ),
      'the team',
    ),
    part(async () => some(await rows('organization_menu_roles')), 'the menus'),
    part(async () => some(await rows('custom_roles')), 'the roles'),
    part(
      () =>
        both(
          rows('profiles')
            .eq('brand_scope', 'selected')
            .then((r) => some(r)),
          waiting()
            .eq('brand_scope', 'selected')
            .then((r) => some(r)),
        ),
      'the brands shared',
    ),
    hasSlack(supabase, brandId),
    hasOwnChoices(),
    part(async () => {
      const { data, error } = await admin
        .from('chat_settings')
        .select('tool_policies, full_auto_for_members, dont_ask_again, manager_execute_off')
        .eq('organization_id', org)
        .maybeSingle();
      if (error) throw new Error(error.message);
      // A row is there for other choices too: only what Chat may do counts.
      return (
        !!data &&
        (Object.keys(data.tool_policies ?? {}).length > 0 ||
          (data.manager_execute_off ?? []).length > 0 ||
          data.full_auto_for_members !== DEFAULT_CHAT_SETTINGS.fullAutoForMembers ||
          data.dont_ask_again !== DEFAULT_CHAT_SETTINGS.dontAskAgain)
      );
    }, "Chat's settings"),
    part(async () => some(await rows('sso_connections')), 'company sign-in'),
    part(async () => {
      const { data, error } = await admin
        .from('organizations')
        .select('ip_allowlist_enabled')
        .eq('id', org)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data?.ip_allowlist_enabled === true;
    }, 'the IP allowlist'),
  ]);

  const state: Record<GuideTeamKey, boolean> = {
    invite,
    menu,
    roles,
    brands,
    slack,
    emails,
    chat,
    twoFactor: (user.factors ?? []).some((factor) => factor.status === 'verified'),
    sso,
    ip,
  };
  return { done: (Object.keys(state) as GuideTeamKey[]).filter((key) => state[key]), locked: [] };
}
