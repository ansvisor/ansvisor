'use client';

import { useTranslations } from 'next-intl';
import type { NavItem } from '@/config/dashboard';
import { Link, usePathname } from '@/i18n/navigation';
import { NavIcon } from '@/components/layout/nav-icon';
import {
  getDashboardNavLabel,
  INTEGRATIONS_FOOT_ITEM,
  isNavItemActive,
} from '@/lib/dashboard-navigation';
import { FOOT_HIGHLIGHT, FOOT_ROW } from '@/components/layout/nav-item-classes';
import { useSettingsNavStore } from '@/stores/use-settings-nav-store';
import { cn } from '@/lib/utils';

/**
 * A link at the menu's foot, beside Connect AI apps (MCP): Chat,
 * Integrations and Guide. It looks and hovers like the Connect AI apps button beside it,
 * and the arrow keys reach it as a link. `highlight` sets it apart in the
 * logo's gold: Guide (owner, 27 Dec 2026), where someone new finds how things
 * work.
 */
export function FootNavLink({
  item,
  compact = false,
  highlight = false,
  onNavigate,
  className,
  label: ownLabel,
  active: ownActive,
  prefetch,
}: {
  item: NavItem;
  /** Icons only: the collapsed sidebar. Its name is the tooltip. */
  compact?: boolean;
  highlight?: boolean;
  /** Also called on click: the phone's menu closes. */
  onNavigate?: () => void;
  className?: string;
  /** Its name, for an item named outside the menu's own texts. */
  label?: string;
  /** Whether its page is shown, where the address alone doesn't tell. */
  active?: boolean;
  /** false: its page isn't read ahead as the menu shows. */
  prefetch?: false;
}) {
  const t = useTranslations('nav');
  const pathname = usePathname();
  const label = ownLabel ?? getDashboardNavLabel(item.title, t);
  const active = ownActive ?? isNavItemActive(item, pathname, item.href);
  return (
    <Link
      href={item.href}
      prefetch={prefetch}
      data-nav-item="link"
      data-nav-foot=""
      aria-current={active ? 'page' : undefined}
      aria-label={compact ? label : undefined}
      title={compact ? label : undefined}
      onClick={onNavigate}
      className={cn(
        FOOT_ROW,
        'flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-start text-[13px] font-medium text-muted-foreground outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-ring/50',
        active && 'bg-sidebar-accent text-sidebar-accent-foreground',
        compact && 'justify-center',
        className,
        highlight && FOOT_HIGHLIGHT,
      )}
    >
      <NavIcon icon={item.icon} />
      {!compact && <span className="flex-1 truncate">{label}</span>}
    </Link>
  );
}

/**
 * Integrations at the menu's foot, right above Connect AI apps (owner, 28 Dec
 * 2026: people looked for it outside Settings). It opens Settings ›
 * Integrations, which every role has, so it is always there, and takes its
 * name from that section. Current whenever Settings shows the section, also
 * at the older ?tab=integrations address the sign-in windows return to.
 */
export function IntegrationsNavLink(
  props: Pick<Parameters<typeof FootNavLink>[0], 'compact' | 'onNavigate' | 'className'>,
) {
  const t = useTranslations('settings');
  const shown = useSettingsNavStore((s) => s.active);
  return (
    <FootNavLink
      {...props}
      item={INTEGRATIONS_FOOT_ITEM}
      label={t('integrations')}
      active={shown === null ? undefined : shown === 'integrations'}
      prefetch={false}
    />
  );
}
