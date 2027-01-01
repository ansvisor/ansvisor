import { notFound } from 'next/navigation';
import { isChatStaff } from '@/lib/chat/staff';
import {
  ACCOUNT_SEARCH_LIMIT,
  HAND_MADE_LIMIT,
  PLAN_TAB_PAGE_SIZE,
  answerCostUsd,
  listHandMadeEnterprise,
  listPlanTab,
  pageOf,
  planTabOf,
  searchAccounts,
} from '@/lib/staff-accounts';
import { countOpenRequests } from '@/lib/staff-purchase-requests';
import { createClient } from '@/lib/supabase/server';
import { AccountsList } from './_accounts-list';

export const dynamic = 'force-dynamic';

/**
 * Ansvisor staff's Accounts page (00618): find a workspace by its name, a
 * member's e-mail, its id or its Stripe customer, to see its plan and give
 * it an agency contract plan; or list the Enterprise accounts set up by
 * hand (the trials opened for people to try the product), the most costly
 * in the last 30 days first (00623); or every account on Starter, on
 * Growth or in its free trial, the newest first, 50 a page, each with its
 * brands. Only for Ansvisor staff (STAFF_EMAILS,
 * lib/chat/staff.ts, as the other admin pages); for anyone else, a
 * customer's Admin too, the page isn't there. The account menu links it for
 * staff.
 */
export default async function StaffAccountsPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string | string[];
    view?: string | string[];
    page?: string | string[];
  }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) notFound();

  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
  const { q, view, page } = await searchParams;
  const hasRate = answerCostUsd() !== null;
  const openRequests = await countOpenRequests();

  const tab = planTabOf(first(view));
  if (tab) {
    const listed = await listPlanTab(tab, pageOf(first(page)));
    return (
      <AccountsList
        view={tab}
        query=""
        accounts={listed.accounts}
        limit={PLAN_TAB_PAGE_SIZE}
        hasRate={hasRate}
        openRequests={openRequests}
        paging={{ page: listed.page, total: listed.total, pageSize: PLAN_TAB_PAGE_SIZE }}
      />
    );
  }

  const handMade = first(view) === 'hand-made';
  const query = handMade ? '' : (first(q)?.trim() ?? '');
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
      hasRate={hasRate}
      openRequests={openRequests}
    />
  );
}
