'use client';

import Image from 'next/image';
import { useTheme } from 'next-themes';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { usePathname, useRouter, Link } from '@/i18n/navigation';
import { useExtensionNav } from '@/components/extensions/extension-slot';
import { dashboardNav } from '@/config/dashboard';
import { childRowId, FOOT_GROUP, groupKey, SECTIONS } from '@/lib/menu-layout';
import { saveChatMenuOpen } from '@/lib/actions/chat-prefs';
import {
  activeChildHref,
  CHAT_AGENTIC_HREF,
  CHAT_HREF,
  childLinkHref,
  dashboardNavBadge,
  getDashboardNavLabel,
  getDashboardNavGroupHint,
  getDashboardNavGroupLabel,
  isNavItemActive,
  navItemHref,
  showsModeSwitch,
  visibleNavChildren,
  visibleNavGroups,
} from '@/lib/dashboard-navigation';
import { brandVisibilityTabOf, isEcommerceBrand } from '@/lib/brand-visibility';
import { BrandVisibilityTabLink } from '@/components/brand-visibility/tabs';
import { carriedParams, PROMPTS_BASE } from '@/lib/prompts-routes';
import { useChatAgentic } from '@/components/providers/chat-agentic-provider';
import { useAdsEarlyAccess, useAdsOnMenu } from '@/components/providers/ads-provider';
import { sidebarCookie } from '@/lib/sidebar-cookie';
import { useSidebarStore } from '@/stores/use-sidebar-store';
import { useChatRailStore } from '@/stores/use-chat-rail-store';
import { useBrandStore } from '@/stores/use-brand-store';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { useAgentKeyStatus } from '@/hooks/use-agent-key-status';
import { siteConfig } from '@/config/site';
import { EARLY_ACCESS } from '@/lib/simulation/access';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { BrandSwitcher } from '@/components/layout/brand-switcher';
import { PortfolioNavLink } from '@/components/layout/portfolio-nav-link';
import { UserProfileNavItem } from '@/components/layout/user-profile-nav-item';
import { NavIcon } from '@/components/layout/nav-icon';
import { FootRow } from '@/components/layout/foot-row';
import { HiddenRows } from '@/components/layout/hidden-rows';
import { MenuRow } from '@/components/layout/menu-row';
import { areaHref, useArrangedMenu } from '@/components/layout/use-arranged-menu';
import { FootHint } from '@/components/layout/foot-hint';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { NewPill } from '@/components/agentic/new-pill';
import {
  useHiddenMenuSections,
  useMenuSections,
} from '@/components/providers/menu-access-provider';
import { menuSectionOf, showsConnectAiApps } from '@/lib/menu-access';
import { ICON_DOT, MenuDot, useDotLabel, useMenuDots } from '@/components/layout/menu-dots';
import { TabSignal } from '@/components/layout/tab-signal';
import { CommandPalette } from '@/components/layout/command-palette';
import { KeyboardShortcutsDialog } from '@/components/layout/keyboard-shortcuts-dialog';
import {
  Check,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  Crown,
  Lock,
  Pin,
  Settings2,
} from 'lucide-react';
import { ModeSwitch } from '@/components/layout/mode-switch';
import { CONTENT_EDITOR_PATH } from '@/lib/content/drafts';
import { NavGroupHeading } from './nav-group-heading';
import { revealInMenu } from './reveal-in-menu';
import { SettingsBackLink, SidebarSettingsMenu, isSettingsPath } from './sidebar-settings-menu';
import {
  MENU_BOTTOM_BUTTON as BOTTOM_BUTTON,
  NAV_ACTIVE,
  NAV_ACTIVE_PARENT,
  NAV_HOVER,
  NAV_ITEM,
} from './nav-item-classes';

/** How long the pointer rests on the collapsed sidebar before it opens. */
/**
 * How long the pointer rests on a collapsed sidebar before it opens: long
 * enough that passing over it on the way to the page opens nothing (UX audit
 * CH-01).
 */
const PEEK_DELAY_MS = 300;

/** A draft open in the Content Editor: /dashboard/content/editor/<draftId>. */
function isEditorDraftPath(pathname: string) {
  return (
    pathname.startsWith(`${CONTENT_EDITOR_PATH}/`) &&
    pathname.length > CONTENT_EDITOR_PATH.length + 1
  );
}

/**
 * The menu's viewport. Its edges fade out where items are hidden above or
 * below, by as much as has scrolled out (up to 1.5rem), so a long menu says
 * there's more without a heavier control (prefixed too, for Chromium before
 * 120). The scroll padding keeps an item scrolled into view (the current
 * page, keyboard focus) clear of the fade. It only scrolls up and down: while
 * a collapsed sidebar widens, its labels would otherwise scroll it sideways.
 * Base UI makes it a tab stop once it overflows, so its focus ring sits
 * inside, where the fade can't clip it.
 */
