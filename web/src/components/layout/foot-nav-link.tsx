'use client';

import { useTranslations } from 'next-intl';
import type { NavItem } from '@/config/dashboard';
import { Link, usePathname } from '@/i18n/navigation';
import { NavIcon } from '@/components/layout/nav-icon';
import { getDashboardNavLabel, isNavItemActive } from '@/lib/dashboard-navigation';
import { FOOT_HIGHLIGHT } from '@/components/layout/nav-item-classes';
import { cn } from '@/lib/utils';

/**
 * A link at the menu's foot, above Connect AI apps (MCP): Guide and Chat. It
 * looks and hovers like the Connect AI apps button beside it, and the arrow
 * keys reach it as a link. `highlight` sets it apart in the logo's gold:
 * Guide (owner, 27 Dec 2026), where someone new finds how things work.
 */
export function FootNavLink({
  item,
  compact = false,
  highlight = false,
  onNavigate,
  className,
}: {
  item: NavItem;
  /** Icons only: the collapsed sidebar. Its name is the tooltip. */
  compact?: boolean;
  highlight?: boolean;
  /** Also called on click: the phone's menu closes. */
  onNavigate?: () => void;
  className?: string;
}) {
  const t = useTranslations('nav');
  const pathname = usePathname();
  const label = getDashboardNavLabel(item.title, t);
  const active = isNavItemActive(item, pathname, item.href);
  return (
    <Link
      href={item.href}
      data-nav-item="link"
      data-nav-foot=""
      aria-current={active ? 'page' : undefined}
      aria-label={compact ? label : undefined}
      title={compact ? label : undefined}
      onClick={onNavigate}
      className={cn(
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
