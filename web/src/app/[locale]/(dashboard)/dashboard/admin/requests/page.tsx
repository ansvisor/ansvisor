import { notFound } from 'next/navigation';
import { isChatStaff } from '@/lib/chat/staff';
import { listPurchaseRequests, readRequestRecipients } from '@/lib/staff-purchase-requests';
import { createClient } from '@/lib/supabase/server';
import { RequestsView } from './_requests';

export const dynamic = 'force-dynamic';

/**
 * Ansvisor staff's Requests page (00816): the customers asking to buy more
 * than their plan holds, and whom the e-mail about one goes to. Only for
 * Ansvisor staff (STAFF_EMAILS, lib/chat/staff.ts, as the other admin pages);
 * for anyone else the page isn't there. The Accounts page links it.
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
  const [requests, recipients] = await Promise.all([
    listPurchaseRequests(done),
    readRequestRecipients(),
  ]);
  return <RequestsView done={done} requests={requests} recipients={recipients} />;
}
