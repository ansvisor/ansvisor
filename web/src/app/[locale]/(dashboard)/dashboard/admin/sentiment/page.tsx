import { notFound } from 'next/navigation';
import { listSentimentOffBrands } from '@/lib/actions/staff-brand-sentiment';
import { isChatStaff } from '@/lib/chat/staff';
import { REPAIR_FIRST_DAY } from '@/lib/sentiment-repair';
import { fetchSentimentRepairStatus } from '@/lib/sentiment-repair-status';
import { createClient } from '@/lib/supabase/server';
import { BrandSentiment } from './_brand-sentiment';
import { SentimentRepair } from './_sentiment-repair';

export const dynamic = 'force-dynamic';

/**
 * Ansvisor staff's Sentiment page: why the sentiment analysis fails on the
 * API server, from its own memory, and the repair of the answers it saved as
 * neutral, a count or a run in that server. Only for Ansvisor staff
 * (STAFF_EMAILS, lib/chat/staff.ts, as the other admin pages); for anyone
 * else the page isn't there. The Accounts page links it. Below, Sentiment by
 * brand: the brands whose sentiment staff turned off (00622), and a search to
 * turn one off or on; left out when the brands can't be read.
 */
export default async function StaffSentimentPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) notFound();

  const [status, offBrands] = await Promise.all([
    fetchSentimentRepairStatus(),
    listSentimentOffBrands().catch((err) => {
      console.error('[staff-sentiment] Could not read the brands with sentiment off', err);
      return null;
    }),
  ]);
  const now = new Date().toISOString();
  return (
    <SentimentRepair status={status} defaultFrom={REPAIR_FIRST_DAY} now={now}>
      {offBrands && <BrandSentiment offBrands={offBrands} />}
    </SentimentRepair>
  );
}
