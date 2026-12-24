'use client';

import { cloneElement, useId, type ReactElement, type ReactNode } from 'react';

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

/**
 * Says why a control is disabled. A disabled Button takes no pointer events
 * (`disabled:pointer-events-none`), so its own `title` never shows: a
 * focusable span around it carries the reason as a tooltip on hover and
 * focus, and screen readers read it as the control's description.
 *
 * Pass `reason` only while the control is disabled for it. Without one the
 * span is `display: contents` (no box, no tab stop, no tooltip), so the
 * control looks and acts as it would alone. The span stays in the tree either
 * way, so the control isn't remounted when its reason comes and goes.
 */
export function DisabledReason({
  reason,
  children,
  className,
}: {
  reason?: ReactNode;
  children: ReactElement<{ 'aria-describedby'?: string }>;
  className?: string;
}) {
  const id = useId();
  const shown = reason !== undefined && reason !== null && reason !== false && reason !== '';
  const own = children.props['aria-describedby'];
  const describedBy = shown ? [own, id].filter(Boolean).join(' ') : own;
  return (
    <Tooltip disabled={!shown}>
      <TooltipTrigger
        delay={150}
        closeDelay={0}
        render={
          <span
            data-slot="disabled-reason"
            data-shown={shown || undefined}
            tabIndex={shown ? 0 : undefined}
            className={cn(
              shown
                ? 'inline-flex cursor-not-allowed rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50'
                : 'contents',
              shown && className,
            )}
          />
        }
      >
        {cloneElement(children, { 'aria-describedby': describedBy })}
        {shown && (
          <span id={id} className="sr-only">
            {reason}
          </span>
        )}
      </TooltipTrigger>
      {shown && <TooltipContent>{reason}</TooltipContent>}
    </Tooltip>
  );
}
