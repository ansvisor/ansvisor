import { stripLocalePrefix } from '@/i18n/strip-locale';
import { brandVisibilityTabOf, type BrandVisibilityTab } from '@/lib/brand-visibility';

/**
 * The Visibility tab last open in this browser tab, with its address, so the
 * menu's Visibility links opened from another page (Prompts, Content) come
 * back to the range, stage and filters the person left, not the defaults.
 * Kept in sessionStorage: one browser tab's, gone when it closes.
 *
 * Product Visibility isn't kept: its filters are its own, and none carry to
 * the other tabs (brandVisibilityTabHref).
 */

const KEY = 'ansvisor.visibility-address';

/** The tabs whose address is kept. */
const KEPT: readonly BrandVisibilityTab[] = ['overview', 'lost', 'mentions', 'citations'];

/**
 * The params that carry to another brand: the range and the funnel stage,
 * the same for every brand. Engine, country and topic are a brand's own, as
 * a brand switch on the Overview clears them.
 */
const ANY_BRAND = ['range', 'preset', 'from', 'to', 'stage'];

interface Saved {
  tab: BrandVisibilityTab;
  search: string;
  brandId: string | null;
}

/** The Visibility tab the browser's address is on now; null off the tabs. */
export function visibilityTabOfLocation(): BrandVisibilityTab | null {
  return brandVisibilityTabOf(stripLocalePrefix(window.location.pathname));
}

/** Keep the address of the tab open now, if it's one whose address is kept. Never throws. */
export function rememberVisibilityAddress(brandId: string | null): void {
  try {
    const tab = visibilityTabOfLocation();
    if (!tab || !KEPT.includes(tab)) return;
    const saved: Saved = { tab, search: window.location.search, brandId };
    window.sessionStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    // Storage off or full: the links open the tabs' defaults, as before.
  }
}

/**
 * Where a Visibility link opened off Visibility starts from: the tab kept
 * last, with its address (for another brand, its range and stage only).
 * Null when nothing is kept.
 */
export function rememberedVisibilityAddress(
  brandId: string | null,
): { tab: BrandVisibilityTab; search: string } | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<Saved>;
    if (!saved || !KEPT.includes(saved.tab as BrandVisibilityTab)) return null;
    if (typeof saved.search !== 'string') return null;
    const tab = saved.tab as BrandVisibilityTab;
    if (saved.brandId === brandId) return { tab, search: saved.search };
    const params = new URLSearchParams(saved.search);
    const carried = new URLSearchParams();
    for (const name of ANY_BRAND) {
      const value = params.get(name);
      if (value) carried.set(name, value);
    }
    const query = carried.toString();
    return { tab, search: query ? `?${query}` : '' };
  } catch {
    return null;
  }
}
