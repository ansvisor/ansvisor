'use client';

import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * The rows Today and the Playbook list their work in, inside the Actions
 * card: a titled group, and one compact row for a draft waiting, an action
 * or a playbook step. A row says what to do, why in a line, how far it is,
 * and has one main button; its parts wrap under each other where the card
 * is narrow (the menu and Chat's panel open).
 */

/** A titled group of rows, with a quiet note at the title's end. */
export function ActionGroup({
  part,
  title,
  aside,
  id,
  children,
}: {
  part: string;
  title: ReactNode;
  aside?: ReactNode;
  id?: string;
  children: ReactNode;
}) {
  const titleId = `today-${part}-title`;
  return (
    <section
      id={id}
      aria-labelledby={titleId}
      data-today-part={part}
      className="scroll-mt-24 space-y-2"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-0.5">
        <h3 id={titleId} className="text-[13px] font-semibold text-muted-foreground">
          {title}
        </h3>
        {aside && <div className="text-xs text-muted-foreground">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

/** The small square at a row's start: a score, a step's number, a count or an icon. */
export function RowBadge({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span
      className={cn(
        'inline-flex h-7 min-w-8 shrink-0 items-center justify-center rounded-md border bg-muted/50 px-1.5 text-xs font-semibold tabular-nums',
        className,
      )}
      {...props}
    />
  );
}

/** A short word after a row's title: where it came from, who does it. */
export function RowTag({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center rounded-full border px-1.5 text-[11px] font-medium text-muted-foreground',
        className,
      )}
      {...props}
    />
  );
}

/** A row's quiet second choice: Skip for now, Let the agent do it. */
export const ROW_LINK =
  'text-[13px] text-muted-foreground underline underline-offset-2 hover:text-foreground disabled:opacity-50';

export function ActionRow({
  badge,
  title,
  tags,
  why,
  meta,
  buttons,
  children,
  className,
  ...props
}: {
  badge: ReactNode;
  title: ReactNode;
  tags?: ReactNode;
  /** Why it matters, in a line or two. */
  why?: ReactNode;
  /** How far it is: "2 of 8 steps done". */
  meta?: ReactNode;
  buttons?: ReactNode;
  /** What the row unfolds, under it. */
  children?: ReactNode;
} & Omit<ComponentProps<'li'>, 'title'>) {
  return (
    <li className={cn('scroll-mt-24 rounded-lg border', className)} {...props}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
        {badge}
        <div className="min-w-0 flex-[999_1_14rem] space-y-0.5">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium wrap-break-word">
            {title}
            {tags}
          </p>
          {why && <p className="line-clamp-2 text-[13px] text-muted-foreground">{why}</p>}
        </div>
        {meta && (
          <div className="shrink-0 text-[13px] text-muted-foreground sm:w-36" data-row-meta>
            {meta}
          </div>
        )}
        {buttons && (
          <div className="ms-auto flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
            {buttons}
          </div>
        )}
      </div>
      {children}
    </li>
  );
}
