'use client';

import { useTranslations } from 'next-intl';
import { ChevronLeft } from 'lucide-react';
import { Link, usePathname } from '@/i18n/navigation';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { SettingsDotMark } from '@/components/layout/settings-dots';
import { ICON_DOT } from '@/components/layout/menu-dots';
import { useSettingsNav } from '@/components/settings/settings-nav';
import { useSettingsNavStore } from '@/stores/use-settings-nav-store';
import { cn } from '@/lib/utils';
import { NAV_ACTIVE } from './nav-item-classes';

/** Settings' addresses: /dashboard/settings and its sections. */
export function isSettingsPath(pathname: string): boolean {
  return pathname === '/dashboard/settings' || pathname.startsWith('/dashboard/settings/');
}

/** The section an address names (/dashboard/settings/billing), or Account for none. */
function sectionOfPath(pathname: string): string {
  return pathname.replace(/^\/dashboard\/settings\/?/, '').split('/')[0] || 'account';
}

/**
 * The top of the sidebar's Settings menu: "‹ Back to Workspace", back to the person's
 * home, in place of the areas' list (the redesign). Icons alone, the chevron.
 */
export function SettingsBackLink({ compact }: { compact: boolean }) {
  const t = useTranslations('settings.nav');
  return (
    <div className={cn('px-2 pt-3', compact && 'flex justify-center px-1')}>
      <Link
        href="/dashboard"
        prefetch={false}
        data-nav-item="link"
        data-slot="settings-back"
        aria-label={t('backLabel')}
        title={compact ? t('backLabel') : undefined}
        className={cn(
          'flex h-8 items-center gap-2 rounded-md px-2 text-[15px] font-semibold text-foreground transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
          compact && 'w-10 justify-center px-0',
        )}
      >
        <ChevronLeft className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        {!compact && <span className="truncate">{t('back')}</span>}
      </Link>
    </div>
  );
}

/**
 * Settings' sections as the sidebar's menu, on Settings' addresses, in their
 * groups with an icon each (the redesign, 2026-11-30): every section the page
 * had in its own list, with the same gates, dots, "New" and the count of
 * access requests waiting. The section shown is the page's (it may have
 * moved the address in place); until the page says, the address's.
 */
export function SidebarSettingsMenu({
  compact,
  prefetchOnIntent,
}: {
  compact: boolean;
  prefetchOnIntent: (href: string) => {
    prefetch: false;
    onMouseEnter: () => void;
    onFocus: () => void;
  };
}) {
  const t = useTranslations('settings');
  const groups = useSettingsNav();
  const pathname = usePathname();
  const active = useSettingsNavStore((s) => s.active);
  const current = active ?? sectionOfPath(pathname);

  return (
    <nav aria-label={t('nav.label')} data-slot="sidebar-settings-menu">
      {groups.map((group, i) => (
        <div key={group.id} className="mb-4" data-settings-group={group.id}>
          {group.title && !compact && (
            <div className="mb-1 px-2 text-xs font-medium tracking-wider text-muted-foreground uppercase">
              {group.title}
            </div>
          )}
          {/* The extensions' sections have no title: a rule sets them apart. */}
          {!group.title && !compact && i > 0 && <Separator className="mb-2" />}
          {compact && i > 0 && <Separator className="my-2" />}
          <div className="space-y-0.5">
            {group.items.map((item) => {
              const href = `/dashboard/settings/${item.id}`;
              const isActive = current === item.id;
              const name = compact
                ? [item.label, item.isNew ? t('menuAccess.new') : null, item.count || null]
                    .filter(Boolean)
                    .join(' · ')
                : undefined;
              return (
                <Link
                  key={item.id}
                  href={href}
                  {...prefetchOnIntent(href)}
                  data-nav-item="link"
                  data-settings-section={item.id}
                  aria-current={isActive ? 'page' : undefined}
                  aria-label={name}
                >
                  <span
                    title={name}
                    className={cn(
                      'flex items-center gap-3 rounded-md px-2 py-1.5 text-[13px] font-medium transition-colors',
                      isActive
                        ? NAV_ACTIVE
                        : 'text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                      compact && 'relative justify-center',
                    )}
                  >
                    <item.icon className="h-4 w-4 shrink-0" data-nav-motion={item.motion} />
                    {compact && item.dot && (
                      <SettingsDotMark dot={item.dot} className={cn(ICON_DOT, 'start-7')} />
                    )}
                    {!compact && (
                      <>
                        <span className={item.dot ? 'truncate' : 'flex-1 truncate'}>
                          {item.label}
                        </span>
                        {item.dot && <SettingsDotMark dot={item.dot} className="me-auto" />}
                        {item.count > 0 && (
                          <Badge className="ms-auto h-5 shrink-0 px-1.5 text-[10px] tabular-nums">
                            {item.count}
                          </Badge>
                        )}
                        {item.isNew && (
                          <Badge
                            variant="secondary"
                            className="ms-auto h-5 shrink-0 px-1.5 text-[10px] font-normal"
                          >
                            {t('menuAccess.new')}
                          </Badge>
                        )}
                      </>
                    )}
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}
