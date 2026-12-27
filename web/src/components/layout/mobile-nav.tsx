'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { usePathname, Link } from '@/i18n/navigation';
import { useExtensionNav } from '@/components/extensions/extension-slot';
import { dashboardNav } from '@/config/dashboard';
import { GUIDE_NAV_ITEM } from '@/lib/guide-nav';
import { ConnectAiAppsItem } from '@/components/connect-ai-apps/connect-ai-apps-item';
import { FootNavLink } from '@/components/layout/foot-nav-link';
import { BrandSwitcher } from '@/components/layout/brand-switcher';
import { PortfolioNavLink } from '@/components/layout/portfolio-nav-link';
import {
  activeChildHref,
  CHAT_AGENTIC_HREF,
  CHAT_HREF,
  childLinkHref,
  dashboardNavBadge,
  getDashboardNavGroupHint,
  getDashboardNavGroupLabel,
  getDashboardNavLabel,
  isNavItemActive,
  navItemHref,
  shouldShowDashboardNavItem,
  showsModeSwitch,
  visibleNavChildren,
} from '@/lib/dashboard-navigation';
import { brandVisibilityTabOf, isEcommerceBrand } from '@/lib/brand-visibility';
import { BrandVisibilityTabLink } from '@/components/brand-visibility/tabs';
import { useChatAgentic } from '@/components/providers/chat-agentic-provider';
import { useAdsEarlyAccess, useAdsOnMenu } from '@/components/providers/ads-provider';
import { NewPill } from '@/components/agentic/new-pill';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { useAgentKeyStatus } from '@/hooks/use-agent-key-status';
import { siteConfig } from '@/config/site';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { UserProfileNavItem } from '@/components/layout/user-profile-nav-item';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { useHiddenMenuSections } from '@/components/providers/menu-access-provider';
import { menuSectionOf, showsConnectAiApps } from '@/lib/menu-access';
import { NEW_RESULTS_ITEM } from '@/lib/menu-dots';
import { MenuDot, NewResultsWords, useMenuDots } from '@/components/layout/menu-dots';
import { useBrandStore } from '@/stores/use-brand-store';
import { ModeSwitch } from '@/components/layout/mode-switch';
import {
  SettingsBackLink,
  SidebarSettingsMenu,
  isSettingsPath,
} from '@/components/layout/sidebar-settings-menu';
import { Crown, Menu } from 'lucide-react';
import Image from 'next/image';
import { useTheme } from 'next-themes';
import { NAV_ACTIVE, NAV_GROUP_TITLE } from './nav-item-classes';

/** Settings' menu reads nothing ahead here: a touch has no hover. */
const noPrefetch = () => ({
  prefetch: false as const,
  onMouseEnter: () => {},
  onFocus: () => {},
});