const NAV_VIEWPORT =
  'px-2 py-3 scroll-py-6 overflow-x-hidden! focus-visible:ring-inset [--nav-fade:1.5rem] [--nav-mask:linear-gradient(to_bottom,transparent,#000_min(var(--nav-fade),var(--scroll-area-overflow-y-start,0px)),#000_calc(100%_-_min(var(--nav-fade),var(--scroll-area-overflow-y-end,0px))),transparent)] [mask-image:var(--nav-mask)] [-webkit-mask-image:var(--nav-mask)]';

/**
 * A slim scrollbar over the menu's right edge: it shows only while the pointer
 * is on the menu or it is scrolling, and never takes width from the items.
 */
const NAV_SCROLLBAR =
  'data-vertical:w-2 opacity-0 transition-opacity duration-300 data-hovering:opacity-100 data-scrolling:opacity-100 data-scrolling:duration-75 [&>[data-slot=scroll-area-thumb]]:bg-muted-foreground/25 [&>[data-slot=scroll-area-thumb]:hover]:bg-muted-foreground/45';

/**
 * In Settings the scrollbar always shows while the menu is longer than the
 * screen (owner, 22 Dec 2026), so its lower sections aren't missed.
 */
const SETTINGS_NAV_SCROLLBAR =
  'data-vertical:w-2 [&>[data-slot=scroll-area-thumb]]:bg-muted-foreground/35 [&>[data-slot=scroll-area-thumb]:hover]:bg-muted-foreground/55';

/**
 * Where the areas a person opened or closed in the menu are kept, per
 * browser: { [area's href]: open }. An area with no choice kept is open while
 * one of its pages is shown, and closed otherwise.
 */
const OPEN_AREAS_KEY = 'ansvisor.sidebar.openAreas';

function readOpenAreas(): Record<string, boolean> {
  try {
    const stored = JSON.parse(localStorage.getItem(OPEN_AREAS_KEY) ?? '{}');
    return stored && typeof stored === 'object' ? stored : {};
  } catch {
    // Storage unavailable (private mode) or unreadable: the defaults stand.
    return {};
  }
}

function writeOpenAreas(areas: Record<string, boolean>) {
  try {
    localStorage.setItem(OPEN_AREAS_KEY, JSON.stringify(areas));
  } catch {
    // Not kept this time; nothing else depends on it.
  }
}

/**
 * An area's page in the menu, under the area (Prompts › Topics): no icon,
 * its name lined up with the area's.
 */
const NAV_CHILD =
  'flex items-center gap-2 rounded-md px-2 py-1 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50';

/**
 * Arrow keys in the sidebar's links: up and down move between them, an
 * area's pages among them while it is open. Enter follows the focused link,
 * as links do. Its chevron, a button beside the area's link, opens or closes
 * its pages.
 */
function handleNavKeys(e: React.KeyboardEvent<HTMLElement>) {
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-nav-item]')];
  const current = document.activeElement as HTMLElement | null;
  const i = current ? items.indexOf(current) : -1;
  if (i < 0) return;
  const next = e.key === 'ArrowDown' ? items[i + 1] : e.key === 'ArrowUp' ? items[i - 1] : null;
  if (!next) return;
  e.preventDefault();
  next.focus();
}

const noSubscription = () => () => {};

