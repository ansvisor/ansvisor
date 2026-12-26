import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

/** The first column's widths, taking turns so the rows don't read as one block. */
const WIDTHS = ['w-3/5', 'w-2/5', 'w-4/5', 'w-1/2', 'w-2/3'];

/**
 * A list or table while it loads: its rows in their places, so the card keeps
 * its height, rather than a lone spinner that reads as a stuck page.
 */
export function RowsLoading({
  label,
  rows = 8,
  toolbar = false,
  className,
}: {
  /** What a screen reader hears. */
  label: string;
  rows?: number;
  /** The buttons or filters above the rows. */
  toolbar?: boolean;
  className?: string;
}) {
  return (
    <div role="status" data-slot="rows-loading" className={className}>
      <span className="sr-only">{label}</span>
      <div aria-hidden>
        {toolbar && (
          <div className="flex flex-wrap gap-2 pb-4">
            <Skeleton className="h-8 w-44" />
            <Skeleton className="h-8 w-28" />
          </div>
        )}
        {Array.from({ length: rows }, (_, row) => (
          <div
            key={row}
            className={cn('flex h-12 items-center gap-6 px-2', row < rows - 1 && 'border-b')}
          >
            <div className="min-w-0 flex-[3]">
              <Skeleton className={cn('h-3.5', WIDTHS[row % WIDTHS.length])} />
            </div>
            <Skeleton className="h-3.5 flex-1" />
            <Skeleton className="hidden h-3.5 w-14 shrink-0 md:block" />
            <Skeleton className="hidden h-3.5 w-14 shrink-0 lg:block" />
          </div>
        ))}
      </div>
    </div>
  );
}
