import type { ReactNode } from 'react';

/** How many are picked, with what changes them all at once: always in the same place. */
export function PickedBar({
  text,
  note,
  children,
}: {
  text: string;
  note?: string | null;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg bg-muted px-3 py-2">
      <p className="min-w-0 flex-[1_1_12rem]" aria-live="polite">
        <span className="font-medium">{text}</span>
        {note && <span className="block text-[13px] text-muted-foreground">{note}</span>}
      </p>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}
