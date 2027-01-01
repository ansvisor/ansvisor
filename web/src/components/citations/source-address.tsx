'use client';

import { shownAddress } from '@/lib/citations/address';
import { cn } from '@/lib/utils';

/**
 * A cited page's own address under its title, opening the page in a new tab.
 * Cut to the room its row has; hovering shows it whole, and exports carry it
 * whole.
 */
export function SourceAddress({ url, className }: { url: string; className?: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer noopener"
      dir="ltr"
      title={url}
      data-source-address
      className={cn(
        'min-w-0 truncate rounded-sm text-[11px] text-muted-foreground outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50',
        className,
      )}
      onClick={(event) => event.stopPropagation()}
    >
      {shownAddress(url)}
    </a>
  );
}
