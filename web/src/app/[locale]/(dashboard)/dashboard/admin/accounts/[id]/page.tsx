import { notFound } from 'next/navigation';
import { isChatStaff } from '@/lib/chat/staff';
import {
  loadAccount,
  loadAutomationJobs,
  loadDailyRuns,
  loadWeeklyTracking,
  loadStaffChanges,
} from '@/lib/staff-accounts';
import { loadSsoConnection } from '@/lib/staff-sso';
import { loadAccountAccess } from '@/lib/staff-account-access-load';
import { loadAccountMembers, loadWaitingInvitations } from '@/lib/staff-members-load';
import { loadPromptWriting } from '@/lib/staff-prompt-writing-load';
import { loadSimulationAllowance } from '@/lib/staff-simulation';
import { loadPitchProjects } from '@/lib/staff-pitches-load';
import { createClient } from '@/lib/supabase/server';
import { AccountDetailView } from './_account-detail';

export const dynamic = 'force-dynamic';

/**
 * One workspace on Ansvisor staff's Accounts page (00618): its
 * subscription, the agency plans switch (00621: Agency 10 and Agency 25 on
 * its Billing to buy), its contract plan with Assign, Change and Remove,
 * its automatic jobs (00631), its runs per day (00638), its company sign-in (00639), its pitch projects (00677),
 * the prompts AI writes for it (00765), those it may simulate (00823), its people (00837), and the staff's
 * changes to it. Only for Ansvisor staff (STAFF_EMAILS, lib/chat/staff.ts);
 * for anyone else the page isn't there, as for an id with no workspace.
 */
export default async function StaffAccountPage({ params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) notFound();

  const { id } = await params;
  const account = await loadAccount(id);
  if (!account) notFound();
  const [
    changes,
    automation,
    dailyRuns,
    weeklyTracking,
    sso,
    pitches,
    promptWriting,
    simulation,
    access,
    members,
    invitations,
  ] = await Promise.all([
    loadStaffChanges(account.id),
    loadAutomationJobs(account.id),
    loadDailyRuns(account.id),
    loadWeeklyTracking(account.id),
    loadSsoConnection(account.id),
    loadPitchProjects(account.id),
    loadPromptWriting(account.id),
    loadSimulationAllowance(account.id),
    loadAccountAccess(account.id),
    loadAccountMembers(account.id),
    loadWaitingInvitations(account.id),
  ]);
  if (!automation || !dailyRuns || !weeklyTracking) notFound();
  return (
    <AccountDetailView
      account={account}
      automation={automation}
      dailyRuns={dailyRuns}
      weeklyTracking={weeklyTracking}
      sso={sso}
      pitches={pitches}
      promptWriting={promptWriting}
      simulation={simulation}
      access={access}
      members={members}
      invitations={invitations}
      changes={changes}
    />
  );
}
