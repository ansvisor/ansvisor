'use client';

import { cloneElement, isValidElement, useId, type ReactNode } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

/**
 * A page header's secondary action as an icon button, named in a tooltip on
 * hover (the redesign: secondary actions are icons, the main one keeps a
 * short word). The trigger is a span, so a disabled button still says what it
 * is. The button inside keeps its own aria-label for screen readers.
 *
 * `reason`, passed only while the button is disabled for it, says why: under
 * the name in the tooltip, and to screen readers as the button's description.
 * The span then takes the focus a disabled button can't, so the keyboard
 * reaches the reason too (as DisabledReason does for word buttons).
 */
export function HeaderIconAction({
  label,
  reason,
  children,
}: {
  label: string;
  reason?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  const shown = reason !== undefined && reason !== null && reason !== false && reason !== '';
  const control =
    shown && isValidElement<{ 'aria-describedby'?: string }>(children)
      ? cloneElement(children, {
          'aria-describedby': [children.props['aria-describedby'], id].filter(Boolean).join(' '),
        })
      : children;
  return (
    <Tooltip>
      <TooltipTrigger
        delay={150}
        closeDelay={0}
        render={
          <span
            data-slot="header-icon-action"
            data-reason={shown || undefined}
            tabIndex={shown ? 0 : undefined}
            className={cn(
              'inline-flex',
              shown &&
                'cursor-not-allowed rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
            )}
          />
        }
      >
        {control}
        {shown && (
          <span id={id} className="sr-only">
            {reason}
          </span>
        )}
      </TooltipTrigger>
      <TooltipContent side="bottom">
        {shown ? (
          <>
            <span className="block font-medium">{label}</span>
            <span className="block text-muted-foreground">{reason}</span>
          </>
        ) : (
          label
        )}
      </TooltipContent>
    </Tooltip>
  );
}
