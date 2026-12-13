import { notFound } from 'next/navigation';
import { isChatStaff } from '@/lib/chat/staff';
import { ACCOUNT_SEARCH_LIMIT, searchAccounts } from '@/lib/staff-accounts';
import { createClient } from '@/lib/supabase/server';
import { AccountsList } from './_accounts-list';

export const dynamic = 'force-dynamic';

/**
 * Ansvisor staff's Accounts page (00618): find a workspace by its name, a
 * member's e-mail, its id or its Stripe customer, to see its plan and give
 * it an agency contract plan. Only for Ansvisor staff (STAFF_EMAILS,
 * lib/chat/staff.ts, as the other admin pages); for anyone else, a
 * customer's Admin too, the page isn't there. The account menu links it for
 * staff.
 */
export default async function StaffAccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) notFound();

  const { q } = await searchParams;
  const query = (Array.isArray(q) ? q[0] : q)?.trim() ?? '';
  const accounts = query ? await searchAccounts(query) : null;
  return <AccountsList query={query} accounts={accounts} limit={ACCOUNT_SEARCH_LIMIT} />;
}
