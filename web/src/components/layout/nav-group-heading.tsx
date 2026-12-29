'use client';

import { useRef } from 'react';
import { useTranslations } from 'next-intl';
import { Info } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { InfoTip } from '@/components/settings/info-tip';
import { cn } from '@/lib/utils';
import { NAV_GROUP_TITLE } from './nav-item-classes';

/** The words' box: as large as any tooltip's text, with less room around it. */
const HINT_BOX = 'rounded-md px-2 py-0.5 text-xs whitespace-nowrap';

/**
 * A menu group's title with a small (i) that says what the group helps a team
 * do (the owner, 30 Dec 2026; never a line under the title). With a mouse or
 * the keyboard it is a tooltip above the title (`hover`); the phone's menu has
 * no hover, so a tap opens the same words in a small box (`tap`); a picture of
 * the menu shows the icon alone (`still`).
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
  const row = useRef<HTMLDivElement>(null);
  // From the title's start, in the gap above it: within the menu's width in
  // every language, where beside the (i) the longer ones ran out of it.
  const place = { side: 'top', align: 'start', sideOffset: 1, anchor: row } as const;
  const about = t('aboutGroup', { name: label });
  return (
    <div className={cn('mb-1.5', className)}>
      <div ref={row} className="flex items-center gap-1.5">
        <span data-nav-group={group} className={cn('min-w-0', NAV_GROUP_TITLE)}>
          {label}
        </span>
        {hint && mode === 'hover' && (
          <InfoTip
            label={about}
            text={hint}
            content={{ ...place, className: HINT_BOX }}
            className="[&_svg]:size-3"
          />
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
            <PopoverContent {...place} data-nav-group-hint={group} className={HINT_BOX}>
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
