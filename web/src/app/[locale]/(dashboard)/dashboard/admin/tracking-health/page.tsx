import { notFound } from 'next/navigation';
import { isChatStaff } from '@/lib/chat/staff';
import { createClient } from '@/lib/supabase/server';
import { fetchTrackingHealth } from '@/lib/tracking-health';
import { TrackingHealthView } from './_tracking-health';

export const dynamic = 'force-dynamic';

/**
 * Ansvisor staff's Tracking health page (scale plan PR 13, 00632): whether
 * each brand's daily run finished, what the scraping provider used and
 * refused, and the database's size, read from the API server
 * (lib/tracking-health.ts). Only for Ansvisor staff (STAFF_EMAILS,
 * lib/chat/staff.ts, as the other admin pages); for anyone else the page
 * isn't there. The Accounts page links it.
 */
export default async function StaffTrackingHealthPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) notFound();

  const health = await fetchTrackingHealth();
  return <TrackingHealthView health={health} />;
}
