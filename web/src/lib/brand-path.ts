/** /dashboard/brands/<id> and anything under it; "new" is the new-brand page. */
const BRAND_PAGE = /^\/dashboard\/brands\/(?!new(?:\/|$))[^/]+(\/.*)?$/;
/** Settings › Brands › a brand: /dashboard/settings/brands/<id>. */
const BRAND_SETTINGS_PAGE = /^\/dashboard\/settings\/brands\/[^/]+(\/.*)?$/;

/**
 * Settings › Brands: every brand the person can see (2026-12-01). The brands
 * list was /dashboard/brands, which now opens this.
 */
export const BRANDS_SETTINGS_PATH = '/dashboard/settings/brands';

/**
 * A brand's settings, in Settings › Brands, on one of its tabs (`?tab=`):
 * general, domains, tracking, competitors, facts, integrations, people or
 * danger. They were at /dashboard/brands/<id>/settings, which opens this.
 */
export function brandSettingsPath(brandId: string, tab?: string | null): string {
  const path = `${BRANDS_SETTINGS_PATH}/${encodeURIComponent(brandId)}`;
  return tab ? `${path}?tab=${encodeURIComponent(tab)}` : path;
}

/**
 * The same brand page for another brand: switching brands on
 * /dashboard/settings/brands/A opens /dashboard/settings/brands/B, and on
 * /dashboard/brands/A/prompts /dashboard/brands/B/prompts. Null off a
 * brand's pages, where switching brands stays on the page.
 */
export function brandPagePath(pathname: string, brandId: string): string | null {
  if (BRAND_SETTINGS_PAGE.test(pathname)) return brandSettingsPath(brandId);
  const match = BRAND_PAGE.exec(pathname);
  return match ? `/dashboard/brands/${brandId}${match[1] ?? ''}` : null;
}
