'use server';

import { readGaCurrency } from '@/lib/ga-currency';
import { pagePathKey } from '@/lib/page-path-key';
import { GAIN_DAYS, type PageTraffic } from '@/lib/simulation/page-gain';
import { createClient } from '@/lib/supabase/server';

const DAY_MS = 86_400_000;
const PAGE_SIZE = 1000;

/** The ways Analytics may write a page's path: with and without its last slash and its escapes. */
function writtenAs(url: string): string[] {
  const path = pagePathKey(url);
  const escaped = encodeURI(path).toLowerCase();
  const bare = [path, escaped].map((p) => (p === '/' ? '' : p));
  return [...new Set(bare.flatMap((p) => [p, `${p}/`]))].filter(Boolean);
}

/** A value as itself in a LIKE, whatever is in it. */
const literal = (value: string) => value.replace(/[\\%_]/g, '\\$&');

/**
 * What AI brought to one page of the brand in the last 30 days by Google
 * Analytics, or null where no property is picked for the brand. The person's
 * own rights: another brand has no rows. Throws when it can't be read.
 */
export async function getPageTraffic(brandId: string, url: string): Promise<PageTraffic | null> {
  const supabase = await createClient();
  const { data: brand, error } = await supabase
    .from('brands')
    .select('ga_property_id')
    .eq('id', brandId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!brand?.ga_property_id) return null;

  const now = Date.now();
  const day = (back: number) => new Date(now - back * DAY_MS).toISOString().slice(0, 10);
  const [since, until] = [day(GAIN_DAYS), day(1)];
  const sums = { visits: 0, sales: 0, revenue: 0, keyEvents: 0 };
  const addUp = async (path: string) => {
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error: failed } = await supabase
        .from('ga_ai_traffic_stats')
        .select('sessions, transactions, purchase_revenue, key_events')
        .eq('brand_id', brandId)
        .ilike('landing_page', literal(path))
        .gte('date', since)
        .lte('date', until)
        .order('id')
        .range(from, from + PAGE_SIZE - 1);
      if (failed) throw new Error(failed.message);
      for (const row of data) {
        sums.visits += row.sessions;
        sums.sales += row.transactions;
        sums.revenue += Number(row.purchase_revenue) || 0;
        sums.keyEvents += row.key_events;
      }
      if (data.length < PAGE_SIZE) return;
    }
  };
  const [sold, currency] = await Promise.all([
    supabase
      .from('ga_page_stats')
      .select('id')
      .eq('brand_id', brandId)
      .gt('transactions', 0)
      .gte('date', since)
      .lte('date', until)
      .limit(1),
    readGaCurrency(supabase, brandId),
    ...writtenAs(url).map(addUp),
  ]);
  if (sold.error) throw new Error(sold.error.message);
  return { ...sums, sells: sold.data.length > 0 || sums.sales > 0, currency };
}
