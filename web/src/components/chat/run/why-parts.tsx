'use client';

import type { ReactNode } from 'react';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/utils';

/** The Why card's shared parts (why-card.tsx, why-change.tsx). */

/** A platform's tracked answers. */
export const answersHref = (platform: string) =>
  `/dashboard/prompts?platform=${encodeURIComponent(platform)}`;

/** A titled part of the card. */
export function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-3.5 border-t pt-3">
      <h4 className="mb-2 text-xs font-normal text-muted-foreground">{title}</h4>
      {children}
    </div>
  );
}

const TONES = {
  worse: 'bg-red-600 dark:bg-red-400',
  better: 'bg-green-600 dark:bg-green-400',
  flat: 'bg-muted-foreground',
} as const;

/** A named value with its bar. */
export function Meter({
  label,
  value,
  max = 100,
  text,
  tone = 'flat',
  strong = false,
  href,
}: {
  label: string;
  /** Where its answers are. */
  href?: string;
  value: number;
  max?: number;
  text: string;
  tone?: keyof typeof TONES;
  strong?: boolean;
}) {
  return (
    <div className="mb-1.5 grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)_auto] items-center gap-2.5 last:mb-0">
      <span className={cn('truncate', strong && 'font-semibold')} title={label}>
        {href ? (
          <Link href={href} className="underline-offset-2 hover:underline">
            {label}
          </Link>
        ) : (
          label
        )}
      </span>
      <i aria-hidden="true" className="block h-2 overflow-hidden rounded-full bg-muted">
        <i
          className={cn('block h-full rounded-full', strong ? 'bg-foreground' : TONES[tone])}
          style={{ width: `${Math.min(100, Math.max(0, (100 * value) / max))}%` }}
        />
      </i>
      <span className="font-medium whitespace-nowrap tabular-nums">{text}</span>
    </div>
  );
}
