import { notFound } from 'next/navigation';
import { isChatStaff } from '@/lib/chat/staff';
import { loadAccount, loadAutomationJobs, loadStaffChanges } from '@/lib/staff-accounts';
import { createClient } from '@/lib/supabase/server';
import { AccountDetailView } from './_account-detail';

export const dynamic = 'force-dynamic';

/**
 * One workspace on Ansvisor staff's Accounts page (00618): its
 * subscription, the agency plans switch (00621: Agency 10 and Agency 25 on
 * its Billing to buy), its contract plan with Assign, Change and Remove,
 * its automatic jobs (00631), and the staff's changes to it. Only for Ansvisor staff (STAFF_EMAILS, lib/chat/staff.ts);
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
  const [changes, automation] = await Promise.all([
    loadStaffChanges(account.id),
    loadAutomationJobs(account.id),
  ]);
  if (!automation) notFound();
  return <AccountDetailView account={account} automation={automation} changes={changes} />;
}
