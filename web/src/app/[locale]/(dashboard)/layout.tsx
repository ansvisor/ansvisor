import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { Sidebar } from '@/components/layout/sidebar';
import { SidebarErrorBoundary } from '@/components/layout/sidebar-error-boundary';
import { MobileNav } from '@/components/layout/mobile-nav';
import { MobileTopBar } from '@/components/layout/mobile-top-bar';
import { AuthProvider } from '@/components/providers/auth-provider';
import { PlatformConfirmProvider } from '@/components/prompts/platform-confirm';
import { PlanProvider } from '@/components/providers/plan-provider';
import { planFromOrgRow, promptPlatformsAllowed } from '@/lib/guards/plan-row';
import { AiUsageProvider } from '@/components/providers/ai-usage-provider';
import { GetMoreProvider } from '@/components/ai-usage/get-more';
import { RoleProvider, type TeamRole } from '@/components/providers/role-provider';
import { StaffProvider } from '@/components/providers/staff-provider';
import { contractPlanOf } from '@/lib/agency-plans';
import { isChatStaff } from '@/lib/chat/staff';
import { MenuAccessProvider } from '@/components/providers/menu-access-provider';
import { MenuLayoutProvider } from '@/components/providers/menu-layout-provider';
import { HiddenPageNote } from '@/components/layout/hidden-page-note';
import { EMPTY_LAYOUT, normalizeMenuLayout, type MenuLayout } from '@/lib/menu-layout';
import { ChatAgenticProvider } from '@/components/providers/chat-agentic-provider';
import { chatAgenticEnabled } from '@/lib/chat/flag';
import { AdsProvider } from '@/components/providers/ads-provider';
import { adsEnabled } from '@/lib/ads/flag';
import { simulationEnabled, simulationShown } from '@/lib/simulation/flag';
import { ExtensionsProvider } from '@/components/extensions/extension-slot';
import { activeExtensionIds, extensionMessagesFor } from '@/lib/extensions/server';
import { isTourTopic } from '@/lib/chat/tour';
import { readTourPrefs } from '@/lib/chat/tour-prefs';
import { readOpenInPrefs } from '@/lib/chat/open-in-prefs';
import { firstNameOf } from '@/lib/chat/home';
import { importLegacyChats } from '@/lib/chat/legacy-import';
import { pageOpenOf } from '@/lib/chat/page-open';
import { panelSizeOf } from '@/lib/chat/panel';
import { planFactsFromOrgRow } from '@/lib/chat/plan-facts';
import { DEFAULT_CHAT_SETTINGS, parseTeamRole } from '@/lib/chat/precedence';
import { composerSetupOf } from '@/lib/chat/composer-setup';
import { chatRunsOnOwnKey } from '@/lib/chat/key';
import { failingKeyFor } from '@/lib/chat/key-health';
import { skillMenuFor } from '@/lib/chat/skills/store';
import { ChatPanelPage, ChatPanelProvider } from '@/components/chat/panel/chat-panel-provider';
import { ChatSidePanelSlot } from '@/components/chat/panel/chat-side-panel-slot';
import { BrandLoader } from '@/components/providers/brand-loader';
import { BrandGuard } from '@/components/providers/brand-guard';
import { GettingStartedPageOpened } from '@/components/getting-started/page-opened';
import { NavSeen } from '@/components/layout/nav-seen';
import { AppModeRecorder } from '@/components/layout/app-mode-recorder';
import { ConnectAiAppsDialog } from '@/components/connect-ai-apps/connect-ai-apps-dialog';
import { getBrands } from '@/lib/actions/brand';
import { menuOfProfile, menuSectionsFor, readRoleHidden } from '@/lib/menu-access';
import { getPlan, hasFeature, isCloud, toPlanId, isSubscriptionActive } from '@/config/plans';
import { currentAddress } from '@/lib/activity-log/client-address';
import { logSignInOnce, sessionToken } from '@/lib/activity-log/sign-in';
import { evaluateSubscriptionAccess, hadPlan } from '@/lib/billing/subscription-access';
import {
  isSetupDeferred,
  isSetupDeferredValue,
  planLapsed,
  readSetupProgress,
  SETUP_DEFERRED_COOKIE,
  setupAfterPurchaseMayOpen,
} from '@/lib/onboarding/setup-after-purchase';
import { UpgradeDialogProvider } from '@/components/providers/upgrade-dialog-provider';
import { DemoBrandProvider } from '@/components/providers/demo-brand-provider';
import { ReadOnlyBanner } from '@/components/billing/read-only-banner';
import { DemoBanner } from '@/components/billing/demo-banner';
import { HandedOverTrialBanner } from '@/components/billing/handed-over-trial-banner';
import { NoCardTrialBanner } from '@/components/billing/no-card-trial-banner';
import { PlanEndsBanner } from '@/components/billing/plan-ends-banner';
import { PausedBrandBanner } from '@/components/layout/paused-brand-banner';
import { PitchBrandBanner } from '@/components/layout/pitch-brand-banner';
import { PickEmailsCard } from '@/components/layout/pick-emails-card';
import { AccountClosed } from '@/components/billing/account-closed';
import { handOverOf } from '@/lib/hand-over';
import { boughtOfferOf, planOfferOf, withoutSimulation } from '@/lib/plan-offer';
import { settleHandOver } from '@/lib/hand-over-settle';
import { TrackingStoppedGate } from '@/components/billing/tracking-stopped';
import { TrialFiles } from '@/components/providers/trial-files';
import { accountTrialOf } from '@/lib/account-trial';
import { BrandFreshnessProvider } from '@/components/providers/brand-freshness-provider';
import { planEndOf } from '@/lib/billing/tracking-stopped';
import { TrackingJobHandoff } from '@/components/layout/tracking-job-handoff';
import { FirstRunReady } from '@/components/layout/first-run-ready';
import { GuideWalkHost } from '@/components/guide/guide-walk-host';
import { FirstWeek } from '@/components/onboarding-guide/first-week';
import { OnboardingGuide } from '@/components/onboarding-guide/onboarding-guide';
import { InviteNudge } from '@/components/team/invite-nudge';
import { CatalogReadFinished } from '@/components/layout/catalog-read-finished';
import { KeepCurrentTheme } from '@/components/theme/keep-current-theme';
import { Ga4Events } from '@/components/analytics/ga4-events';
import { ga4MeasurementId } from '@/lib/ga4/config';
import { sendSignupEventOnce, signupAttributionFrom } from '@/lib/signup-event';
import { isSidebarCollapsedValue, SIDEBAR_COOKIE } from '@/lib/sidebar-cookie';
import { mustUseSso } from '@/lib/sso-enforce';
import { IdleSignOut } from '@/components/auth/idle-sign-out';
import { isIdleTimeoutMinutes } from '@/lib/idle-sign-out';

