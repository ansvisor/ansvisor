import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * "Your next goal", the same everywhere it shows (the owner's mockup, idea
 * 4, 5 Dec 2026): a dark ink card in both themes, with a warm light in its
 * top corner, a gold dot before the eyebrow and one shining button
 * (`goalMainButton`). The card is a dark-theme scope (`dark`), so what sits
 * in it (text, buttons, borders, gains in green) takes the dark theme's
 * colours with no changes of its own. Gold never colours a number.
 */
export function GoalCard({ className, ...props }: ComponentProps<'section'>) {
  return (
    <section
      data-goal-card=""
      className={cn(
        'dark glow-corner rounded-xl border border-[#33302a] bg-[#1c1a17] [html.dark_&]:bg-card p-4 text-foreground sm:p-5',
        className,
      )}
      {...props}
    />
  );
}

/** The card's eyebrow: the gold dot, then the words in gold. */
export function GoalEyebrow({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <p
      className={cn(
        'flex items-center gap-2 text-xs font-semibold tracking-wide text-gold',
        className,
      )}
    >
      <span
        aria-hidden
        className="size-[7px] shrink-0 rounded-full bg-gold shadow-[0_0_10px_rgb(227_182_106/80%)]"
      />
      {children}
    </p>
  );
}

/** The card's one main button (the default variant, cream on ink there): the landing's band of light. */
export const goalMainButton = 'glow-shine';
