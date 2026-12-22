import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** What a badge's dot says. Gold marks what waits for you; red only what is urgent. */
export type DotTone = 'gold' | 'red' | 'amber' | 'green' | 'blue' | 'muted';

/** Each tone's dot, for a dot shown on its own (a board column's heading). */
export const DOT_CLASS: Record<DotTone, string> = {
  gold: 'bg-gold shadow-[0_0_6px_rgb(227_182_106/70%)]',
  red: 'bg-red-500',
  amber: 'bg-amber-500',
  green: 'bg-green-500',
  blue: 'bg-sky-500',
  muted: 'bg-muted-foreground/40',
};

/**
 * A quiet badge (the owner's mockup, idea 5, 5 Dec 2026): an outline pill in
 * the text colour, with a small dot that carries the meaning, instead of a
 * fill in a different colour for each value. A row of them stays calm, and
 * the one gold dot stands out.
 */
export function DotBadge({
  tone,
  className,
  children,
  ...props
}: ComponentProps<'span'> & { tone: DotTone }) {
  return (
    <span
      data-slot="dot-badge"
      data-tone={tone}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border bg-transparent px-2 py-0.5 text-xs font-medium whitespace-nowrap text-foreground',
        className,
      )}
      {...props}
    >
      <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', DOT_CLASS[tone])} />
      {children}
    </span>
  );
}
