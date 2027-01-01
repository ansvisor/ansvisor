import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { AuthProvider } from '@/components/providers/auth-provider';
import { OnboardingCorner } from '@/components/onboarding/onboarding-corner';
import { NewUserTheme } from '@/components/theme/new-user-theme';
import { isCloud } from '@/config/plans';
import { evaluateSubscriptionAccess, hadPlan } from '@/lib/billing/subscription-access';
import { planLapsed } from '@/lib/onboarding/setup-after-purchase';
import type { TeamRole } from '@/components/providers/role-provider';
import { Ga4Events } from '@/components/analytics/ga4-events';
import { ga4MeasurementId } from '@/lib/ga4/config';
import { sendSignupEventOnce, signupAttributionFrom } from '@/lib/signup-event';
import { pendingInvitationToken } from '@/lib/pending-invitation';

export default async function OnboardingLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/sign-in');
  }

  // The sign-up events, as the dashboard's layout sends them, for a new
  // account whose first page is the wizard (lib/signup-event.ts: once per
  // account).
  sendSignupEventOnce(user, signupAttributionFrom(await cookies()));

  // Someone invited to a workspace who signed in without the invite link:
  // the invitation, not a brand of their own (owner, 2026-12-18). Only while
  // their own onboarding isn't finished, or they have no workspace (removed
  // from one they had finished it in), or theirs never had a plan (below);
  // accepting moves them into the inviting workspace.
  const { data: own } = await supabase
    .from('profiles')
    .select('organization_id, onboarding_completed')
    .eq('id', user.id)
    .maybeSingle();
  if (!own?.onboarding_completed || !own.organization_id) {
    const token = await pendingInvitationToken(user.email);
    if (token) redirect(`/invite/${token}`);
  }

  // An already-onboarded member whose org subscription has lapsed must not
  // re-enter the wizard (they could re-create the brand / competitors on the
  // org's existing setup): the dashboard opens read-only for them, and admins
  // choose a plan in Billing. Only an admin of a new account that never had a
  // subscription keeps the plan step. Someone whose onboarding isn't finished
  // passes through (new org creators, setup after purchase), unless the plan
  // lapsed after a subscription (a trial canceled or a payment failed before
  // setup's Finish): setup's writes refuse it, so the dashboard opens
  // read-only for them too, Billing included (planLapsed, as the dashboard's
  // layout lets them in).
  if (isCloud()) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('organization_id, onboarding_completed, role')
      .eq('id', user.id)
      .single();

    if (profile?.organization_id) {
      const { data: org } = await supabase
        .from('organizations')
        .select('subscription_status, stripe_subscription_id, staff_stopped_at')
        .eq('id', profile.organization_id)
        .single();
      const subscriptionStatus = (org?.subscription_status as string | null) ?? null;
      const everSubscribed = hadPlan(org);
      if (profile.onboarding_completed) {
        const access = await evaluateSubscriptionAccess(
          supabase,
          profile.organization_id,
          (profile.role ?? 'analyst') as TeamRole,
          subscriptionStatus,
          everSubscribed,
        );
        if (access.state === 'read_only') {
          redirect('/dashboard');
        }
        // Someone removed from a workspace keeps onboarding as finished: their
        // own new one has no plan to lose, so the invitation comes first.
        if (access.state === 'choose_plan') {
          const token = await pendingInvitationToken(user.email);
          if (token) redirect(`/invite/${token}`);
        }
      } else if (org && planLapsed({ cloud: true, subscriptionStatus, everSubscribed })) {
        redirect('/dashboard');
      }
    }
  }

  return (
    <>
      <AuthProvider user={user} />
      {/* Onboarding: also a new person signed up with Google from the
          sign-in page, or invited (config/theme.ts). */}
      <NewUserTheme />
      {/* GA4's sign_up and trial_start, once per account (cloud with GA4 only). */}
      {ga4MeasurementId() && <Ga4Events />}
      <OnboardingCorner />
      {children}
    </>
  );
}
