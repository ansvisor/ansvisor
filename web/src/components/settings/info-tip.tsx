'use client';

import { useId, type ComponentProps, type ReactNode } from 'react';
import { Info } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

/** A text's sentences, each on its own line in a tooltip: "One. Two." → ["One.", "Two."]. */
export function sentencesOf(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=\S)/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** A tooltip's text, one sentence a line, so a long explanation reads fast. */
function TipLines({ text }: { text: string | string[] }) {
  const lines = (Array.isArray(text) ? text : [text]).flatMap(sentencesOf);
  return (
    <span className="block space-y-1">
      {lines.map((line, i) => (
        <span key={i} className="block">
          {line}
        </span>
      ))}
    </span>
  );
}

/**
 * An (i) beside a short line, its longer explanation shown on hover or focus
 * only (the redesign: short text first, the details on hover, sentence by
 * sentence). `label` names the button for screen readers; the explanation is
 * also its description (a hidden copy), so it is read without the tooltip.
 */
export function InfoTip({
  label,
  text,
  content,
  className,
}: {
  label: string;
  text: string | string[];
  /** Where the tooltip opens and how it looks, when not above the (i) as usual. */
  content?: Omit<ComponentProps<typeof TooltipContent>, 'children' | 'className'> & {
    className?: string;
  };
  className?: string;
}) {
  const id = useId();
  const description = (Array.isArray(text) ? text : [text]).join(' ');
  return (
    <>
      <Tooltip>
        <TooltipTrigger
          delay={150}
          closeDelay={0}
          render={
            <button
              type="button"
              aria-label={label}
              aria-describedby={id}
              data-slot="info-tip"
              className={cn(
                'inline-flex shrink-0 items-center justify-center rounded-sm align-middle text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                className,
              )}
            />
          }
        >
          <Info className="h-3.5 w-3.5" aria-hidden />
        </TooltipTrigger>
        <TooltipContent {...content} className={cn('max-w-72', content?.className)}>
          <TipLines text={text} />
        </TooltipContent>
      </Tooltip>
      <span id={id} hidden data-slot="info-tip-text">
        {description}
      </span>
    </>
  );
}

/**
 * A short item with its full wording on hover or focus: a dashed underline
 * says there is more (as on the pricing page). Nothing is dropped: the hint is
 * in the tooltip, and screen readers read it as the item's description.
 */
export function HoverDetail({
  hint,
  children,
  className,
}: {
  hint: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        delay={150}
        closeDelay={0}
        render={
          <span
            tabIndex={0}
            aria-description={hint}
            data-slot="hover-detail"
            className={cn(
              'cursor-help rounded-sm underline decoration-muted-foreground/60 decoration-dashed underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
              className,
            )}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent className="max-w-72">
        <TipLines text={hint} />
      </TooltipContent>
    </Tooltip>
  );
}
