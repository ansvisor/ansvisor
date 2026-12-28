'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import {
  ChevronDown,
  ChevronsLeft,
  ChevronsUpDown,
  LayoutGrid,
  Moon,
  Pin,
  Plug,
  Settings,
  Sparkles,
  Sun,
} from 'lucide-react';
import { dashboardNav } from '@/config/dashboard';
import {
  CHAT_FOOT_ITEM,
  CHAT_HREF,
  getDashboardNavGroupHint,
  getDashboardNavGroupLabel,
  getDashboardNavLabel,
  INTEGRATIONS_FOOT_ITEM,
  showsModeSwitch,
  visibleNavGroups,
} from '@/lib/dashboard-navigation';
import { BRAND_VISIBILITY_TABS, inTabBar } from '@/lib/brand-visibility';
import { getFaviconUrl } from '@/lib/favicon';
import { GUIDE_NAV_ITEM } from '@/lib/guide-nav';
import { cn } from '@/lib/utils';
import { useBrandShine } from '@/hooks/use-brand-shine';
import { isDashboardHomeItem } from '@/config/home';
import { useChatAgentic } from '@/components/providers/chat-agentic-provider';
import { useAdsEnabled } from '@/components/providers/ads-provider';
import { BrandAvatar } from '@/components/brand-avatar';
import { NewPill } from '@/components/agentic/new-pill';
import { NavIcon } from '@/components/layout/nav-icon';
import { AREA_TABS, areaTabClass } from '@/components/layout/area-tabs';
import {
  MENU_BOTTOM_BUTTON,
  NAV_ACTIVE,
  FOOT_HIGHLIGHT,
  NAV_ACTIVE_FILL,
  NAV_GROUP_HINT,
  NAV_GROUP_TITLE,
  NAV_ITEM,
} from '@/components/layout/nav-item-classes';
import { buttonVariants } from '@/components/ui/button-variants';
import { Card } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';

export interface DashboardPreviewCompetitor {
  name: string;
  domain: string;
}

interface DashboardPreviewProps {
  brandName: string;
  domain: string;
  topics: string[];
  promptCount: number;
  competitors: DashboardPreviewCompetitor[];
}

const MAX_ROWS = 6;

/** The sidebar's bottom row's buttons, drawn as the real ones are (Button, ghost, icon). */
const BOTTOM_BUTTON = cn(buttonVariants({ variant: 'ghost', size: 'icon' }), MENU_BOTTOM_BUTTON);

/**
 * The dashboard a new user is being set up for, drawn behind the onboarding
 * wizard. It fills in as the wizard does — brand, topics, prompt count,
 * competitors — so the steps read as configuring a real panel rather than
 * filling in forms that lead somewhere unstated.
 *
 * It is today's layout, blurred (owner, 12 Dec 2026): the expanded sidebar
 * as Sidebar draws it — the logo alone, Workspace and Chat beside it with the
 * new Chat on, the brand switcher, the groups' titles and hints, the items
 * and the page you're on, MCP, the bottom row and the account — from the
 * same classes (nav-item-classes, buttonVariants) and presentational pieces
 * (NavIcon, BrandAvatar, NewPill); then Visibility's header, tabs and cards
 * at the dashboard's own padding.
 *
 * Purely presentational: it renders the real navigation from dashboardNav but
 * reads no plan, brand or tracking state, because none exists yet. Metrics are
 * placeholder bars, never numbers — nothing has been measured at this point.
 * An item only the new Chat has is in it only with the new Chat on
 * (CHAT_AGENTIC), and Ads only with Ads on (ADS_ENABLED), as in the menu
 * the wizard leads to.
 */
