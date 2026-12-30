import { createClient } from '@/lib/supabase/client';
import {
  scorecardsOf,
  type DraftScorecard,
  type ScorecardRow,
  type Scorecards,
} from '@/lib/content/scorecard';

/**
 * The published pages' scorecards (#4263, 00807), read from the browser as
 * the Library's sends are: not server actions, which Next runs one at a time,
 * behind the page's own. Both functions check brand access themselves.
 */

/** Every published page's result, in one read. */
export async function readScorecards(brandId: string): Promise<Scorecards> {
  const { data, error } = await createClient().rpc('content_scorecards', { p_brand_id: brandId });
  if (error) throw new Error(error.message);
  const read = data as unknown as { trackedSince: string | null; pages: ScorecardRow[] } | null;
  return scorecardsOf(read?.pages ?? [], read?.trackedSince ?? null);
}

/** One page's card; null when it isn't published, or isn't the person's to read. */
export async function readScorecard(draftId: string): Promise<DraftScorecard | null> {
  const { data, error } = await createClient().rpc('content_draft_scorecard', {
    p_draft_id: draftId,
  });
  if (error) throw new Error(error.message);
  return data as unknown as DraftScorecard | null;
}
