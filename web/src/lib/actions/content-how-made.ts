'use server';

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import type { HowMade } from '@/lib/content/how-made';
import { readHowMade } from '@/lib/content/how-made-read';

/**
 * The data behind an export's last page, "How this content was made": what
 * Ansvisor stored for the draft, as the member may read it. Null when the draft
 * isn't theirs, or couldn't be read: the export then goes out without the page.
 * A read, so it needs no subscription check.
 */
export async function getDraftHowMade(id: string): Promise<HowMade | null> {
  if (!z.guid().safeParse(id).success) return null;
  try {
    return await readHowMade(await createClient(), id);
  } catch (err) {
    console.error('Failed to read how the draft was made:', err);
    return null;
  }
}
