'use client';

import { Sparkles } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';

const WIDTHS = ['w-2/5', 'w-3/5', 'w-1/3', 'w-1/2', 'w-2/5'];

/**
 * While setup's AI suggestions load (topics, competitors): the line saying
 * what Ansvisor is doing, over grey rows shaped like the list on its way,
 * so the list fills the same place and nothing jumps when it comes.
 */
export function SuggestionSkeleton({ message, rows = 5 }: { message: string; rows?: number }) {
  return (
    <div data-slot="suggestion-skeleton" aria-busy="true" className="space-y-2">
      <p role="status" className="flex items-center gap-2 pb-1 text-sm text-muted-foreground">
        <Sparkles className="size-4 shrink-0 animate-pulse" aria-hidden />
        <span key={message} className="animate-in fade-in duration-500">
          {message}
        </span>
      </p>
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          aria-hidden
          className="flex w-full items-center gap-3 rounded-lg border px-4 py-3"
        >
          <Skeleton className="size-5 shrink-0 rounded" />
          <Skeleton className={`h-3.5 ${WIDTHS[i % WIDTHS.length]}`} />
        </div>
      ))}
    </div>
  );
}
