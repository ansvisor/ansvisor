'use server';

import { z } from 'zod';
import { brandInput, EDITORS, editableBrand, MISSING_TABLE, signedIn } from '@/lib/brand-marks';
import { assertWritable } from '@/lib/subscription-guard';

/**
 * Citations › Outreach list, the starred sites (00772). Read and saved as
 * the signed-in person, so the table's policies keep them to brands they can
 * reach, and writes to their workspace's Admins and Managers.
 */

export interface FavoriteSites {
  domains: string[];
  /** Admins and Managers star sites; everyone else sees the stars. */
  canEdit: boolean;
}

/** More starred sites than a list of 200 needs; a read stops here. */
const FAVORITES_MAX = 1000;

const domainInput = z
  .string()
  .min(3)
  .max(253)
  .regex(/^[^/?#\s]+$/)
  .transform((domain) => domain.toLowerCase());

/** The brand's starred sites. Reading writes nothing. */
export async function getFavoriteSites(brandId: string): Promise<FavoriteSites> {
  const id = brandInput.parse(brandId);
  const { supabase, role } = await signedIn();
  const { data, error } = await supabase
    .from('brand_favorite_sites')
    .select('domain')
    .eq('brand_id', id)
    .order('domain', { ascending: true })
    .limit(FAVORITES_MAX);
  if (error) {
    if (MISSING_TABLE.has(error.code)) return { domains: [], canEdit: false };
    throw new Error(error.message);
  }
  return { domains: (data ?? []).map((row) => row.domain), canEdit: EDITORS.has(String(role)) };
}

/** Stars a site for the brand, or takes the star off. Admins and Managers only. */
export async function setFavoriteSite({
  brandId,
  domain,
  favorite,
}: {
  brandId: string;
  domain: string;
  favorite: boolean;
}): Promise<void> {
  await assertWritable({ brandId });
  const id = brandInput.parse(brandId);
  const site = domainInput.parse(domain);
  const { supabase, user, role, organizationId } = await signedIn();
  if (!EDITORS.has(String(role))) throw new Error('Only Admins and Managers star sites');
  const brand = await editableBrand(supabase, id, organizationId);

  const { error } = favorite
    ? await supabase
        .from('brand_favorite_sites')
        .upsert(
          { brand_id: brand, organization_id: organizationId, domain: site, created_by: user.id },
          { onConflict: 'brand_id,domain', ignoreDuplicates: true },
        )
    : await supabase.from('brand_favorite_sites').delete().eq('brand_id', brand).eq('domain', site);
  if (error) throw new Error(error.message);
}
