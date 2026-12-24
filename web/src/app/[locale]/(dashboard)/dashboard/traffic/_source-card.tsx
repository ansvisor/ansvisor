'use client';

import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export type Tone = 'on' | 'sync' | 'off';

const DOT: Record<Tone, string> = {
  on: 'bg-emerald-500',
  sync: 'bg-amber-500',
  // Not connected: an empty ring, so it reads as missing rather than grey.
  off: 'bg-card ring-[1.5px] ring-muted-foreground/50 ring-inset',
};

/**
 * One source: its icon in a tile with the status dot on its corner (or the
 * dot alone without an icon), the title, a sub-line, and its button.
 */
export function SourceCard({
  tone,
  title,
  line,
  action,
  icon: Icon,
}: {
  tone: Tone;
  title: string;
  line: string;
  action?: ReactNode;
  icon?: LucideIcon;
}) {
  return (
    <div className="flex min-w-0 items-start gap-3 bg-card px-4 py-3">
      {Icon ? (
        <span
          data-slot="source-icon"
          className="relative flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground/70"
          aria-hidden
        >
          <Icon className="size-4" />
          <span
            data-tone={tone}
            className={cn(
              'absolute -end-0.5 -top-0.5 size-2.5 rounded-full ring-2 ring-card',
              tone === 'off' ? 'border-[1.5px] border-muted-foreground/50 bg-card' : DOT[tone],
            )}
          />
        </span>
      ) : (
        <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', DOT[tone])} aria-hidden />
      )}
      <div className="min-w-0 flex-1">
        {/* The whole name, wrapped between words: "Google Search Cons…" on a
            page narrowed by the sidebar and Chat (owner, 24 Dec 2026). */}
        <p
          data-slot="source-card-title"
          className="break-words text-[13px] font-semibold"
          title={title}
        >
          {title}
        </p>
        <p className="line-clamp-2 text-xs text-muted-foreground">{line}</p>
      </div>
      {action && <div className="shrink-0 self-center">{action}</div>}
    </div>
  );
}
