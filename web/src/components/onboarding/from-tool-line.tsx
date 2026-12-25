import type { ReactNode } from 'react';
import { Upload } from 'lucide-react';
import { cn } from '@/lib/utils';

/** One line for a person coming from another tool (#3842), on sign-up and on setup's Brand step. */
export function FromToolLine({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      data-slot="from-tool"
      className={cn('flex items-center gap-2.5 rounded-lg border px-4 py-2.5 text-sm', className)}
    >
      <Upload className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <p className="min-w-0 flex-1 text-muted-foreground">{children}</p>
    </div>
  );
}
