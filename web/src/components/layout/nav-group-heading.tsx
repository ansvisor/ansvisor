'use client';

import { useRef } from 'react';
import { useTranslations } from 'next-intl';
import { Info } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { NAV_GROUP_TITLE } from './nav-item-classes';

/** The words' box: its text as large as a tooltip's, with less room around it. */
const HINT_BOX = 'rounded-md px-2 py-0.5 text-xs whitespace-nowrap';

/**
 * A menu group's title with a small (i) that says what the group helps a team
 * do (the owner, 30 Dec 2026; never a line under the title). The words open in
 * a small box as the pointer comes over it, and with a tap or a press: a
 * tooltip would close on a press and never open on a phone.
 */
export function NavGroupHeading({
  group,
  label,
  hint,
  still = false,
  className,
}: {
  /** The group's untranslated title, as dashboardNav names it. */
  group: string;
  label: string;
  hint: string | null;
  /** A picture of the menu: the icon alone, nothing to open. */
  still?: boolean;
  className?: string;
}) {
  const t = useTranslations('nav');
  const row = useRef<HTMLDivElement>(null);
  // From the title's start, in the gap above it: within the menu's width in
  // every language, where beside the (i) the longer ones ran out of it.
  const place = { side: 'top', align: 'start', sideOffset: 1, anchor: row } as const;
  return (
    <div className={cn('mb-1.5', className)}>
      <div ref={row} className="flex items-center gap-1.5">
        <span data-nav-group={group} className={cn('min-w-0', NAV_GROUP_TITLE)}>
          {label}
        </span>
        {hint && !still && (
          <Popover>
            <PopoverTrigger
              openOnHover
              delay={0}
              closeDelay={80}
              aria-label={t('aboutGroup', { name: label })}
              data-action="menu.aboutGroup"
              // Room around the small icon, so neither mouse nor finger misses it;
              // the margin gives it back, so nothing moves.
              className="-m-2 shrink-0 rounded-sm p-2 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Info className="size-3" aria-hidden />
            </PopoverTrigger>
            <PopoverContent {...place} data-nav-group-hint={group} className={HINT_BOX}>
              {hint}
            </PopoverContent>
          </Popover>
        )}
        {hint && still && <Info className="size-3 shrink-0 text-muted-foreground" aria-hidden />}
      </div>
    </div>
  );
}