/**
 * The workspace's sign-out after inactivity (00678), in minutes, or null for
 * off, unread or unknown.
 */
async function readIdleTimeout(
  supabase: Awaited<ReturnType<typeof createClient>>,
  organizationId: string,
): Promise<number | null> {
  try {
    const { data, error } = await supabase
      .from('organizations')
      .select('idle_timeout_minutes')
      .eq('id', organizationId)
      .maybeSingle();
    if (error || !data) return null;
    const minutes = (data as { idle_timeout_minutes: unknown }).idle_timeout_minutes;
    return isIdleTimeoutMinutes(minutes) ? minutes : null;
  } catch {
    return null;
  }
}

/**
 * Whether the person has saved no e-mail choice yet (00554): every optional
 * e-mail is off for them (#3817), so the Pick the e-mails card shows. A
 * failed read says no: the card stays away rather than nag.
 */
async function readNoEmailChoices(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
): Promise<boolean> {
  try {
    const { data, error } = await supabase
      .from('notification_preferences')
      .select('kind')
      .eq('user_id', userId)
      .limit(1);
    return !error && Array.isArray(data) && data.length === 0;
  } catch {
    return false;
  }
}

/**
 * How the person arranged their own left menu (00779), read on its own so a
 * database without the column yet leaves the menu as it comes.
 */
