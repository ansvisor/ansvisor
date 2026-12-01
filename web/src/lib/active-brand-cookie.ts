/**
 * The brand a person has on screen (the brand store's activeBrandId) lives
 * in their browser. This cookie hands it to the server, so /dashboard can
 * open the home for that brand (readMyHome): a new brand in a workspace
 * that has answers lands on Tracked Prompts, not an empty Overview. The
 * dashboard's BrandLoader writes it whenever the brand changes. It only
 * picks among the brands the person's own client can read, so another
 * workspace's id in it is ignored.
 */
export const ACTIVE_BRAND_COOKIE = 'ansvisor_active_brand';

/** How long the cookie is kept, in seconds: a year, as the brand store keeps its choice. */
export const ACTIVE_BRAND_MAX_AGE = 365 * 24 * 60 * 60;

/** The cookie for the brand on screen, as document.cookie takes it. */
export function activeBrandCookie(brandId: string, { secure }: { secure: boolean }): string {
  return `${ACTIVE_BRAND_COOKIE}=${encodeURIComponent(brandId)}; path=/; max-age=${ACTIVE_BRAND_MAX_AGE}; SameSite=Lax${secure ? '; Secure' : ''}`;
}

/** A brand as the home's read has it: the brands table's own columns. */
export interface HomeBrandRow {
  id: string;
  is_demo?: boolean | null;
  demo_hidden_at?: string | null;
}

/**
 * The brand the person is on, for their home: the cookie's brand while it
 * is one of theirs, else the one the dashboard opens with when the browser
 * has no choice (BrandLoader's list: newest first, a hidden demo brand left
 * out). `brands` come newest first. Null without a brand.
 */
export function homeBrandId(
  brands: readonly HomeBrandRow[],
  cookieValue: string | null | undefined,
): string | null {
  const listed = brands.filter((brand) => !(brand.is_demo && brand.demo_hidden_at));
  if (cookieValue && listed.some((brand) => brand.id === cookieValue)) return cookieValue;
  return listed[0]?.id ?? null;
}