export function MobileNav() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  // Site Audit's tabs are its entries by the address's query (?tab=pages).
  const searchParams = useSearchParams();
  // Adjust-state-during-render: a page change (a link here, or a mode or a
  // Settings section picked) closes the menu behind it.
  const [openedOn, setOpenedOn] = useState(pathname);
  if (openedOn !== pathname) {
    setOpenedOn(pathname);
    setOpen(false);
  }
  const t = useTranslations('nav');
  const { canUse, requiredPlanFor, isCloud } = useFeatureGate();
  const chatAgentic = useChatAgentic();
  // Ads with Ads on (ADS_ENABLED) or in early access, as the sidebar has it.
  const ads = useAdsOnMenu();
  const adsEarlyAccess = useAdsEarlyAccess();
  // The menu, with any active extension's items (none in the public build).
  const nav = useExtensionNav(dashboardNav);
  // Probe once per session — shares the module-level cache with sidebar.tsx
  // so at most one network request is made even when both components mount.
  // None with the new Chat on: that one runs on the plan's AI limit.
  const agentKeyStatus = useAgentKeyStatus(isCloud && !chatAgentic);
  const agentKeyMissing = isCloud && !chatAgentic && agentKeyStatus === 'missing';
  const chatSetUp = agentKeyMissing ? t('chatSetUp') : null;
  const activeBrand = useBrandStore((s) => s.brands.find((b) => b.id === s.activeBrandId) ?? null);
  const brandPrefs = { ecommerce: isEcommerceBrand(activeBrand) };
  const childGates = { brandPrefs, canUse, chatAgentic };
  const hiddenSections = useHiddenMenuSections();
  // Connect AI apps, unless the viewer's menu leaves it off (menu access): MCP still works.
  const connectAiApps = showsConnectAiApps(hiddenSections);
  // The menu's dots and the Action Center's count, as the sidebar shows them.
  const dots = useMenuDots(nav);
  // As the sidebar has it (the redesign): the two modes as icons at the top
  // with Chat out of the areas' list, and on Settings' addresses Settings'
  // sections in place of the areas, with "‹ Back to Workspace" on top.
  const showModes = showsModeSwitch(nav, {
    brandPrefs,
    hiddenSections,
    chatAgentic,
    canUse,
    ads,
    isCloud,
  });
  const onChat =
    chatAgentic && (pathname === CHAT_AGENTIC_HREF || pathname.startsWith(`${CHAT_AGENTIC_HREF}/`));
  const onSettings = !onChat && isSettingsPath(pathname);
  const mode = onChat ? 'chat' : onSettings ? null : 'workspace';
  const shownNav = nav
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          !(showModes && item.href === CHAT_HREF) &&
          shouldShowDashboardNavItem(item, brandPrefs, hiddenSections, chatAgentic, canUse, ads),
      ),
    }))
    .filter((group) => group.items.length > 0);
  // Reports, under the menu above Connect AI apps rather than in its group (NavItem.foot).
  const footItems = shownNav.flatMap((group) => group.items).filter((item) => item.foot);
  const groupNav = shownNav
    .map((group) => ({ ...group, items: group.items.filter((item) => !item.foot) }))
    .filter((group) => group.items.length > 0);
  const { resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  // Hydration guard — see sidebar.tsx for the rationale; the two
  // components mirror each other and can't share a hook without breaking
  // their independent layout contexts.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
  }, []);

  const logoSrc =
    mounted && resolvedTheme === 'dark' ? '/logo_dark_gold.svg' : '/logo_light_gold.svg';

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        render={
          <Button variant="ghost" size="icon" className="md:hidden" aria-label={t('toggleMenu')} />
        }
      >
        <Menu className="h-5 w-5" />
        <span className="sr-only">{t('toggleMenu')}</span>
      </SheetTrigger>
      <SheetContent side="start" className="flex w-64 flex-col p-0">
        <div className="flex gap-2 h-16 items-center border-b px-4">
          <Image
            src={logoSrc}
            alt={siteConfig.name}
            width={24}
            height={24}
            className="h-6 w-6 shrink-0"
            priority
          />
          {showModes ? (
            <ModeSwitch current={mode} onNavigate={() => setOpen(false)} />
          ) : (
            <span className="font-semibold">{siteConfig.name}</span>
          )}
        </div>
        {/* The brand switcher, as the sidebar has it: the brands page and the
            brand's settings are reached from it. */}
        <div className="border-b px-3 py-2">
          <BrandSwitcher onNavigate={() => setOpen(false)} />
        </div>
        {onSettings ? (
          // A section picked closes the menu, even one shown in place.
          <div
            data-slot="mobile-settings-menu"
            className="min-h-0 flex-1 overflow-y-auto pb-3"
            onClick={(e) => {
              if ((e.target as Element).closest('a')) setOpen(false);
            }}
          >
            <SettingsBackLink compact={false} />
            <SidebarSettingsMenu compact={false} prefetchOnIntent={noPrefetch} />
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="p-3">
              <PortfolioNavLink mobile onNavigate={() => setOpen(false)} />
              {/* The brand's prompts are managed on the Prompts page, which the
                menu's own Prompts item opens, as the sidebar has it. */}
              {groupNav.map((group, groupIndex) => (
                <div key={group.title ?? `group-${groupIndex}`} className="mb-4">
                  {group.title && (
                    <div
                      data-nav-group={group.title}
                      className={cn(
                        'px-3',
                        NAV_GROUP_TITLE,
                        !getDashboardNavGroupHint(group.title, t) && 'mb-1',
                      )}
                    >
                      {getDashboardNavGroupLabel(group.title, t)}
                    </div>
                  )}
                  {/* What the group helps a team do, as the sidebar shows it. */}
                  {group.title && getDashboardNavGroupHint(group.title, t) && (
                    <div
                      data-nav-group-hint={group.title}
                      className="mb-1.5 px-3 text-[11px] leading-4 text-muted-foreground"
                    >
                      {getDashboardNavGroupHint(group.title, t)}
                    </div>
                  )}
                  {!group.title && groupIndex > 0 && <Separator className="mb-2" />}
                  <nav className="space-y-0.5">
                    {group.items.map((item) => {
                      const href = navItemHref(item, chatAgentic);
                      const isActive = isNavItemActive(item, pathname, href);
                      const label = getDashboardNavLabel(item.title, t);
                      // The entries this person's menu shows (menu access).
                      const children = visibleNavChildren(item, hiddenSections, childGates);

                      // Chat's own badge: "Set up" when the org has no provider key for
                      // it (cloud only, never with the new Chat on).
                      const effectiveBadge = dashboardNavBadge(item, { chatAgentic, chatSetUp });

                      const isLocked =
                        isCloud && item.requiredFeature != null && !canUse(item.requiredFeature);

                      if (isLocked) {
                        return (
                          <span
                            key={item.href}
                            className="flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground/50 cursor-not-allowed"
                          >
                            <item.icon className="h-4 w-4 shrink-0" />
                            <span className="flex-1">{label}</span>
                            <Badge
                              variant="outline"
                              className="h-5 gap-0.5 px-1.5 text-[10px] font-normal"
                            >
                              <Crown className="h-2.5 w-2.5" />
                              {requiredPlanFor(item.requiredFeature!)}
                            </Badge>
                          </span>
                        );
                      }

                      // An entry whose own section is hidden opens its first shown child,
                      // as the desktop menu does (Visibility with Overview off → Mentions).
                      const ownSection = menuSectionOf(item.href);
                      const linkHref =
                        children.length > 0 && ownSection && hiddenSections.has(ownSection)
                          ? children[0].href
                          : href;

                      // Every submenu shows here: an item's own dot is for one
                      // without (AI Referral Traffic), or Visibility's, in words too.
                      const itemDot = dots.itemDot(item);
                      const words = itemDot?.colour === 'green' && item.href === NEW_RESULTS_ITEM;
                      const dot = children.length === 0 || words ? itemDot : null;
                      const link = (
                        <Link
                          key={item.href}
                          href={linkHref}
                          onClick={() => {
                            if (dot) dots.clicked(dot, false);
                            setOpen(false);
                          }}
                        >
                          <span
                            className={cn(
                              'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                              isActive
                                ? NAV_ACTIVE
                                : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                            )}
                          >
                            <item.icon className="h-4 w-4 shrink-0" />
                            <span className={dot ? undefined : 'flex-1'}>{label}</span>
                            {dot && <MenuDot dot={dot} className="me-auto" />}
                            {words && <NewResultsWords />}
                            {effectiveBadge && (
                              <Badge
                                variant="secondary"
                                className="h-5 shrink-0 px-1.5 text-[10px] font-normal"
                              >
                                {effectiveBadge}
                              </Badge>
                            )}
                            {item.newPill && (
                              <NewPill
                                label={
                                  adsEarlyAccess && item.requiresAds
                                    ? t('adsEarlyAccess')
                                    : undefined
                                }
                              />
                            )}
                          </span>
                        </Link>
                      );
                      if (children.length === 0) return link;
                      // A submenu (the Action Center, Prompts, Brand Visibility,
                      // Content), always shown on mobile.
                      const currentChild = activeChildHref(
                        children,
                        pathname,
                        searchParams.toString(),
                      );
                      return (
                        <div key={item.href}>
                          {link}
                          <div className="ms-7 border-s ps-2">
                            {children.map((child) => {
                              const tab = brandVisibilityTabOf(child.href);
                              const childDot = dots.dotOf(child.href);
                              const onChildClick = () => {
                                if (childDot) dots.clicked(childDot, false);
                                setOpen(false);
                              };
                              const childBody = (
                                <span
                                  className={cn(
                                    'flex items-center gap-2 rounded-md px-3 py-1.5 text-sm transition-colors',
                                    child.href === currentChild
                                      ? 'font-medium text-primary'
                                      : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                                  )}
                                >
                                  {getDashboardNavLabel(child.title, t)}
                                  {childDot && <MenuDot dot={childDot} />}
                                  {child.badge && (
                                    <Badge
                                      variant="secondary"
                                      className="h-4 px-1.5 text-[10px] font-normal"
                                    >
                                      {child.badge}
                                    </Badge>
                                  )}
                                </span>
                              );
                              // Brand Visibility's tabs keep the date range, engine,
                              // country and topic, as its tab bar does.
                              return tab ? (
                                <BrandVisibilityTabLink
                                  key={child.href}
                                  tab={tab}
                                  onClick={onChildClick}
                                >
                                  {childBody}
                                </BrandVisibilityTabLink>
                              ) : (
                                <Link
                                  key={child.href}
                                  href={childLinkHref(child, pathname)}
                                  onClick={onChildClick}
                                >
                                  {childBody}
                                </Link>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </nav>
                </div>
              ))}
            </div>
          </div>
        )}
        {/* Connect AI apps under the menu, as the sidebar has it: it opens its
            window, and this menu closes behind it. */}
        <div className="space-y-1 p-2">
          <FootNavLink
            item={GUIDE_NAV_ITEM}
            onNavigate={() => setOpen(false)}
            className="px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground"
          />
          {footItems.map((item) => (
            <FootNavLink
              key={item.href}
              item={item}
              onNavigate={() => setOpen(false)}
              className="px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground"
            />
          ))}
          {connectAiApps && (
            <ConnectAiAppsItem
              onOpen={() => setOpen(false)}
              className="px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground"
            />
          )}
          {/* The theme at the foot of the menu, as the sidebar has it (the
                owner, 23 Dec 2026), not beside the sheet's close button. */}
          <div className="flex justify-end" data-slot="mobile-nav-foot-buttons">
            <ThemeToggle tooltip={false} />
          </div>
        </div>
        <div className="border-t p-2">
          <UserProfileNavItem onClick={() => setOpen(false)} />
        </div>
      </SheetContent>
    </Sheet>
  );
}
