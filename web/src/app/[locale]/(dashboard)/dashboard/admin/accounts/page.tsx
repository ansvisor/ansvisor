import { notFound } from 'next/navigation';
import { isChatStaff } from '@/lib/chat/staff';
import {
  ACCOUNT_SEARCH_LIMIT,
  HAND_MADE_LIMIT,
  answerCostUsd,
  listHandMadeEnterprise,
  searchAccounts,
} from '@/lib/staff-accounts';
import { createClient } from '@/lib/supabase/server';
import { AccountsList } from './_accounts-list';

export const dynamic = 'force-dynamic';

/**
 * Ansvisor staff's Accounts page (00618): find a workspace by its name, a
 * member's e-mail, its id or its Stripe customer, to see its plan and give
 * it an agency contract plan; or list the Enterprise accounts set up by
 * hand (the trials opened for people to try the product), the most costly
 * in the last 30 days first (00623). Only for Ansvisor staff (STAFF_EMAILS,
 * lib/chat/staff.ts, as the other admin pages); for anyone else, a
 * customer's Admin too, the page isn't there. The account menu links it for
 * staff.
 */
export default async function StaffAccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; view?: string | string[] }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) notFound();

  const { q, view } = await searchParams;
  const handMade = (Array.isArray(view) ? view[0] : view) === 'hand-made';
  const query = handMade ? '' : ((Array.isArray(q) ? q[0] : q)?.trim() ?? '');
  const accounts = handMade
    ? await listHandMadeEnterprise()
    : query
      ? await searchAccounts(query)
      : null;
  return (
    <AccountsList
      view={handMade ? 'handMade' : 'search'}
      query={query}
      accounts={accounts}
      limit={handMade ? HAND_MADE_LIMIT : ACCOUNT_SEARCH_LIMIT}
      hasRate={answerCostUsd() !== null}
    />
  );
}
