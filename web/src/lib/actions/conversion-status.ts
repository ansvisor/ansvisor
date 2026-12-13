'use server';

import { createClient } from '@/lib/supabase/server';
import {
  CONVERSION_COUNT_DAYS,
  parseConversionStatus,
  type ConversionStatus,
} from '@/lib/conversion-status';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whether the brand's conversions work (00615), for the conversions card in
 * Settings › Brands › Tracking: when its tag was last seen, its latest test,
 * its latest conversion from an AI visit and the count of the last 30 days.
 * Read with the member's own client, as the other traffic reads are: RLS
 * keeps it to brands they can see, and one they can't reads as nothing yet.
 * The conversions come through their own index (00287); before 00615 is
 * applied the brand's columns aren't there, and the tag and test read as
 * not seen.
 */
export async function getConversionStatus(brandId: string): Promise<ConversionStatus> {
  const supabase = await createClient();
  const now = Date.now();
  const since = new Date(now - CONVERSION_COUNT_DAYS * DAY_MS).toISOString();
  const [brand, latest, count] = await Promise.all([
    supabase
      .from('brands')
      .select(
        'conversion_tag_seen_at, conversion_test_at, conversion_test_goal, conversion_test_path',
      )
      .eq('id', brandId)
      .maybeSingle(),
    supabase
      .from('ai_traffic_events')
      .select('occurred_at, goal, url, first_source')
      .eq('brand_id', brandId)
      .eq('kind', 'conversion')
      .order('occurred_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('ai_traffic_events')
      .select('id', { count: 'exact', head: true })
      .eq('brand_id', brandId)
      .eq('kind', 'conversion')
      .gte('occurred_at', since),
  ]);
  if (latest.error) throw new Error(latest.error.message);
  if (count.error) throw new Error(count.error.message);
  if (brand.error) console.error('[conversion-status] the tag status read failed', brand.error);
  return parseConversionStatus(
    { brand: brand.error ? null : brand.data, latest: latest.data, count: count.count },
    now,
  );
}
