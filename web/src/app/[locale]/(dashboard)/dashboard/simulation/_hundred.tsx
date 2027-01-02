import { User } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Of every 100 agents, who chose the brand: one figure each. `gained` are the
 * ones a change adds. The numbers beside it say the same.
 */
export function HundredAgents({ share, after = share }: { share: number; after?: number }) {
  const was = Math.round(share);
  const now = Math.round(after);
  return (
    <span
      aria-hidden
      data-slot="hundred-agents"
      className="grid w-full max-w-2xl grid-cols-20 gap-x-1 gap-y-1.5"
    >
      {Array.from({ length: 100 }, (_, i) => {
        const state = i < Math.min(was, now) ? 'kept' : i < now ? 'gained' : 'rest';
        return (
          <User
            key={i}
            data-agent={state}
            strokeWidth={2.5}
            className={cn(
              'h-auto w-full transition-colors duration-300 motion-reduce:transition-none',
              state === 'kept' && 'fill-current text-emerald-600 dark:text-emerald-500',
              state === 'gained' && 'fill-current text-gold',
              state === 'rest' && 'text-muted-foreground/35',
            )}
          />
        );
      })}
    </span>
  );
}
