import { visibilityCacheOn } from './flag';

/** The tag every cached Visibility result of a brand carries (lib/visibility-cache). */
export function visibilityCacheTag(brandId: string): string {
  return `visibility:${brandId}`;
}

/**
 * Drop every cached Visibility result of a brand at once, after an edit the
 * data version doesn't see (its competitors, its domains). Never throws: an
 * entry left behind expires with VISIBILITY_CACHE_TTL_S. Its own module, so
 * the actions that call it don't load the cache.
 */
export async function invalidateVisibilityCache(brandId: string | null | undefined): Promise<void> {
  if (!brandId || !visibilityCacheOn()) return;
  try {
    const { revalidateTag } = await import('next/cache');
    revalidateTag(visibilityCacheTag(brandId), { expire: 0 });
  } catch (err) {
    console.error('[visibility/cache] could not drop the brand’s entries', err);
  }
}
