'use client';

import { useTranslations } from 'next-intl';
import { Info } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { InfoTip } from '@/components/settings/info-tip';
import { cn } from '@/lib/utils';
import { NAV_GROUP_TITLE } from './nav-item-classes';

/**
 * A menu group's title with a small (i) that says what the group helps a team
 * do (the owner, 30 Dec 2026; never a line under the title). With a mouse or
 * the keyboard it is a tooltip beside the menu, so it covers no item
 * (`hover`); the phone's menu has no hover, so a tap opens the same words in a
 * small box (`tap`); a picture of the menu shows the icon alone (`still`).
 */
export function NavGroupHeading({
  group,
  label,
  hint,
  mode = 'hover',
  className,
}: {
  /** The group's untranslated title, as dashboardNav names it. */
  group: string;
  label: string;
  hint: string | null;
  mode?: 'hover' | 'tap' | 'still';
  className?: string;
}) {
  const t = useTranslations('nav');
  const about = t('aboutGroup', { name: label });
  return (
    <div className={cn('mb-1.5', className)}>
      <div className="flex items-center gap-1.5">
        <span data-nav-group={group} className={cn('min-w-0', NAV_GROUP_TITLE)}>
          {label}
        </span>
        {hint && mode === 'hover' && (
          <InfoTip label={about} text={hint} side="right" className="[&_svg]:size-3" />
        )}
        {hint && mode === 'tap' && (
          <Popover>
            <PopoverTrigger
              aria-label={about}
              data-action="menu.aboutGroup"
              // Room for a finger around the small icon, with nothing moved by it.
              className="-m-2 shrink-0 rounded-sm p-2 text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Info className="size-3.5" aria-hidden />
            </PopoverTrigger>
            <PopoverContent
              side="right"
              align="center"
              sideOffset={0}
              data-nav-group-hint={group}
              className="rounded-md px-2.5 py-1.5 text-xs"
            >
              {hint}
            </PopoverContent>
          </Popover>
        )}
        {hint && mode === 'still' && (
          <Info className="size-3 shrink-0 text-muted-foreground" aria-hidden />
        )}
      </div>
    </div>
  );
}
