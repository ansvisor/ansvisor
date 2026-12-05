import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * "Your next goal", the same everywhere it shows (the owner's mockup, idea
 * 4, 5 Dec 2026): a dark ink card in both themes, with a warm light in its
 * top corner, a gold dot before the eyebrow and one shining button. Gains
 * inside it stay green; gold never colours a number.
 */
export function GoalCard({ className, ...props }: ComponentProps<'section'>) {
  return (
    <section
      data-goal-card=""
      className={cn(
        'glow-corner rounded-xl border border-[#33302a] bg-[#1c1a17] p-4 text-[#f4f1ea] [--gold-glow:rgb(242_214_168/22%)] sm:p-5',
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

/** Quiet text on the ink card, in place of `text-muted-foreground`. */
export const goalMuted = 'text-[#f4f1ea]/70';

/** A gain on the ink card: green, a shade lighter so it reads on ink. */
export const goalGain = 'text-green-400';

/** The card's one main button: cream on ink, with the landing's band of light. */
export const goalMainButton =
  'glow-shine border-transparent bg-[#f4f1ea] text-[#1c1a17] hover:bg-[#f4f1ea]/90';

/** The card's other buttons: an outline on ink. */
export const goalButton =
  'border-[#3a362f] bg-transparent text-[#f4f1ea] hover:bg-white/10 hover:text-[#f4f1ea] dark:border-[#3a362f] dark:bg-transparent dark:hover:bg-white/10';