export function Sidebar({
  initialCollapsed = false,
}: {
  /** The pinned state the browser keeps, as its cookie told the server (sidebar-cookie). */
  initialCollapsed?: boolean;
}) {
  const pathname = usePathname();
  // The menu's pages are read ahead only when the pointer or the keyboard
  // reaches a link, never all at once as they come into view: each read
  // runs the dashboard's layout on the server, and a dozen at once slowed
  // the page being opened (Content test 2026-11-19, item 9).
  const router = useRouter();
  const prefetchOnIntent = (href: string) => ({
    prefetch: false as const,
    onMouseEnter: () => router.prefetch(href),
    onFocus: () => router.prefetch(href),
  });
  const searchParams = useSearchParams();
  const { isCollapsed: storedClosed, toggleCollapse } = useSidebarStore();
  // The server doesn't have the store: its draw, and the browser's first one
  // over it, take the cookie's word, so the page doesn't move aside after.
  const inBrowser = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  const pinnedClosed = inBrowser ? storedClosed : initialCollapsed;
  useEffect(() => {
    document.cookie = sidebarCookie(storedClosed, {
      secure: window.location.protocol === 'https:',
    });
  }, [storedClosed]);
  // On Chat's screens (the new Chat on) the sidebar is the rail unless the
  // person expanded it with the logo, a choice kept on them for every device
  // (CHAT-01 item 4f); elsewhere it keeps its own pinned state.
  const chatAgentic = useChatAgentic();
  // The menu, with any active extension's items (none in the public build).
  const nav = useExtensionNav(dashboardNav);
  const onChat =
    chatAgentic && (pathname === CHAT_AGENTIC_HREF || pathname.startsWith(`${CHAT_AGENTIC_HREF}/`));
  // On Settings' addresses the menu lists Settings' sections in place of the
  // areas (the redesign), with "‹ Settings" back to the person's home on top.
  const onSettings = !onChat && isSettingsPath(pathname);
  const mode = onChat ? 'chat' : onSettings ? null : 'workspace';
  const railOpen = useChatRailStore((s) => s.open);
  const setRailOpen = useChatRailStore((s) => s.setOpen);
  // Focus mode: with a draft open in the editor, the sidebar starts as the
  // icon rail so the page has the room, whatever the person pinned, and their
  // pinned choice stays as it is. Its expand button (or the pin) opens it for
  // this visit to the editor; leaving the editor returns to their usual state.
  const inEditor = isEditorDraftPath(pathname);
  const [editorOpen, setEditorOpen] = useState(false);
  // Adjust-state-during-render: each visit to the editor starts folded.
  const [wasInEditor, setWasInEditor] = useState(inEditor);
  if (wasInEditor !== inEditor) {
    setWasInEditor(inEditor);
    setEditorOpen(false);
  }
  // Settings' sections are words, not areas known by their icons: on Settings'
  // addresses the sidebar stays open, whatever the person pinned (the owner,
  // 21 Dec 2026), and their pinned choice is back on leaving Settings.
  const isCollapsed = onChat
    ? !railOpen
    : inEditor
      ? !editorOpen
      : onSettings
        ? false
        : pinnedClosed;
  // A collapsed sidebar opens over the page while the pointer rests on it
  // ("peeking") and while a menu opened from it is open (the brand menu, the
  // account menu), and closes again after, once the pointer has left, on
  // Escape or on a click outside it. Never on Chat's screens: there the rail
  // sits beside Chat's own menu, and opening over it hid that menu and took
  // its clicks (UX audit CH-01). The logo expands the rail there.
  const [peeking, setPeeking] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const peekTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const asideRef = useRef<HTMLElement>(null);
  const canPeek = isCollapsed && !onChat;
  // A menu of its own opens a narrow sidebar over the page, except on Chat: its
  // place there holds Chat's menu, shown or not by Chat's own switch.
  const compact = isCollapsed && !(peeking && canPeek) && !(menuOpen && !onChat);
  // The person arranges their menu: its rows show the grip and the eye. Only
  // from the button at the foot, so they aren't in the way every day.
  const [arranging, setArranging] = useState(false);
  const canArrange = !compact && !onChat && !onSettings;
  const editing = arranging && canArrange;
  const t = useTranslations('nav');
  const { canUse, requiredPlanFor, isCloud } = useFeatureGate();
  // Probe once per session whether the org has a provider key for Chat.
  // Returns 'configured' immediately on self-host and with the new Chat on
  // (no network call): that one runs on the plan's AI limit.
  const agentKeyStatus = useAgentKeyStatus(isCloud && !chatAgentic);
  const agentKeyMissing = isCloud && !chatAgentic && agentKeyStatus === 'missing';
  const chatSetUp = agentKeyMissing ? t('chatSetUp') : null;
  // Brand-scoped gates follow the active brand, not the org. Selecting the
  // derived brand keeps this reactive: switching brands via BrandSwitcher or
  // toggling the flag in Brand Settings flips the gate without a route change.
  const activeBrand = useBrandStore((s) => s.brands.find((b) => b.id === s.activeBrandId) ?? null);
  // Map from a requiresBrandPref key to the active brand's value. The
  // sidebar hides the entry entirely when it is false — Visibility's
  // Products shows for brands that sell online (#155/#170, 2026-11-06).
  const brandPrefs = { ecommerce: isEcommerceBrand(activeBrand) };
  const childGates = { brandPrefs, canUse, chatAgentic };
  // The items the viewer sees, and the groups that keep one: a group whose
  // sections are all off their menu goes, title and all. Ads only with Ads on,
  // or in early access (the cloud with Ads off): then marked so.
  const hiddenSections = useHiddenMenuSections();
  // Of the sections this workspace has: one that is off for everyone isn't missing.
  const offMenu = useMenuSections().filter((section) => hiddenSections.has(section)).length;
  const ads = useAdsOnMenu();
  const adsEarlyAccess = useAdsEarlyAccess();
  // Chat and the areas are two modes (the redesign): with the new Chat on, and
  // Chat on this person's menu and plan, the icons at the top switch between
  // them and Chat leaves the areas' list. Otherwise Chat stays an item, as before.
  const showModes = showsModeSwitch(nav, {
    brandPrefs,
    hiddenSections,
    chatAgentic,
    canUse,
    ads,
    isCloud,
  });
  const setChatSlot = useChatRailStore((s) => s.setSlot);
  const allowedNav = visibleNavGroups(nav, brandPrefs, hiddenSections, chatAgentic, canUse, ads)
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !(showModes && item.href === CHAT_HREF)),
    }))
    .filter((group) => group.items.length > 0);
  // As the person arranged it: their order, and without what they hid.
  const menu = useArrangedMenu({
    groups: allowedNav,
    childrenOf: (item) => visibleNavChildren(item, hiddenSections, childGates),
    chat: showModes,
    mcp: showsConnectAiApps(hiddenSections),
    chatAgentic,
  });
  const visibleNav = menu.groups;
  // Every row of a group in the menu's own order, hidden ones too: what a move is counted in.
  const rowsOf = (key: string) =>
    allowedNav.find((group) => groupKey(group) === key)?.items.map((item) => item.href) ?? [];
  const sections = allowedNav.filter((group) => group.title).map(groupKey);
  // The menu's dots and the Action Center's count.
  const dots = useMenuDots(nav, compact);
  // Each area's pages show under it while it is open (owner, 2026-12-16): the
  // area of the page shown comes open each time the person arrives in it;
  // another stays as they last left it, closed until they open it. Its
  // chevron opens or closes it; icons alone (compact) show no pages.
  const [openAreas, setOpenAreas] = useState<Record<string, boolean>>({});
  const currentArea =
    visibleNav
      .flatMap((group) => group.items)
      .find(
        (item) =>
          item.children?.length && isNavItemActive(item, pathname, navItemHref(item, chatAgentic)),
      )?.href ?? null;
  // Arriving in an area forgets a choice to close it: it opens.
  // Adjust-state-during-render; the browser's copy follows in the effect below.
  const [arrivedIn, setArrivedIn] = useState(currentArea);
  if (arrivedIn !== currentArea) {
    setArrivedIn(currentArea);
    if (currentArea && openAreas[currentArea] === false) {
      const rest = { ...openAreas };
      delete rest[currentArea];
      setOpenAreas(rest);
    }
  }
  useEffect(() => {
    const stored = readOpenAreas();
    if (currentArea && stored[currentArea] === false) {
      delete stored[currentArea];
      writeOpenAreas(stored);
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpenAreas((prev) => ({ ...stored, ...prev }));
  }, [currentArea]);
  const isAreaOpen = (href: string) => openAreas[href] ?? href === currentArea;
  const setAreaOpen = (href: string, open: boolean) => {
    const next = { ...openAreas, [href]: open };
    setOpenAreas(next);
    writeOpenAreas({ ...readOpenAreas(), [href]: open });
  };
  const dotLabel = useDotLabel();
  const { resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  // Hydration guard: SSR can't know the resolved theme, so we render the
  // light logo first and swap after mount. This is the canonical Next.js
  // pattern for "render client-only content after hydration" — there's no
  // useEffect-free version that avoids the hydration mismatch.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
  }, []);

  useEffect(() => () => clearTimeout(peekTimer.current), []);

  // Whether the last key or click was Tab: only tabbing into a collapsed
  // sidebar opens it. A panel that closes (Action Center's action drawer)
  // hands the focus back to the menu link that opened its page, and that
  // opened the menu over the list the person was still reading.
  const tabbed = useRef(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      tabbed.current = e.key === 'Tab';
    };
    const onPointer = () => {
      tabbed.current = false;
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('mousedown', onPointer, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('mousedown', onPointer, true);
    };
  }, []);

  // An open peek closes on Escape and on a click outside the sidebar, but not
  // while one of its menus is open: that menu is drawn outside the sidebar, and
  // Escape closes the menu alone.
  useEffect(() => {
    if (!peeking || menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPeeking(false);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (!asideRef.current?.contains(e.target as Node | null)) setPeeking(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [peeking, menuOpen]);

  // When the menu is longer than the window, the current page's item is
  // scrolled into view, so it is never hidden below the fold: on every page
  // change, and when the sidebar opens or closes (its layout changes) unless
  // the user has scrolled the menu since, which then stays where they put it.
  const menuScrolledByUser = useRef(false);
  useEffect(() => {
    menuScrolledByUser.current = false;
  }, [pathname]);
  useEffect(() => {
    if (menuScrolledByUser.current) return;
    // Only when it is out of view, and only the menu's scroll (UX audit GL-02).
    revealInMenu(asideRef.current?.querySelector<HTMLElement>('nav [aria-current="page"]'));
  }, [pathname, searchParams, compact]);
  const markMenuScrolled = () => {
    menuScrolledByUser.current = true;
  };

  const logoSrc =
    mounted && resolvedTheme === 'dark' ? '/logo_dark_gold.svg' : '/logo_light_gold.svg';

  function handleMouseEnter() {
    if (!canPeek) return;
    clearTimeout(peekTimer.current);
    peekTimer.current = setTimeout(() => setPeeking(true), PEEK_DELAY_MS);
  }

  function handleMouseLeave() {
    clearTimeout(peekTimer.current);
    // Moving into an open menu leaves the sidebar too: where the pointer is
    // once the menu closes decides.
    if (menuOpen) return;
    setPeeking(false);
  }

  function handleMenuOpenChange(open: boolean) {
    setMenuOpen(open);
    if (open) return;
    // While the menu is open it covers the page, so the pointer can move off
    // the sidebar without a mouseleave. Check where it is on its next move:
    // still on the sidebar, it stays open; off it, it closes.
    document.addEventListener(
      'pointermove',
      (e) => {
        const rect = asideRef.current?.getBoundingClientRect();
        const inside =
          rect != null &&
          e.clientX >= rect.left &&
          e.clientX <= rect.right &&
          e.clientY >= rect.top &&
          e.clientY <= rect.bottom;
        setPeeking(inside);
      },
      { once: true },
    );
  }

  function handleToggleCollapse() {
    // Collapsing takes effect at once, even with the pointer still on it.
    clearTimeout(peekTimer.current);
    setPeeking(false);
    if (onChat) {
      setRailOpen(!railOpen);
      void saveChatMenuOpen(!railOpen);
    } else if (inEditor) {
      // For this visit only: the pinned choice is kept for the other pages.
      setEditorOpen(!editorOpen);
    } else {
      toggleCollapse();
    }
  }

  return (
    <>
      <TabSignal count={dots.needsYou} />
      {/* Cmd/Ctrl+K: go to a page, a brand or a prompt (#3464). */}
      <CommandPalette />
      <KeyboardShortcutsDialog />
      {/* Holds the page layout at the pinned width. The sidebar itself is
          laid over it, so a collapsed one can widen over the page. It
          changes width at once, never in steps: animating it reflowed the
          page and redrew its charts on every frame (9 layouts in 200ms).
          Only the sidebar laid over it slides. */}
      <div
        aria-hidden
        className={cn('shrink-0', isCollapsed ? 'w-16' : onChat ? 'w-64' : 'w-60')}
      />
      <aside
        ref={asideRef}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        // Keyboard users open a collapsed sidebar by tabbing into it, as
        // pointer users do by hovering; focus handed back by a closing panel
        // opens nothing.
        onFocus={() => canPeek && tabbed.current && setPeeking(true)}
        onBlur={(e) => {
          if (!asideRef.current?.contains(e.relatedTarget as Node | null)) setPeeking(false);
        }}
        onKeyDown={handleNavKeys}
        // Icons alone: an icon's motion waits until the menu has opened (globals.css).
        data-icons-only={compact || undefined}
        className={cn(
          'menu-surface absolute inset-y-0 start-0 z-40 flex flex-col border-e bg-sidebar transition-[width] duration-200',
          // Chat's menu is as wide as it was as a column of its own.
          compact ? 'w-16' : onChat ? 'w-64' : 'w-60',
          isCollapsed && !compact && 'shadow-xl',
        )}
      >
        <div
          className={cn(
            'flex h-16 items-center gap-2 border-b px-3',
            compact && 'justify-center px-0',
          )}
        >
          {/* The logo alone, as the brand switcher under it names the brand
              (owner, 2026-12-01): it still goes home, its alt names the product. */}
          <Link
            href="/dashboard"
            className={cn('flex items-center gap-2 overflow-hidden', !compact && 'min-w-0 flex-1')}
          >
            <Image
              src={logoSrc}
              alt={siteConfig.name}
              width={24}
              height={24}
              className="h-6 w-6 shrink-0"
              priority
            />
          </Link>
          {showModes && !compact && <ModeSwitch current={mode} />}
        </div>

        {/* Icons alone: the two modes under the logo, one above the other. */}
        {showModes && compact && (
          <div className="flex justify-center border-b py-2">
            <ModeSwitch current={mode} vertical />
          </div>
        )}

        <div className={cn('border-b px-2 py-2', compact && 'px-1')}>
          <BrandSwitcher collapsed={compact} onOpenChange={handleMenuOpenChange} />
        </div>

        {onChat ? (
          // Chat's own menu (New chat, Inbox, the chats…), drawn here by the Chat
          // shell while it is shown; icons alone, the sidebar keeps no list and
          // Chat's header shows its strip.
          compact ? (
            <div className="flex-1" />
          ) : (
            <div
              ref={setChatSlot}
              data-slot="sidebar-chat-menu"
              className="min-h-0 flex-1 overflow-hidden"
            />
          )
        ) : (
          <>
            {onSettings && <SettingsBackLink compact={compact} />}
            {/* Only the menu scrolls; the logo, the brand switcher and the footer
            stay put. min-h-0 lets it shrink below its content in the column. */}
            <ScrollArea
              className="min-h-0 flex-1"
              viewportClassName={NAV_VIEWPORT}
              scrollbarClassName={onSettings ? SETTINGS_NAV_SCROLLBAR : NAV_SCROLLBAR}
              onWheel={markMenuScrolled}
              onTouchMove={markMenuScrolled}
              onPointerDown={(e) => {
                // Dragging the scrollbar counts; clicking an item doesn't.
                if ((e.target as Element).closest('[data-slot="scroll-area-scrollbar"]')) {
                  markMenuScrolled();
                }
              }}
            >
              {!onSettings && <PortfolioNavLink compact={compact} />}
              {onSettings ? (
                <SidebarSettingsMenu compact={compact} prefetchOnIntent={prefetchOnIntent} />
              ) : (
                visibleNav.map((shown, i) => {
                  const body = (
                    <>
                      {/* A group with no title has no header to set it apart, so it
                carries a rule instead — without one its items read as the tail
                of the group above. The first group needs neither: nothing
                precedes it. */}
                      {!shown.title && i > 0 && <Separator className="mb-2" />}
                      {shown.title && compact && i > 0 && <Separator className="my-2" />}
                      <nav id={`nav-group-${i}`} className="space-y-0.5">
                        {shown.items.map((item) => {
                          const href = navItemHref(item, chatAgentic);
                          const isActive = isNavItemActive(item, pathname, href);
                          const label = getDashboardNavLabel(item.title, t);
                          // The entries this person's menu shows (menu access).
                          const allChildren = visibleNavChildren(item, hiddenSections, childGates);
                          const children = menu.pagesOf(item);
                          const group = groupKey(shown);
                          const row = {
                            id: item.href,
                            group,
                            rows: rowsOf(group),
                            label,
                            editing,
                          };

                          // Chat's own badge: "Set up" when the org has no provider key for
                          // it (cloud only, never with the new Chat on).
                          const effectiveBadge = dashboardNavBadge(item, {
                            chatAgentic,
                            chatSetUp,
                          });

                          const isLocked =
                            isCloud &&
                            item.requiredFeature != null &&
                            !canUse(item.requiredFeature);
                          // Its dot (a locked item has none): its own, or its pages' strongest.
                          const dot = dots.itemDot(item);

                          if (isLocked) {
                            return (
                              <MenuRow key={item.href} {...row}>
                                <span
                                  className={cn(
                                    'flex cursor-not-allowed items-center gap-3 rounded-md px-2 py-1.5 text-[13px] font-medium text-muted-foreground/50',
                                    compact && 'justify-center',
                                  )}
                                  title={
                                    compact
                                      ? `${label} (${requiredPlanFor(item.requiredFeature!)})`
                                      : undefined
                                  }
                                >
                                  <item.icon className="h-4 w-4 shrink-0" />
                                  {!compact && (
                                    <>
                                      <span className="flex-1 truncate">{label}</span>
                                      <Badge
                                        variant="outline"
                                        className="ms-auto h-5 shrink-0 gap-0.5 px-1.5 text-[10px] font-normal"
                                      >
                                        <Crown className="h-2.5 w-2.5" />
                                        {requiredPlanFor(item.requiredFeature!)}
                                      </Badge>
                                    </>
                                  )}
                                  {compact && (
                                    <Lock className="absolute end-1 top-1 h-2.5 w-2.5 text-muted-foreground/40" />
                                  )}
                                </span>
                              </MenuRow>
                            );
                          }

                          const ownSection = menuSectionOf(item.href);
                          const linkHref =
                            allChildren.length > 0 && ownSection && hiddenSections.has(ownSection)
                              ? (children[0] ?? allChildren[0]).href
                              : areaHref(href, allChildren, children);
                          // Its pages, shown under it while it is open (not as icons alone).
                          const hasPages = !compact && children.length > 0;
                          const pagesOpen = hasPages && isAreaOpen(item.href);
                          const currentChild = pagesOpen
                            ? activeChildHref(children, pathname, searchParams.toString())
                            : null;
                          // Open, its pages carry their own dots; closed, it carries theirs.
                          const rowDot = pagesOpen ? null : dot;
                          // Icons only, the item's name says its dot ("Visibility, New results").
                          const iconName = compact && dot ? dotLabel(dot, label) : undefined;
                          const name =
                            iconName ??
                            (compact
                              ? effectiveBadge
                                ? `${label} (${effectiveBadge})`
                                : label
                              : undefined);
                          const linkProps = {
                            'data-nav-item': 'link',
                            // The page shown is its entry when one is open under it.
                            'aria-current':
                              isActive && !currentChild ? ('page' as const) : undefined,
                            // Icons alone: the link's name, as its tooltip says it.
                            'aria-label': name,
                            onClick: rowDot ? () => dots.clicked(rowDot, compact) : undefined,
                          };
                          const content = (
                            <span
                              className={cn(
                                NAV_ITEM,
                                isActive
                                  ? currentChild
                                    ? NAV_ACTIVE_PARENT
                                    : NAV_ACTIVE
                                  : cn('text-muted-foreground', NAV_HOVER),
                                compact && 'justify-center',
                                iconName && 'relative',
                                // Room for its chevron.
                                hasPages && 'pe-8',
                              )}
                              title={name}
                            >
                              <NavIcon icon={item.icon} />
                              {iconName && dot && (
                                <MenuDot dot={dot} className={cn(ICON_DOT, 'start-7')} />
                              )}
                              {!compact && (
                                <>
                                  <span className={rowDot ? 'truncate' : 'flex-1 truncate'}>
                                    {label}
                                  </span>
                                  {rowDot && <MenuDot dot={rowDot} className="me-auto" />}
                                  {effectiveBadge && (
                                    <Badge
                                      variant="secondary"
                                      className="ms-auto h-5 shrink-0 px-1.5 text-[10px] font-normal"
                                    >
                                      {effectiveBadge}
                                    </Badge>
                                  )}
                                  {item.newPill && (
                                    <NewPill
                                      className="ms-auto"
                                      label={
                                        (adsEarlyAccess && item.requiresAds) ||
                                        (isCloud && EARLY_ACCESS && item.requiresSimulation)
                                          ? t('adsEarlyAccess')
                                          : undefined
                                      }
                                    />
                                  )}
                                </>
                              )}
                            </span>
                          );
                          // Visibility keeps the date range, engine, country and topic
                          // from one of its tabs to another, as its tabs do; Prompts
                          // carries its own across its sections.
                          const carry =
                            item.href === PROMPTS_BASE && pathname.startsWith(PROMPTS_BASE)
                              ? carriedParams(searchParams.toString())
                              : '';
                          const visibilityTab = brandVisibilityTabOf(linkHref);
                          const link = visibilityTab ? (
                            <BrandVisibilityTabLink
                              tab={visibilityTab}
                              {...prefetchOnIntent(linkHref)}
                              {...linkProps}
                            >
                              {content}
                            </BrandVisibilityTabLink>
                          ) : (
                            <Link
                              href={`${linkHref}${carry}`}
                              {...prefetchOnIntent(`${linkHref}${carry}`)}
                              {...linkProps}
                            >
                              {content}
                            </Link>
                          );
                          if (!hasPages) {
                            return (
                              <MenuRow key={item.href} {...row}>
                                {link}
                              </MenuRow>
                            );
                          }
                          const pagesId = `nav-pages-${item.href.replace(/\W+/g, '-')}`;
                          return (
                            <div key={item.href}>
                              <MenuRow {...row} chevron>
                                {link}
                                <button
                                  type="button"
                                  aria-expanded={pagesOpen}
                                  aria-controls={pagesOpen ? pagesId : undefined}
                                  aria-label={t('toggleSubmenu', { label })}
                                  onClick={() => setAreaOpen(item.href, !pagesOpen)}
                                  className="absolute end-1 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                                >
                                  <ChevronDown
                                    aria-hidden
                                    className={cn(
                                      'size-3.5 transition-transform',
                                      !pagesOpen && '-rotate-90 rtl:rotate-90',
                                    )}
                                  />
                                </button>
                              </MenuRow>
                              {pagesOpen && (
                                <ul
                                  id={pagesId}
                                  data-nav-pages={item.href}
                                  className="mt-0.5 mb-1 ms-[15px] space-y-0.5 border-s ps-3"
                                >
                                  {children.map((child) => {
                                    const childActive = child.href === currentChild;
                                    const childDot = dots.dotOf(child.href);
                                    const childBody = (
                                      <>
                                        <span className={childDot ? 'truncate' : 'flex-1 truncate'}>
                                          {getDashboardNavLabel(child.title, t)}
                                        </span>
                                        {childDot && <MenuDot dot={childDot} className="me-auto" />}
                                      </>
                                    );
                                    const childProps = {
                                      'data-nav-item': 'child',
                                      'aria-current': childActive ? ('page' as const) : undefined,
                                      className: cn(
                                        NAV_CHILD,
                                        childActive
                                          ? NAV_ACTIVE
                                          : cn('text-muted-foreground', NAV_HOVER),
                                      ),
                                      onClick: childDot
                                        ? () => dots.clicked(childDot, false)
                                        : undefined,
                                    };
                                    const tab = brandVisibilityTabOf(child.href);
                                    const childHref = `${childLinkHref(child, pathname)}${carry}`;
                                    return (
                                      <li key={child.href}>
                                        <MenuRow
                                          editing={editing}
                                          id={childRowId(item, child)}
                                          group={item.href}
                                          rows={allChildren.map((each) => childRowId(item, each))}
                                          label={getDashboardNavLabel(child.title, t)}
                                        >
                                          {tab ? (
                                            <BrandVisibilityTabLink
                                              tab={tab}
                                              {...prefetchOnIntent(child.href)}
                                              {...childProps}
                                            >
                                              {childBody}
                                            </BrandVisibilityTabLink>
                                          ) : (
                                            <Link
                                              href={childHref}
                                              {...prefetchOnIntent(childHref)}
                                              {...childProps}
                                            >
                                              {childBody}
                                            </Link>
                                          )}
                                        </MenuRow>
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                            </div>
                          );
                        })}
                      </nav>
                    </>
                  );
                  return (
                    <div
                      key={groupKey(shown)}
                      // The guided start points at it (lib/onboarding/guide).
                      data-guide={shown.title === 'Execution' ? 'execution' : undefined}
                      className="mb-4"
                    >
                      {/* A titled group's label. Groups don't fold: the menu is short,
                          every area one line. Icons alone (compact) have no titles. */}
                      {shown.title && !compact ? (
                        <MenuRow
                          id={groupKey(shown)}
                          group={SECTIONS}
                          rows={sections}
                          editing={editing}
                          label={getDashboardNavGroupLabel(shown.title, t)}
                          heading={
                            <NavGroupHeading
                              group={shown.title}
                              label={getDashboardNavGroupLabel(shown.title, t)}
                              hint={getDashboardNavGroupHint(shown.title, t)}
                              className="px-2"
                            />
                          }
                        >
                          {body}
                        </MenuRow>
                      ) : (
                        body
                      )}
                    </div>
                  );
                })
              )}
            </ScrollArea>
          </>
        )}

        <div className="space-y-1 p-2">
          {/* Menu access: how much is off the viewer's menu, and where they change it. */}
          {!compact && offMenu > 0 && (
            <p className="px-2 pb-1 text-[11px] text-muted-foreground">
              {t('menuOff', { count: offMenu })}{' '}
              <Link
                href="/dashboard/settings/account"
                className="underline underline-offset-2 hover:text-foreground"
              >
                {t('menuOffChange')}
              </Link>
            </p>
          )}
          {/* What the person hid, one press away. */}
          {!compact && !onChat && !onSettings && <HiddenRows rows={menu.hidden} />}
          {/* Off the viewer's menu (menu access), only MCP's button goes: it still works. */}
          {menu.foot.map((row) => (
            <MenuRow
              key={row.id}
              id={row.id}
              group={FOOT_GROUP}
              rows={menu.footIds}
              label={row.label}
              editing={editing}
            >
              <FootRow id={row.id} compact={compact} />
            </MenuRow>
          ))}
          {/* Collapse, theme and pin, side by side: as icons alone too, where the
              first two are narrower, so the rows above stay where they are as
              the menu opens (FOOT_ROW). Theme, edit and pin say what they do in two
              words on hover (FootHint). */}
          {editing && (
            <div
              data-slot="menu-editing"
              className="flex items-center gap-2 rounded-lg border border-gold/40 bg-gold/10 px-2 py-1.5 text-[11px] leading-4"
            >
              <p className="min-w-0 flex-1">{t('arrange.editing')}</p>
              <Button size="xs" className="shrink-0" onClick={() => setArranging(false)}>
                {t('arrange.done')}
              </Button>
            </div>
          )}
          <div
            data-slot="sidebar-foot-buttons"
            className={cn('flex items-center justify-between', !compact && 'gap-1')}
          >
            {/* Always open on Settings: nothing to collapse or pin there. */}
            {onSettings ? null : compact ? (
              <Button
                variant="ghost"
                size="icon"
                onClick={handleToggleCollapse}
                aria-label={t('keepSidebarOpen')}
                className={cn(BOTTOM_BUTTON, 'w-6')}
              >
                <ChevronsRight className="h-4 w-4" />
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="icon"
                // Open over the page (not pinned), it closes; pinned, it collapses.
                onClick={isCollapsed ? () => setPeeking(false) : handleToggleCollapse}
                aria-label={t('collapseSidebar')}
                className={BOTTOM_BUTTON}
              >
                <ChevronsLeft className="h-4 w-4" />
              </Button>
            )}
            <div className="flex items-center gap-1">
              <ThemeToggle className={cn(BOTTOM_BUTTON, compact && 'w-6')} hint />
              {canArrange && (
                <FootHint text={arranging ? t('arrange.done') : t('hints.edit')}>
                  <Button
                    variant="ghost"
                    size="icon"
                    data-action="menu.edit"
                    onClick={() => setArranging(!arranging)}
                    aria-pressed={arranging}
                    aria-label={t('arrange.edit')}
                    className={cn(BOTTOM_BUTTON, arranging && 'bg-sidebar-accent text-foreground')}
                  >
                    {arranging ? <Check className="h-4 w-4" /> : <Settings2 className="h-4 w-4" />}
                  </Button>
                </FootHint>
              )}
              {/* No pin on Chat: it never opens over the page there. */}
              {!compact && !onChat && !onSettings && (
                <FootHint text={isCollapsed ? t('hints.pin') : t('hints.unpin')}>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={handleToggleCollapse}
                    aria-pressed={!isCollapsed}
                    aria-label={isCollapsed ? t('keepSidebarOpen') : t('unpinSidebar')}
                    className={cn(
                      BOTTOM_BUTTON,
                      !isCollapsed && 'bg-sidebar-accent text-foreground',
                    )}
                  >
                    <Pin className="h-4 w-4" />
                  </Button>
                </FootHint>
              )}
            </div>
          </div>
        </div>

        <div className="border-t p-2">
          <UserProfileNavItem collapsed={compact} shortcut onOpenChange={handleMenuOpenChange} />
        </div>
      </aside>
    </>
  );
}