export function DashboardPreview({
  brandName,
  domain,
  topics,
  promptCount,
  competitors,
}: DashboardPreviewProps) {
  const t = useTranslations('nav');
  const tSetup = useTranslations('onboarding.setup');
  const tVisibility = useTranslations('brandVisibility');
  const tInsights = useTranslations('insights');
  const tApps = useTranslations('connectAiApps');
  const tSettings = useTranslations('settings');
  const chatAgentic = useChatAgentic();
  const ads = useAdsEnabled();
  const { resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
  }, []);
  const dark = mounted && resolvedTheme === 'dark';
  const logoSrc = dark ? '/logo_dark_gold.svg' : '/logo_light_gold.svg';

  // The menu by the sidebar's own rules, as for a plan with Chat: with the new
  // Chat on, Workspace and Chat sit beside the logo and Chat leaves the list.
  const brandPrefs = { ecommerce: false };
  const hiddenSections = new Set<string>();
  const showModes = showsModeSwitch(dashboardNav, {
    brandPrefs,
    hiddenSections,
    chatAgentic,
    canUse: () => true,
    ads,
    isCloud: false,
  });
  const groups = visibleNavGroups(
    dashboardNav,
    brandPrefs,
    hiddenSections,
    chatAgentic,
    undefined,
    ads,
  )
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !(showModes && item.href === CHAT_HREF)),
    }))
    .filter((group) => group.items.length > 0);

  const name = brandName.trim();
  // The menu's brand switcher has the light across your brand; so does its
  // copy here, once the website is in (step 2 on).
  const shine = useBrandShine('onboarding-preview', Boolean(name && domain));
  const shownTopics = topics.slice(0, MAX_ROWS);
  const shownCompetitors = competitors.slice(0, MAX_ROWS - 1);

  return (
    <div className="flex h-full w-full overflow-hidden bg-background">
      <aside className="menu-surface flex h-full w-60 shrink-0 flex-col border-e bg-sidebar">
        <div className="flex h-16 items-center gap-2 border-b px-3">
          <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
            <Image src={logoSrc} alt="" width={24} height={24} className="h-6 w-6 shrink-0" />
          </div>
          {showModes && (
            <div data-preview-modes className="flex shrink-0 items-center gap-0.5">
              {[LayoutGrid, Sparkles].map((Icon, i) => (
                <span
                  key={i}
                  className={cn(
                    'flex h-7 w-7 items-center justify-center rounded-md',
                    i === 0 ? NAV_ACTIVE_FILL : 'text-muted-foreground',
                  )}
                >
                  <Icon className="h-4 w-4" />
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="border-b px-2 py-2">
          <div data-preview-brand className="flex items-center gap-1">
            <div
              className="brand-shine flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-2 text-sm"
              {...shine}
            >
              {name ? (
                <BrandAvatar
                  name={name}
                  primaryDomain={domain || undefined}
                  className="h-6 w-6 shrink-0 rounded-md bg-zinc-50 dark:bg-zinc-100"
                />
              ) : (
                <Bar className="h-6 w-6 shrink-0" />
              )}
              {name ? (
                <span className="flex-1 truncate text-start text-sm font-medium">{name}</span>
              ) : (
                <Bar className="h-3 flex-1" />
              )}
              <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            </div>
            {name && (
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground">
                <Settings className="h-3.5 w-3.5" />
              </span>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-hidden px-2 py-3">
          {groups.map((group, i) => (
            <div key={i} className="mb-4">
              {group.title && (
                <div
                  data-nav-group={group.title}
                  className={cn(
                    'px-2',
                    NAV_GROUP_TITLE,
                    !getDashboardNavGroupHint(group.title, t) && 'mb-1',
                  )}
                >
                  {getDashboardNavGroupLabel(group.title, t)}
                </div>
              )}
              {group.title && getDashboardNavGroupHint(group.title, t) && (
                <div
                  data-nav-group-hint={group.title}
                  className={cn('mb-1.5 px-2', NAV_GROUP_HINT)}
                >
                  {getDashboardNavGroupHint(group.title, t)}
                </div>
              )}
              {!group.title && i > 0 && <Separator className="mb-2" />}
              <div className="space-y-0.5">
                {group.items.map((item) => (
                  <span
                    key={item.href}
                    data-preview-item={item.href}
                    aria-current={isDashboardHomeItem(item.href) ? 'page' : undefined}
                    className={cn(
                      NAV_ITEM,
                      isDashboardHomeItem(item.href) ? NAV_ACTIVE : 'text-muted-foreground',
                    )}
                  >
                    <NavIcon icon={item.icon} />
                    <span className="flex-1 truncate">{getDashboardNavLabel(item.title, t)}</span>
                    {item.newPill && <NewPill className="ms-auto" />}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-1 p-2">
          <div data-preview-foot className="space-y-1">
            <span className={cn(NAV_ITEM, 'w-full', FOOT_HIGHLIGHT)}>
              <NavIcon icon={GUIDE_NAV_ITEM.icon} />
              <span className="flex-1 truncate">{t('guide')}</span>
            </span>
            {showModes && (
              <span className={cn(NAV_ITEM, 'w-full text-muted-foreground')}>
                <NavIcon icon={CHAT_FOOT_ITEM.icon} />
                <span className="flex-1 truncate">{t('chat')}</span>
              </span>
            )}
            <span className={cn(NAV_ITEM, 'w-full text-muted-foreground')}>
              <NavIcon icon={INTEGRATIONS_FOOT_ITEM.icon} />
              <span className="flex-1 truncate">{tSettings('integrations')}</span>
            </span>
            <span className={cn(NAV_ITEM, 'w-full text-muted-foreground')}>
              <NavIcon icon={Plug} />
              <span className="flex-1 truncate">{tApps('menuLabel')}</span>
            </span>
          </div>
          <div className="flex items-center justify-between gap-1">
            <span className={BOTTOM_BUTTON}>
              <ChevronsLeft className="h-4 w-4" />
            </span>
            <div className="flex items-center gap-1">
              <span className={BOTTOM_BUTTON}>
                {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </span>
              {/* Pinned open, as the expanded menu is. */}
              <span className={cn(BOTTOM_BUTTON, 'bg-sidebar-accent text-foreground')}>
                <Pin className="h-4 w-4" />
              </span>
            </div>
          </div>
        </div>

        <div className="border-t p-2">
          <div data-preview-account className="flex items-center gap-1">
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-2 text-sm">
              <span className="h-8 w-8 shrink-0 rounded-full bg-sidebar-accent dark:bg-primary/10" />
              <Bar className="h-3 w-24" />
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground">
              <Settings className="h-4 w-4" />
            </span>
          </div>
        </div>
      </aside>

      {/* The dashboard's main area pads its pages by p-6; Visibility's header,
          then its tabs. */}
      <main className="min-w-0 flex-1 space-y-6 overflow-hidden p-6">
        <div className="min-w-0">
          <p className="text-2xl font-bold tracking-tight">{tVisibility('title')}</p>
          {name ? (
            <p className="text-sm text-muted-foreground">
              {name}
              {domain && ` · ${domain}`}
              {promptCount > 0 && ` · ${tInsights('funnel.prompts', { count: promptCount })}`}
            </p>
          ) : (
            <Bar className="mt-1.5 h-3 w-48" />
          )}
        </div>

        <div className={cn(AREA_TABS, 'flex-nowrap')}>
          {BRAND_VISIBILITY_TABS.filter(({ id }) => id !== 'products' && inTabBar(id)).map(
            ({ id }) => (
              <span key={id} className={areaTabClass(id === 'overview')}>
                {tVisibility(`tabs.${id}`)}
              </span>
            ),
          )}
        </div>

        <div className="grid grid-cols-4 gap-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Card key={i} className="gap-3 px-4">
              <Bar className="h-3 w-20" />
              <Bar className="h-7 w-16" />
              <Bar className="h-2 w-24" />
            </Card>
          ))}
        </div>

        <Card className="gap-5 p-5">
          <Bar className="h-3 w-32" />
          <div className="flex h-40 items-end gap-2">
            {[38, 45, 42, 55, 52, 60, 58, 66, 63, 70, 68, 74].map((h, i) => (
              <div key={i} className="flex-1 rounded-t bg-muted" style={{ height: `${h}%` }} />
            ))}
          </div>
        </Card>

        <div className="grid grid-cols-2 gap-4">
          <PreviewList title={t('topics')} empty={shownTopics.length === 0}>
            {shownTopics.map((topic) => (
              <Row key={topic} label={topic} />
            ))}
          </PreviewList>

          <PreviewList title={tSetup('competitorsTitle')} empty={!name}>
            {name && <Row label={name} icon={<BrandMark name={name} domain={domain} />} strong />}
            {shownCompetitors.map((c) => (
              <Row
                key={`${c.name}-${c.domain}`}
                label={c.name}
                icon={<BrandMark name={c.name} domain={c.domain} />}
              />
            ))}
          </PreviewList>
        </div>
      </main>
    </div>
  );
}

function Bar({ className }: { className?: string }) {
  return <div className={cn('rounded-md bg-muted', className)} />;
}

function BrandMark({ name, domain }: { name: string; domain: string }) {
  if (domain) {
    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img src={getFaviconUrl(domain, 64)} alt="" className="h-5 w-5 shrink-0 rounded" />
    );
  }
  return (
    <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-muted text-[10px] font-semibold text-muted-foreground">
      {name.charAt(0).toUpperCase()}
    </div>
  );
}

function PreviewList({
  title,
  empty,
  children,
}: {
  title: string;
  empty: boolean;
  children: React.ReactNode;
}) {
  return (
    <Card className="gap-4 p-5">
      <p className="text-sm font-medium">{title}</p>
      <div className="space-y-3">
        {empty
          ? Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="flex items-center gap-3">
                <Bar className="h-3 flex-1" />
                <Bar className="h-2 w-24" />
              </div>
            ))
          : children}
      </div>
    </Card>
  );
}

function Row({ label, icon, strong }: { label: string; icon?: React.ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-center gap-3 duration-500 animate-in fade-in">
      {icon}
      <span className={cn('flex-1 truncate text-sm', strong && 'font-medium')}>{label}</span>
      <Bar className="h-2 w-24" />
    </div>
  );
}
