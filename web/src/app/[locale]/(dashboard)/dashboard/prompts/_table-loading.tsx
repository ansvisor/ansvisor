import { Skeleton } from '@/components/ui/skeleton';

/** Enough rows to fill a laptop's screen, so the page keeps its height as the prompts come. */
const ROWS = 10;
/** The text bars' widths, taking turns so the rows don't read as one block. */
const WIDTHS = ['w-4/5', 'w-3/5', 'w-11/12', 'w-2/3', 'w-3/4'];
const FILTERS = ['w-28', 'w-32', 'w-28', 'w-20'];

/**
 * The Tracked Prompts card while its prompts load: the filters, the count and
 * the rows (or the Board's columns) in their places, rather than a spinner in
 * a short card, which read as a stuck page (owner, 26 Dec 2026).
 */
export function PromptsTableLoading({ board, label }: { board: boolean; label: string }) {
  return (
    <div role="status" data-table-loading className="overflow-hidden">
      <span className="sr-only">{label}</span>
      <div aria-hidden>
        <div className="space-y-3 px-4 pb-4 sm:px-6">
          <div className="flex flex-wrap gap-2">
            {FILTERS.map((width, i) => (
              <Skeleton key={i} className={`h-8 ${width}`} />
            ))}
          </div>
          <Skeleton className="h-4 w-44" />
        </div>
        {board ? (
          <div className="grid grid-cols-2 gap-3 px-4 pb-6 sm:px-6 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, column) => (
              <div key={column} className="space-y-3">
                <Skeleton className="h-4 w-24" />
                {Array.from({ length: 4 }, (_, card) => (
                  <Skeleton key={card} className="h-20 w-full" />
                ))}
              </div>
            ))}
          </div>
        ) : (
          <div className="border-t">
            {Array.from({ length: ROWS }, (_, row) => (
              <div key={row} className="flex h-16 items-center gap-6 border-b px-6 last:border-b-0">
                <Skeleton className="h-4 w-4 shrink-0" />
                <div className="min-w-0 flex-[3] space-y-2">
                  <Skeleton className={`h-3.5 ${WIDTHS[row % WIDTHS.length]}`} />
                  {row % 2 === 1 && <Skeleton className="h-3.5 w-2/5" />}
                </div>
                <Skeleton className="h-3.5 flex-1" />
                <Skeleton className="hidden h-5 w-14 shrink-0 rounded-full md:block" />
                <Skeleton className="hidden h-4 w-16 shrink-0 lg:block" />
                <Skeleton className="hidden h-3.5 w-10 shrink-0 lg:block" />
                <Skeleton className="hidden h-3.5 w-10 shrink-0 xl:block" />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
