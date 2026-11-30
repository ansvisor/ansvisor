'use client';

import type { ReactNode } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

/**
 * A page header's secondary action as an icon button, named in a tooltip on
 * hover (the redesign: secondary actions are icons, the main one keeps a
 * short word). The trigger is a span, so a disabled button still says what it
 * is. The button inside keeps its own aria-label for screen readers.
 */
export function HeaderIconAction({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger delay={150} closeDelay={0} render={<span className="inline-flex" />}>
        {children}
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}
