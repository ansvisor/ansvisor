'use client';

import { useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';
import { dashboardNav, type NavItem } from '@/config/dashboard';
import {
  activeChildHref,
  getDashboardNavLabel,
  visibleNavChildren,
} from '@/lib/dashboard-navigation';
import { isEcommerceBrand } from '@/lib/brand-visibility';
import { useChatAgentic } from '@/components/providers/chat-agentic-provider';
import { useHiddenMenuSections } from '@/components/providers/menu-access-provider';
import { useBrandStore } from '@/stores/use-brand-store';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { cn } from '@/lib/utils';
import { TabDot, useTabDots } from '@/components/layout/tab-dots';

/** The menu item whose pages these are: the one at `section` in the menu (config/dashboard.ts). */
export function sectionItemOf(section: string): NavItem | undefined {
  return dashboardNav.flatMap((group) => group.items).find((item) => item.href === section);
}

/**
 * An area's pages as tabs, read from the menu's own list (config/dashboard.ts):
 * the left menu shows one line per area, and its pages are these tabs. A page
 * added to the area's list there shows here without touching this file, and
 * the entries this person can't see (menu access, plan, brand) are left out
 * as the menu leaves them out. Shown on the area's own pages only, not on a
 * page under one (a draft open in the Editor).
 */
export function SectionTabs({ section }: { section: string }) {
  const pathname = usePathname().replace(/\/+$/, '');
  const t = useTranslations('nav');
  const chatAgentic = useChatAgentic();
  const { canUse } = useFeatureGate();
  const hiddenSections = useHiddenMenuSections();
  const activeBrand = useBrandStore((s) => s.brands.find((b) => b.id === s.activeBrandId) ?? null);
  const dots = useTabDots();

  const item = sectionItemOf(section);
  if (!item) return null;
  const tabs = visibleNavChildren(item, hiddenSections, {
    brandPrefs: { ecommerce: isEcommerceBrand(activeBrand) },
    canUse,
    chatAgentic,
  });
  if (tabs.length < 2 || !tabs.some((tab) => tab.href === pathname)) return null;
  const current = activeChildHref(tabs, pathname);

  return (
    <nav
      // Its own gap below: the layout adds no wrapper (an open draft fills the page).
      className="mb-6 flex gap-6 border-b"
      aria-label={t('sectionTabs', { section: getDashboardNavLabel(item.title, t) })}
    >
      {tabs.map((tab) => {
        const isActive = tab.href === current;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={isActive ? 'page' : undefined}
            className={cn(
              'relative -mb-px border-b-2 pb-2 text-sm font-medium transition-colors',
              isActive
                ? 'border-foreground text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {getDashboardNavLabel(tab.title, t)}
            <TabDot dot={dots.dotOf(tab.href)} />
          </Link>
        );
      })}
    </nav>
  );
}
