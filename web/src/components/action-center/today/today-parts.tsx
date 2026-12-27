'use client';

import type { ReactNode } from 'react';
import { useFormatter } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/utils';

/** What Today's parts share: the frame a card under the list sits in, and how a score is written. */

/** A part of Today, named for screen readers by its title. */
export function TodaySection({
  part,
  title,
  link,
  aside,
  sub,
  dashed = false,
  children,
}: {
  part: string;
  title: ReactNode;
  link?: { href: string; label: string; onClick?: () => void };
  aside?: ReactNode;
  sub?: ReactNode;
  dashed?: boolean;
  children?: ReactNode;
}) {
  const titleId = `today-${part}-title`;
  return (
    <section
      aria-labelledby={titleId}
      data-today-part={part}
      className={cn('space-y-3 rounded-xl border p-5', dashed ? 'border-dashed' : 'bg-card')}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div className="min-w-0 space-y-1">
          <h2 id={titleId} className="text-base font-semibold">
            {title}
          </h2>
          {sub && <p className="text-sm text-muted-foreground">{sub}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {aside}
          {link && (
            <Link
              href={link.href}
              onClick={link.onClick}
              className="text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
              {link.label}
            </Link>
          )}
        </div>
      </div>
      {children}
    </section>
  );
}

/** A score as Today shows it: one decimal. */
export function useScore() {
  const format = useFormatter();
  return {
    score: (value: number) =>
      format.number(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
    change: (value: number) =>
      format.number(value, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
        signDisplay: 'exceptZero',
      }),
  };
}

/** Green up, orange down, muted for none. */
export function changeTone(change: number): string {
  if (change > 0) return 'text-emerald-600 dark:text-emerald-400';
  if (change < 0) return 'text-orange-700 dark:text-orange-300';
  return 'text-muted-foreground';
}
