import type { ReactNode } from 'react';
import { GOLD_SELECTED } from '@/components/ui/selected';
import { cn } from '@/lib/utils';

/** One of a few choices, as a button that stays pressed. */
export function Choice({
  on,
  onClick,
  disabled,
  className,
  children,
}: {
  on: boolean;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-start text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-default disabled:opacity-60',
        on ? cn('border-transparent', GOLD_SELECTED) : !disabled && 'hover:bg-muted',
        className,
      )}
    >
      {children}
    </button>
  );
}
