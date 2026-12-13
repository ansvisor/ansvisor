import { notFound } from 'next/navigation';
import { isChatStaff } from '@/lib/chat/staff';
import { REPAIR_FIRST_DAY } from '@/lib/sentiment-repair';
import { fetchSentimentRepairStatus } from '@/lib/sentiment-repair-status';
import { createClient } from '@/lib/supabase/server';
import { SentimentRepair } from './_sentiment-repair';

export const dynamic = 'force-dynamic';

/**
 * Ansvisor staff's Sentiment page: why the sentiment analysis fails on the
 * API server, from its own memory, and the repair of the answers it saved as
 * neutral, a count or a run in that server. Only for Ansvisor staff
 * (STAFF_EMAILS, lib/chat/staff.ts, as the other admin pages); for anyone
 * else the page isn't there. The Accounts page links it.
 */
export default async function StaffSentimentPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) notFound();

  const status = await fetchSentimentRepairStatus();
  const now = new Date().toISOString();
  return <SentimentRepair status={status} defaultFrom={REPAIR_FIRST_DAY} now={now} />;
}
