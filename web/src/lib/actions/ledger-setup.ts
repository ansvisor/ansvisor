'use server';

import { z } from 'zod';
import { getConversionStatus } from '@/lib/actions/conversion-status';
import { getThankYouPages } from '@/lib/actions/thank-you-pages';
import { readConversionSetup } from '@/lib/conversion-setup';
import type { LedgerSetupRead } from '@/lib/ledger-setup';
import { dbClient } from '@/lib/supabase/scoped';

const guid = z.guid();

/**
 * What the Revenue ledger's set-up list needs (lib/ledger-setup.ts), read
 * when the ledger is empty: which way is ready (conversion_setup_facts,
 * 00617), when the tag with conversions was last seen (the tracking card's
 * status, 00615) and how many thank-you pages are listed (00616). Each is
 * the reader Settings and Today already use, as the signed-in member: a
 * brand they can't see reads as nothing. Each part fails on its own, as
 * null.
 */
export async function getLedgerSetup(brandId: string): Promise<LedgerSetupRead> {
  if (!guid.safeParse(brandId).success)
    return { facts: null, tagSeenAt: null, thankYouPages: null };
  const failed = (part: string) => (err: unknown) => {
    console.error(`[ledger-setup] the ${part} read failed:`, err);
    return null;
  };
  const [facts, status, pages] = await Promise.all([
    dbClient()
      .then((db) => readConversionSetup(db, brandId))
      .catch(failed('facts')),
    getConversionStatus(brandId).catch(failed('tag status')),
    getThankYouPages(brandId).catch(failed('thank-you pages')),
  ]);
  return {
    facts,
    tagSeenAt: status?.tagSeenAt ?? null,
    thankYouPages: pages ? pages.length : null,
  };
}
