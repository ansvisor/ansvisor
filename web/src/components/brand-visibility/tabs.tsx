'use client';

import { useEffect, useState, type ComponentProps, type MouseEvent } from 'react';
import { useTranslations } from 'next-intl';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { useHiddenMenuSections } from '@/components/providers/menu-access-provider';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import {
  BRAND_VISIBILITY_TABS,
  inTabBar,
  tabBarTabOf,
  brandVisibilityTabHref,
  brandVisibilityTabOf,
  hasProductVisibilityTab,
  type BrandVisibilityTab,
} from '@/lib/brand-visibility';
import { menuSectionOf } from '@/lib/menu-access';
import { cn } from '@/lib/utils';
import { TabDot, useTabDots } from '@/components/layout/tab-dots';
import { AREA_TABS, areaTabClass } from '@/components/layout/area-tabs';
import { useBrandStore } from '@/stores/use-brand-store';
import { useExtensionLinkTabs } from '@/components/extensions/extension-slot';
import { rememberedVisibilityAddress } from '@/lib/visibility-address';

/** Whether the active brand has Product Visibility as Visibility's fourth tab (hasProductVisibilityTab). */
export function useProductVisibilityTab(): boolean {
  const brand = useBrandStore((s) => s.brands.find((b) => b.id === s.activeBrandId) ?? null);
  const { canUse } = useFeatureGate();
  return hasProductVisibilityTab(brand, canUse);
}

/**
 * A link to one of Brand Visibility's tabs that keeps the filters the tabs
 * share (brandVisibilityTabHref). The tabs write their filters into the
 * address as they change, without telling the router, so the address is
 * read when the link is pointed at, focused or followed, not only when it
 * was drawn. Off Visibility (Prompts, Content) it starts from the tab left
 * last in this browser tab, so Visibility opens again on the range and
 * filters it was left on. The tab bar and the menu's Brand Visibility
 * entries use it.
 */
export function BrandVisibilityTabLink({
  tab,
  onClick,
  onFocus,
  onPointerEnter,
  ...props
}: { tab: BrandVisibilityTab } & Omit<ComponentProps<typeof Link>, 'href'>) {
  const pathname = usePathname();
  const router = useRouter();
  const current = brandVisibilityTabOf(pathname);
  const brandId = useBrandStore((s) => s.activeBrandId);
  // Where the link starts from: the tab open now and its address, or off
  // Visibility, the tab left last and its address (lib/visibility-address).
  const from = () =>
    current
      ? { tab: current, search: window.location.search }
      : (rememberedVisibilityAddress(brandId) ?? { tab: null, search: '' });
  const [start, setStart] = useState<{ tab: BrandVisibilityTab | null; search: string }>({
    tab: current,
    search: '',
  });
  const read = () => setStart(from());
  // The address after each page change, and the brand's (another brand carries less).
  useEffect(() => {
    setStart(from());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- from() reads the address and the brand
  }, [pathname, brandId]);
  const href = brandVisibilityTabHref(tab, start.tab, start.search);

  const follow = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    // A new tab or window opens the drawn link, as links do.
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
      return;
    }
    const at = from();
    const now = brandVisibilityTabHref(tab, at.tab, at.search);
    if (now !== href) {
      e.preventDefault();
      router.push(now);
    }
  };

  // The caller's own handlers run too (the sidebar reads the page ahead on them).
  return (
    <Link
      {...props}
      href={href}
      onPointerEnter={(e) => {
        onPointerEnter?.(e);
        read();
      }}
      onFocus={(e) => {
        onFocus?.(e);
        read();
      }}
      onClick={follow}
    />
  );
}

/**
 * The tabs under the header: Overview, Mentions, Citations, and Product
 * Visibility for a brand that sells online (useProductVisibilityTab). Each
 * is its own route, so a tab loads its own data only when it is opened, and
 * the header above stays as it is. A tab whose section the person's menu
 * hides (menu access) is left off, as the menu leaves it off. With
 * `prefetch` (once the open tab's figures are on screen) the others are
 * prefetched whole, so a switch doesn't wait for the server to draw the
 * tab; before that nothing is prefetched, so it doesn't compete with the
 * open tab's reads.
 */
export function BrandVisibilityTabs({
  current,
  prefetch = false,
  extensionPath,
}: {
  current: BrandVisibilityTab | null;
  prefetch?: boolean;
  /**
   * The extension page open now (/dashboard/x/<id>/<path>/…): its link tab
   * shows selected. Unset, the address open now is used.
   */
  extensionPath?: string | null;
}) {
  const t = useTranslations('brandVisibility.tabs');
  const products = useProductVisibilityTab();
  // The menu's dot for each tab (Mentions' green…), as its submenu showed it.
  const dots = useTabDots();
  const hiddenSections = useHiddenMenuSections();
  const pathname = usePathname();
  // An active extension's link tabs, after Visibility's own (none in the public build).
  const extensionTabs = useExtensionLinkTabs(undefined, extensionPath ?? pathname);
  const tabs = BRAND_VISIBILITY_TABS.filter(({ id, href }) => {
    if (!inTabBar(id)) return false;
    if (id === 'products' && !products) return false;
    const section = menuSectionOf(href);
    return !section || !hiddenSections.has(section);
  });
  return (
    <nav
      data-guide="visibility-tabs"
      aria-label={t('label')}
      className={cn(AREA_TABS, 'flex-nowrap overflow-x-auto')}
    >
      {tabs.map(({ id, href }) => {
        const active = id === tabBarTabOf(current);
        return (
          <BrandVisibilityTabLink
            key={id}
            tab={id}
            aria-current={active ? 'page' : undefined}
            prefetch={prefetch && !active}
            className={areaTabClass(active)}
          >
            {t(id)}
            <TabDot dot={dots.dotOf(href)} />
          </BrandVisibilityTabLink>
        );
      })}
      {extensionTabs.map(({ key, label, href, active }) => (
        <Link
          key={key}
          href={href}
          prefetch={false}
          aria-current={active ? 'page' : undefined}
          // The same look as Visibility's own tabs.
          className={areaTabClass(active)}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
