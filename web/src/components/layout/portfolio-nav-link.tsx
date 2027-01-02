'use client';

import { useTranslations } from 'next-intl';
import { Briefcase } from 'lucide-react';
import { Link, usePathname } from '@/i18n/navigation';
import { PORTFOLIO_PATH, hasPortfolio } from '@/lib/portfolio';
import { useBrandStore } from '@/stores/use-brand-store';
import { cn } from '@/lib/utils';
import { NavIcon } from './nav-icon';
import { NAV_ACTIVE, NAV_HOVER } from './nav-item-classes';

/**
 * Portfolio's own menu item (development plan, item 06; the owner's mockup):
 * first in the menu, under the brand switcher, for an account that can see
 * two brands or more. It is the account's page, not a brand's, so it is no
 * menu section: menu access and work areas neither list nor hide it, as they
 * don't the brand switcher's All brands, which opens the same page.
 */
export function PortfolioNavLink({
  compact = false,
  mobile = false,
  onNavigate,
}: {
  /** The sidebar's icons alone: the name is the link's label and tooltip. */
  compact?: boolean;
  /** The mobile menu's roomier row. */
  mobile?: boolean;
  onNavigate?: () => void;
}) {
  const t = useTranslations('brands.portfolio');
  const pathname = usePathname();
  const shown = useBrandStore((s) => hasPortfolio(s.brands));
  if (!shown) return null;
  const active = pathname === PORTFOLIO_PATH;
  const label = t('title');
  return (
    <nav data-slot="portfolio-nav" aria-label={label} className="mb-4 space-y-0.5">
      <Link
        href={PORTFOLIO_PATH}
        data-nav-item="link"
        aria-current={active ? 'page' : undefined}
        aria-label={compact ? label : undefined}
        onClick={onNavigate}
      >
        <span
          className={cn(
            'flex items-center gap-3 rounded-md font-medium transition-colors',
            mobile ? 'px-3 py-2 text-sm' : 'px-2 py-1.5 text-[13px]',
            active
              ? NAV_ACTIVE
              : cn(
                  'text-muted-foreground',
                  mobile ? 'hover:bg-accent hover:text-accent-foreground' : NAV_HOVER,
                ),
            compact && 'justify-center',
          )}
          title={compact ? label : undefined}
        >
          <NavIcon icon={Briefcase} />
          {!compact && <span className="flex-1 truncate">{label}</span>}
        </span>
      </Link>
    </nav>
  );
}
