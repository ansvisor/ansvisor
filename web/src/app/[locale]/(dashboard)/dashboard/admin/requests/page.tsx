import { notFound } from 'next/navigation';
import { isChatStaff } from '@/lib/chat/staff';
import {
  countOpenRequests,
  listPurchaseRequests,
  readRequestRecipients,
} from '@/lib/staff-purchase-requests';
import { createClient } from '@/lib/supabase/server';
import { RequestsView } from './_requests';

export const dynamic = 'force-dynamic';

/**
 * Ansvisor staff's Requests page (00816): the customers asking to buy more
 * than their plan holds or to try an area in early access (00846), and whom the
 * e-mail about one goes to. Only for
 * Ansvisor staff (STAFF_EMAILS, lib/chat/staff.ts, as the other admin pages);
 * for anyone else the page isn't there. A tab beside the accounts' views.
 */
export default async function StaffRequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string | string[] }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) notFound();

  const done = (await searchParams).view === 'done';
  const [requests, recipients, waiting] = await Promise.all([
    listPurchaseRequests(done),
    readRequestRecipients(),
    countOpenRequests(),
  ]);
  return <RequestsView done={done} requests={requests} recipients={recipients} waiting={waiting} />;
}
