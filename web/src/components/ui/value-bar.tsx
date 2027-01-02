import { cn } from '@/lib/utils';

/**
 * How large a row's number is beside the largest of its column: a thin gold
 * bar under the figure. The figure says the value, so the bar is decoration.
 */
export function ValueBar({
  value,
  max,
  className,
}: {
  value: number;
  max: number;
  className?: string;
}) {
  // A number above 0 always shows something.
  const share = max > 0 && value > 0 ? Math.min(100, Math.max(4, (value / max) * 100)) : 0;
  return (
    <span
      aria-hidden
      data-slot="value-bar"
      className={cn('block h-1 w-20 overflow-hidden rounded-full bg-muted', className)}
    >
      <span className="block h-full rounded-full bg-gold" style={{ width: `${share}%` }} />
    </span>
  );
}
