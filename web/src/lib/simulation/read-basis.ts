import type { SupabaseClient } from '@supabase/supabase-js';
import { readPromptDemandDetails } from '@/lib/action-center/prompt-demand';
import { readBrandPromptOrigins } from '@/lib/prompt-origin-read';
import { promptBasis, type BasisById } from './basis';

/**
 * These prompts' basis (basis.ts). `client` is the signed-in user's, or the
 * admin client once the brand was checked; both reads keep to the brand.
 */
export async function readPromptBasis(
  client: SupabaseClient,
  brandId: string,
  promptIds: readonly (string | null)[],
): Promise<BasisById> {
  const ids = [...new Set(promptIds.filter((id) => id !== null))];
  if (!ids.length) return {};
  const [origins, demand] = await Promise.all([
    readBrandPromptOrigins(
      client as unknown as Parameters<typeof readBrandPromptOrigins>[0],
      brandId,
    ),
    readPromptDemandDetails(client, brandId, ids),
  ]);
  return Object.fromEntries(
    ids.flatMap((id) => {
      // One that is no longer the brand's has none.
      if (origins && !origins[id]) return [];
      return [[id, promptBasis(origins?.[id]?.source ?? 'unknown', demand.get(id))]];
    }),
  );
}