async function readMenuLayout(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
): Promise<MenuLayout> {
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('menu_layout')
      .eq('id', userId)
      .maybeSingle();
    return (!error && normalizeMenuLayout(data?.menu_layout)) || EMPTY_LAYOUT;
  } catch {
    return EMPTY_LAYOUT;
  }
}

/**
 * Whether the organization's plan lapsed after a subscription (planLapsed),
 * for someone whose onboarding isn't finished: one small read before the
 * redirect to onboarding. Unread, it hasn't (onboarding, as before).
 */
async function lapsedPlan(
  supabase: Awaited<ReturnType<typeof createClient>>,
  organizationId: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from('organizations')
    .select('subscription_status, stripe_subscription_id, staff_stopped_at')
    .eq('id', organizationId)
    .single();
  if (error || !data) return false;
  return planLapsed({
    cloud: true,
    subscriptionStatus: data.subscription_status as string | null,
    everSubscribed: hadPlan(data),
  });
}

/**
 * Whether Chat runs on the workspace's own key and, only then, whether that
 * key is failing (AGENT-OWN-KEY §5.2 item 5). Unread, it doesn't.
 */
async function readOwnKey(organizationId: string) {
  const onOwnKey = await chatRunsOnOwnKey(organizationId).catch(() => false);
  return { onOwnKey, keyFailure: onOwnKey ? await failingKeyFor(organizationId) : null };
}

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/sign-in');
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select(
      'organization_id, onboarding_completed, role, full_name, work_areas, work_areas_asked_at, menu_shown, menu_hidden, can_manage_menus',
    )
    .eq('id', user.id)
    .single();

  // The sign-up events (Resend's welcome e-mail, PostHog's signed_up), once
  // per account, from its first signed-in page: every kind of sign-up comes
  // here. In the background, and before onboarding's redirect, where a new
  // account goes.
  if (profile) sendSignupEventOnce(user, signupAttributionFrom(await cookies()));

  // The menu's width on the first draw: the person's own, never moved after.
  const sidebarCollapsed = isSidebarCollapsedValue((await cookies()).get(SIDEBAR_COOKIE)?.value);

  // Setup after purchase put off by its admin ("Manage your plan" on the
  // setup screens, for half an hour): checked against the plan and the role
  // once the organization is read (isSetupDeferred). Without the cookie,
  // everything goes as before.
  const deferred = isSetupDeferredValue((await cookies()).get(SETUP_DEFERRED_COOKIE)?.value);

  if (!profile?.organization_id) {
    redirect('/dashboard/onboarding');
  }
  // "Only company sign-in" (00639): someone on their company's SSO domain
  // who came in another way is signed out and sent to sign in through the
  // company. Admins are never held to it, so the company can get back in.
  if (await mustUseSso(user, profile.organization_id, profile.role)) {
    await supabase.auth.signOut();
    redirect('/sign-in?error=sso_required');
  }
  // The session's sign-in in the activity log, once, after the page is sent.
  logSignInOnce({
    organizationId: profile.organization_id,
    userId: user.id,
    accessToken: await sessionToken(supabase),
    address: await currentAddress(),
  });
  // Onboarding not finished goes back to it, unless setup is put off, or,
  // on the cloud, the plan lapsed after a subscription (a trial canceled or a
  // payment failed before setup's Finish): then the dashboard opens
  // read-only, Billing included, never the wizard, whose writes that plan
  // refuses (planLapsed; the onboarding layout sends it here too).
  if (
    !profile.onboarding_completed &&
    !deferred &&
    !(isCloud() && (await lapsedPlan(supabase, profile.organization_id)))
  ) {
    redirect('/dashboard/onboarding');
  }

  const role = (profile.role ?? 'analyst') as TeamRole;
  const chatOn = chatAgenticEnabled(profile.organization_id);
  // Ads (ADS_ENABLED): in development, off in production; the same for every workspace.
  const adsOn = adsEnabled();
  const simulationOn = simulationEnabled();
  // On the menu also in early access, while it is off.
  const simulationOnMenu = simulationShown();
  // Ansvisor staff (STAFF_EMAILS): only the yes or no reaches the browser.
  const staff = isChatStaff(user);
  // Extensions (src/extensions, EXTENSIONS_ENABLED): none listed, none on. The
  // menus and the page get the ids of those on for this workspace, and their
  // strings only (ExtensionsProvider): nothing of an extension that is off.
  const extensionIds = activeExtensionIds(profile.organization_id);
  const extensionMessages = extensionMessagesFor(extensionIds);

  // Sign-out after inactivity (00678, #3486): the workspace's limit, read on
  // its own so a database without the column yet leaves the page as it was.
  const idleTimeoutRead = readIdleTimeout(supabase, profile.organization_id);
  // No e-mail choice saved yet (#3817): the Pick the e-mails card.
  const noEmailChoicesRead = readNoEmailChoices(supabase, user.id);
  const menuLayoutRead = readMenuLayout(supabase, user.id);

  const [
    { data: orgRow, error: orgError },
    brands,
    roleHidden,
    chatPrefsRead,
    chatSettingsRead,
    { onOwnKey: chatOnOwnKey, keyFailure: chatKeyFailure },
    tourRead,
    openInRead,
    chatSkills,
  ] = await Promise.all([
    supabase
      .from('organizations')
      .select(
        'name, plan, subscription_status, plan_overrides, add_on_prompts, add_on_brands, add_on_slots, stripe_subscription_id, staff_stopped_at, subscription_ends_at, cancel_at_period_end, trial_without_card, no_card_trial_started_at, no_card_trial_card_at, no_card_trial_plan, no_card_trial_extended_at, contract_plan',
      )
      .eq('id', profile.organization_id)
      .single(),
    getBrands(profile.organization_id),
    // The sections the viewer's role leaves out (menu access); no read for admins.
    readRoleHidden(supabase, profile.organization_id, role),
    // Chat's side panel on every page (CHAT-01 items 13–24): the person's choices for it.
    chatOn
      ? supabase
          .from('chat_user_prefs')
          .select(
            'panel_on_pages, panel_size, default_mode, usage_notice_period, legacy_imported_at, page_open',
          )
          .eq('user_id', user.id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    // The panel's composer is set up as Chat's pages set theirs up
    // (chatComposerSetup): the Admin's "Full auto for members" (CHAT-23), so
    // Full auto shows open only where the server runs it, and whether Chat
    // runs on the workspace's own key, so the AI limit doesn't pause it there.
    chatOn
      ? supabase
          .from('chat_settings')
          .select('full_auto_for_members')
          .eq('organization_id', profile.organization_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    chatOn ? readOwnKey(profile.organization_id) : { onOwnKey: false, keyFailure: null },
    // Where the person's product tour stands (00486), read on its own: a
    // database without those columns yet keeps the panel's choices above.
    chatOn ? readTourPrefs(supabase, user.id) : Promise.resolve(null),
    // Open Ansvisor in's last mode (00572), read on its own for the same reason.
    chatOn ? readOpenInPrefs(supabase, user.id) : Promise.resolve(null),
    // The composer's / menu; a failed read gives the built-in skills.
    skillMenuFor(profile.organization_id, user.id),
  ]);
  // A handed-over account's trial: its days start with the customer's first
  // visit, and end here once they are over (lib/hand-over-settle.ts).
  const settled =
    isCloud() && !staff ? await settleHandOver(profile.organization_id, orgRow) : null;
  const org = orgRow && settled ? { ...orgRow, ...settled } : orgRow;
  const handOver = isCloud() && org?.plan === 'enterprise' ? handOverOf(org.plan_overrides) : null;
  // Kept closed by staff: nothing of it opens, whoever comes.
  if (handOver?.access === 'closed' && !isSubscriptionActive(org?.subscription_status as string)) {
    return <AccountClosed name={(org?.name as string | null) ?? null} />;
  }
  // Onboarding not finished opens the dashboard only while its admin has put
  // setup off with a plan active, or read-only once the plan lapsed after a
  // subscription; an organization that couldn't be read, never.
  if (!profile.onboarding_completed) {
    const orgFacts = {
      cloud: isCloud(),
      subscriptionStatus: (org?.subscription_status as string | null) ?? null,
    };
    if (
      orgError ||
      !(
        isSetupDeferred({ ...orgFacts, role, deferred }) ||
        planLapsed({ ...orgFacts, everSubscribed: hadPlan(org) })
      )
    ) {
      redirect('/dashboard/onboarding');
    }
  }
  const chatPrefs = chatPrefsRead.data;
  // The side panel is Chat too: the person's Agent Chat conversations come
  // over on their first visit with it, as they do on Chat's pages (W1-02).
  if (chatOn && !chatPrefsRead.error && !chatPrefs?.legacy_imported_at) {
    await importLegacyChats({
      userId: user.id,
      email: user.email ?? null,
      organizationId: profile.organization_id,
    });
  }
  // Of the sections the workspace has: Agents only with the new Chat on,
  // Ads only with Ads on, Customer Simulation with it on or in early access.
  const menu = menuOfProfile(
    { ...profile, role },
    roleHidden,
    menuSectionsFor(chatOn, adsOn, simulationOnMenu),
  );

  // The organization's demo brand (sample data, 00380), shown or hidden: the
  // dialog's offer reads whether the organization ever subscribed. Hidden
  // (after a plan was bought), it is out of every brand list until it is
  // shown again from the brand switcher.
  const demoBrand = brands.find((b) => b.isDemo) ?? null;
  const listedBrands = brands.filter((b) => !(b.isDemo && b.demoHiddenAt));

  // Cloud mode: when the subscription isn't active/trialing, the dashboard is
  // read-only — every page opens (Billing included, to choose a plan), and an
  // action opens the upgrade dialog instead of running. Only an admin of a
  // new account that never had a subscription goes back to onboarding's plan
  // step, where its trial starts — unless the organization has a demo brand
  // to explore (onboarding's "Explore the demo"). An org row that couldn't be
  // read decides nothing: no redirect and no lock (the API still refuses a
  // lapsed plan's changes with 402).
  const subscriptionStatus = (org?.subscription_status as string | null) ?? null;
  let subscriptionActive = true;
  let adminName: string | null = null;
  if (isCloud() && !orgError) {
    const access = await evaluateSubscriptionAccess(
      supabase,
      profile.organization_id,
      role,
      subscriptionStatus,
      hadPlan(org),
      { hasDemoBrand: demoBrand !== null },
    );
    if (access.state === 'choose_plan') {
      redirect('/dashboard/onboarding');
    }
    if (access.state === 'read_only') {
      subscriptionActive = false;
      adminName = access.adminName;
    }
    // Setup after purchase (lib/onboarding/setup-after-purchase.ts): a plan
    // active or trialing, for an admin or a manager, and the organization's
    // data says setup is due (no brand of its own at all: the demo brand left
    // out, a paused one counted) or was left part-way (its one brand with no
    // competitor and never tracked): onboarding opens there, and its Finish
    // starts the first run. The brands this person sees decide first; the
    // reads after them only where they could change the answer, and an
    // unread one decides nothing. Never with a plan that isn't active (the
    // dashboard opens read-only, above), nor while its admin has put it off.
    if (setupAfterPurchaseMayOpen({ cloud: true, subscriptionStatus, role, deferred })) {
      if (await readSetupProgress(supabase, profile.organization_id, brands)) {
        redirect('/dashboard/onboarding');
      }
    }
  }

  const planId = toPlanId(org?.plan);
  // A free trial without a card (00582): its flag decides, as a $0 invoice's
  // event could leave it reading active.
  const noCardTrial =
    org?.trial_without_card === true &&
    (subscriptionStatus === 'trialing' || subscriptionStatus === 'active');

  // Effective API-model allowlist for the client (null = all allowed).
  // Enterprise orgs can be switched on per customer via
  // organizations.plan_overrides — same merge getOrgPlan applies.
  let allowedModelIds: string[] | null = null;
  if (isCloud()) {
    const overrides =
      planId === 'enterprise' && org?.plan_overrides
        ? (org.plan_overrides as { allowedModels?: string[] })
        : null;
    const effective = overrides?.allowedModels ?? getPlan(planId).limits.allowedModels;
    allowedModelIds = effective ? [...effective] : null;
  }

  // Where the plan has tracking slots (00564), the engines a prompt may be
  // set to: the platforms with slots.
  let promptPlatformIds: string[] | null = null;
  if (isCloud() && org) {
    const plan = planFromOrgRow(org);
    // A Growth free trial without a card (00582) picks from its own engines too.
    const allowed = plan.slots
      ? promptPlatformsAllowed(plan)
      : plan.noCardTrial && plan.limits.allowedScrapers
        ? new Set(plan.limits.allowedScrapers)
        : null;
    promptPlatformIds = allowed ? [...allowed] : null;
  }

  // The facts chatComposerSetup reads: the live role, the plan and the
  // members switch; any of them unread, the careful setup.
  const teamRole = parseTeamRole(profile.role);
  const composerModes = composerSetupOf(
    chatPrefs?.default_mode,
    org && !chatSettingsRead.error && teamRole
      ? {
          role: teamRole,
          plan: planFactsFromOrgRow(org),
          settings: {
            ...DEFAULT_CHAT_SETTINGS,
            fullAutoForMembers:
              chatSettingsRead.data?.full_auto_for_members ??
              DEFAULT_CHAT_SETTINGS.fullAutoForMembers,
          },
        }
      : null,
  );
  const metadataName = (user.user_metadata as { full_name?: unknown } | null)?.full_name;
  const chatPanel = {
    enabled: chatOn && chatPrefs?.panel_on_pages !== false,
    size: panelSizeOf(chatPrefs?.panel_size),
    firstName: firstNameOf(
      profile.full_name ?? (typeof metadataName === 'string' ? metadataName : null),
    ),
    ...composerModes,
    usageNoticeSeen: chatPrefs?.usage_notice_period ?? null,
    onOwnKey: chatOnOwnKey,
    keyFailure: chatKeyFailure,
    skills: chatSkills,
    // Where a page Chat writes opens (W4-11), as Chat's pages read it.
    pageOpen: pageOpenOf(chatPrefs?.page_open),
  };
  const tour = tourRead;
  // Only where the plan has it (Enterprise, the agency plans, self-host); a
  // plan that lost it leaves the stored limit unused.
  const idleTimeoutStored = await idleTimeoutRead;
  const noEmailChoices = await noEmailChoicesRead;
  const menuLayout = await menuLayoutRead;
  const idleTimeout =
    idleTimeoutStored !== null && org && hasFeature(planFromOrgRow(org), 'idle_sign_out')
      ? idleTimeoutStored
      : null;
  const signedInAt = user.last_sign_in_at ? Date.parse(user.last_sign_in_at) : NaN;
  const tourTopic = tour?.tour_topic;

  return (
    <>
      <AuthProvider
        user={user}
        person={{
          organizationId: profile.organization_id,
          plan: planId,
          subscriptionStatus,
          cancelAtPeriodEnd: Boolean(org?.cancel_at_period_end),
          role,
        }}
      />
      <BrandLoader brands={listedBrands} />
      {/* GA4's sign_up and trial_start, once per account (cloud with GA4 only). */}
      {ga4MeasurementId() && <Ga4Events />}
      {/* Cloud: a browser with no theme yet keeps light, the one shown (config/theme.ts). */}
      <KeepCurrentTheme />
      {idleTimeout !== null && (
        <IdleSignOut
          minutes={idleTimeout}
          signedInAt={Number.isFinite(signedInAt) ? signedInAt : null}
        />
      )}
      <PlanProvider
        planId={planId}
        allowedModelIds={allowedModelIds}
        promptPlatformIds={promptPlatformIds}
        subscriptionActive={subscriptionActive}
        subscriptionStatus={subscriptionStatus}
        planEndsAt={org?.cancel_at_period_end ? (org.subscription_ends_at as string | null) : null}
        trialEndsAt={
          subscriptionStatus === 'trialing' || noCardTrial
            ? ((org?.subscription_ends_at as string | null) ?? null)
            : null
        }
        workspaceName={(org?.name as string | null) ?? null}
        // An agency contract plan (00618): Billing and the account menu name it.
        contractPlan={contractPlanOf(org)}
        noCardTrial={noCardTrial}
        trialCardSaved={Boolean(org?.no_card_trial_card_at)}
        // Extended once with a card (00655), and the plan it is for.
        trialExtended={Boolean(org?.no_card_trial_extended_at)}
        trialPlan={
          org?.no_card_trial_plan === 'growth' || org?.no_card_trial_plan === 'starter'
            ? org.no_card_trial_plan
            : null
        }
        // Once the plan isn't active: a trial that ended unpaid, or the plan, and when.
        planEnd={subscriptionActive ? null : planEndOf(org)}
        handOver={handOver && { access: handOver.access, until: handOver.until }}
        // The plans staff offer it, the only ones it sees, and the one it bought.
        offer={
          simulationOn
            ? planOfferOf(org?.plan_overrides)
            : withoutSimulation(planOfferOf(org?.plan_overrides))
        }
        boughtOffer={boughtOfferOf(org?.plan_overrides)}
      >
        {planId === 'enterprise' && accountTrialOf(org?.plan_overrides)?.filesClosed && (
          <TrialFiles />
        )}
        <RoleProvider role={role} person={user.id}>
          {/* Which platforms, before any new prompt is tracked (owner, 2026-12-23). */}
          <PlatformConfirmProvider>
            {/* Whether the brand on screen has current figures (lib/brand-freshness). */}
            <BrandFreshnessProvider>
              <ChatAgenticProvider enabled={chatOn}>
                {/* Ads off on the cloud: on the menu, marked Early access (owner, 2027-01-02). */}
                <AdsProvider enabled={adsOn} earlyAccess={isCloud()}>
                  <DemoBrandProvider
                    demoBrand={
                      demoBrand
                        ? { id: demoBrand.id, hidden: Boolean(demoBrand.demoHiddenAt) }
                        : null
                    }
                    everSubscribed={hadPlan(org)}
                  >
                    <UpgradeDialogProvider
                      adminName={adminName}
                      organizationId={profile.organization_id}
                    >
                      {/* Inside the provider: it records nothing while the workspace is read-only. */}
                      <GettingStartedPageOpened />
                      {/* A menu dot's page opened: its dot clears. */}
                      <NavSeen />
                      {/* Chat or Workspace, kept for Open Ansvisor in › Last used. */}
                      {openInRead && <AppModeRecorder lastMode={openInRead.lastMode} />}
                      {/* Connect AI apps' window, opened from the menu item under Chat. */}
                      <ConnectAiAppsDialog />
                      <MenuAccessProvider
                        hidden={menu.hidden}
                        canManageMenus={menu.canManageMenus}
                        simulation={simulationOn}
                        simulationOnMenu={simulationOnMenu}
                      >
                        <MenuLayoutProvider initial={menuLayout}>
                          <AiUsageProvider>
                            {/* The Get more window, for every limit on the page (CHAT-18 §B item 6). */}
                            <GetMoreProvider>
                              <ChatPanelProvider
                                setup={chatPanel}
                                tour={{
                                  chatId: tour?.tour_chat_id ?? null,
                                  topic: isTourTopic(tourTopic) ? tourTopic : null,
                                  finished: Boolean(tour?.tour_finished_at),
                                }}
                              >
                                <div
                                  data-slot="dashboard-shell"
                                  className="flex h-screen overflow-hidden"
                                >
                                  {/* Desktop sidebar */}
                                  <div className="relative hidden md:flex md:flex-shrink-0">
                                    <SidebarErrorBoundary>
                                      <ExtensionsProvider
                                        ids={extensionIds}
                                        messages={extensionMessages}
                                      >
                                        {/* Ansvisor staff: the account menu links the staff pages. */}
                                        <StaffProvider staff={staff}>
                                          <Sidebar initialCollapsed={sidebarCollapsed} />
                                        </StaffProvider>
                                      </ExtensionsProvider>
                                    </SidebarErrorBoundary>
                                  </div>

                                  {/* Main area, beside Chat's side panel when it is open */}
                                  <ChatPanelPage className="flex flex-1 flex-col overflow-hidden">
                                    {/* The phone's menu bar: it hides as the page scrolls down. */}
                                    <MobileTopBar>
                                      <ExtensionsProvider
                                        ids={extensionIds}
                                        messages={extensionMessages}
                                      >
                                        <StaffProvider staff={staff}>
                                          <MobileNav />
                                        </StaffProvider>
                                      </ExtensionsProvider>
                                    </MobileTopBar>
                                    <ReadOnlyBanner />
                                    <PlanEndsBanner />
                                    <NoCardTrialBanner />
                                    <HandedOverTrialBanner />
                                    <DemoBanner />
                                    <PausedBrandBanner />
                                    <PitchBrandBanner />
                                    {/* A page the person hid from their own menu. */}
                                    <HiddenPageNote />
                                    {/* A new brand's first week, one step at a time. */}
                                    <FirstWeek />
                                    {/* No e-mail choice saved: their optional e-mails are off (#3817). */}
                                    <PickEmailsCard userId={user.id} show={noEmailChoices} />
                                    {/* The only scroll of a page. Relative: what a page places
                                  absolutely with nothing positioned around it (a
                                  screen-reader label, sr-only) is placed and clipped here.
                                  Placed on the page instead, it made the window taller than
                                  the shell, and the window scrolled past it (2026-11-14). */}
                                    <main
                                      data-slot="dashboard-main"
                                      className="page-scroll relative flex-1 overflow-y-auto bg-background p-6"
                                    >
                                      <ExtensionsProvider
                                        ids={extensionIds}
                                        messages={extensionMessages}
                                      >
                                        <BrandGuard>
                                          {/* The plan or trial ended: a data page is one card. */}
                                          <TrackingStoppedGate>{children}</TrackingStoppedGate>
                                        </BrandGuard>
                                      </ExtensionsProvider>
                                    </main>
                                    <TrackingJobHandoff />
                                    <FirstRunReady />
                                    {/* Share the first finding with a teammate (#3809). */}
                                    <InviteNudge />
                                    {/* The guided start's card or bar, for a brand it was started on. */}
                                    <OnboardingGuide />
                                    {/* A Guide topic done together on the page. */}
                                    <GuideWalkHost />
                                    {/* A catalog read this browser started, said when it's done. */}
                                    <CatalogReadFinished />
                                  </ChatPanelPage>
                                </div>
                                {chatPanel.enabled && <ChatSidePanelSlot />}
                              </ChatPanelProvider>
                            </GetMoreProvider>
                          </AiUsageProvider>
                        </MenuLayoutProvider>
                      </MenuAccessProvider>
                    </UpgradeDialogProvider>
                  </DemoBrandProvider>
                </AdsProvider>
              </ChatAgenticProvider>
            </BrandFreshnessProvider>
          </PlatformConfirmProvider>
        </RoleProvider>
      </PlanProvider>
    </>
  );
}
