'use server';

import { z } from 'zod';
import { readUserBrandState } from '@/lib/actions/user-brand-state';
import { parseFirstTimes, type FirstTimesRead } from '@/lib/first-times';
import { dbClient } from '@/lib/supabase/scoped';
import { FIRST_TIMES_CLOSED, FIRST_TIMES_OPEN, isCardHidden } from '@/lib/user-brand-state';

/**
 * A brand's first times in AI (#3849), with how the person keeps the card.
 * Through the member's session: the function checks whose brand this is
 * (can_access_brand). It keeps each first time it finds, once, so it writes;
 * it stays open while a workspace is read-only, as the Overview's other
 * reads: it records what the brand's data already says. A person's state
 * that can't be read shows the card as it starts.
 */
export async function getFirstTimes(brandId: string): Promise<FirstTimesRead> {
  if (!z.guid().safeParse(brandId).success) throw new Error('invalid');
  const supabase = await dbClient();
  const [{ data, error }, state] = await Promise.all([
    supabase.rpc('read_brand_first_times', { p_brand_id: brandId }),
    readUserBrandState(brandId),
  ]);
  if (error) throw new Error(error.message);
  const hidden = state?.hidden ?? {};
  return {
    times: parseFirstTimes(data),
    closed: isCardHidden(hidden, FIRST_TIMES_CLOSED),
    open: isCardHidden(hidden, FIRST_TIMES_OPEN),
  };
}
