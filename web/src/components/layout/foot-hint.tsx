'use client';

import type { ReactElement } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

/**
 * The two words over an icon-only button in the sidebar's bottom row (theme,
 * edit, pin), on hover or keyboard focus. Drawn over the page, so nothing in
 * the row moves; the button keeps its own, longer name for screen readers.
 */
export function FootHint({ text, children }: { text: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger delay={200} render={children} />
      <TooltipContent className="whitespace-nowrap">{text}</TooltipContent>
    </Tooltip>
  );
}
