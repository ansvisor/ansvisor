'use client';

import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'next-intl';
import { ChevronDown, ChevronUp, HelpCircle } from 'lucide-react';
import { TableHead } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import type { AllPromptsSortKey, SortDir } from './prompt-sort';

/** Room on both sides of a centered label for what hangs off it. */
const CENTERED_HEAD = 'px-5 text-center';
const BESIDE_LABEL = 'absolute inset-y-0 flex items-center';

// ─── Info Tooltip ─────────────────────────────────────────────────────────────

/**
 * A (?) with its hint on hover or focus. In a column header (`inHeader`) the
 * (?) shows only while the header is hovered or focused, on a device that can
 * hover, so the header row reads calmer; its place is kept, nothing moves
 * (owner, 22 Dec 2026). A touch screen keeps it in sight.
 */
export function InfoTip({ content, inHeader = false }: { content: string; inHeader?: boolean }) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const ref = useRef<HTMLSpanElement>(null);

  function show() {
    const r = ref.current?.getBoundingClientRect();
    if (r) setPos({ x: r.left + r.width / 2, y: r.bottom + 6 });
  }

  return (
    <>
      <span
        ref={ref}
        onMouseEnter={show}
        onMouseLeave={() => setPos(null)}
        onFocus={show}
        onBlur={() => setPos(null)}
        tabIndex={0}
        role="img"
        aria-label={content}
        data-header-hint={inHeader || undefined}
        className={cn(
          'inline-flex items-center cursor-help rounded-full focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
          inHeader &&
            'transition-opacity [@media(hover:hover)]:opacity-0 group-hover/head:opacity-100 group-focus-within/head:opacity-100',
        )}
      >
        <HelpCircle className="h-3 w-3 text-muted-foreground/60 hover:text-muted-foreground transition-colors" />
      </span>
      {pos &&
        createPortal(
          <div
            style={{ left: pos.x, top: pos.y, transform: 'translateX(-50%)' }}
            className="pointer-events-none fixed z-[9999] w-64 rounded-md border bg-popover px-3 py-2 text-xs whitespace-pre-line text-popover-foreground shadow-md"
          >
            {content}
          </div>,
          document.body,
        )}
    </>
  );
}

/**
 * A column's label with its hint. `centered` puts the label itself on the
 * column's center line, over values centered in their cells: the (?) hangs
 * off the label's end instead of taking room beside it, inside the cell's
 * padding, so it never reaches the next heading (owner, 28 Dec 2026).
 */
export function ColHead({
  children,
  tooltip,
  centered = false,
  className,
}: {
  children: React.ReactNode;
  tooltip: string;
  centered?: boolean;
  className?: string;
}) {
  return (
    <TableHead className={cn('group/head', centered && CENTERED_HEAD, className)}>
      <span className={cn('inline-flex items-center', centered ? 'relative' : 'gap-1')}>
        {children}
        {centered ? (
          <span className={cn(BESIDE_LABEL, 'start-full ms-1')}>
            <InfoTip content={tooltip} inHeader />
          </span>
        ) : (
          <InfoTip content={tooltip} inHeader />
        )}
      </span>
    </TableHead>
  );
}

// ─── Sortable column header (All Prompts) ─────────────────────────────────────

/**
 * Clickable header that toggles asc⇄desc for its column and marks the active
 * sort with a chevron. The InfoTip lives outside the button so hovering /
 * clicking the help icon doesn't trigger a sort. `centered` as in ColHead, with
 * the chevron on the label's start side: sorting moves nothing.
 */
export function SortableHead({
  children,
  tooltip,
  centered = false,
  className,
  sortKey,
  activeSort,
  dir,
  onSort,
}: {
  children: React.ReactNode;
  tooltip: string;
  centered?: boolean;
  className?: string;
  sortKey: AllPromptsSortKey;
  activeSort: AllPromptsSortKey | null;
  dir: SortDir;
  onSort: (key: AllPromptsSortKey) => void;
}) {
  const t = useTranslations('prompts.table');
  const active = activeSort === sortKey;
  const Chevron = dir === 'asc' ? ChevronUp : ChevronDown;
  const chevron = <Chevron className="h-3.5 w-3.5" />;
  return (
    <TableHead
      className={cn('group/head', centered && CENTERED_HEAD, className)}
      aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      <span className={cn('inline-flex items-center', centered ? 'relative' : 'gap-1')}>
        <button
          type="button"
          onClick={() => onSort(sortKey)}
          aria-label={t('sortBy', { column: typeof children === 'string' ? children : sortKey })}
          className={cn(
            'inline-flex items-center gap-1 transition-colors hover:text-foreground',
            active ? 'text-foreground' : 'text-muted-foreground',
          )}
        >
          {children}
          {active &&
            (centered ? (
              <span className={cn(BESIDE_LABEL, 'end-full me-1')}>{chevron}</span>
            ) : (
              chevron
            ))}
        </button>
        {centered ? (
          <span className={cn(BESIDE_LABEL, 'start-full ms-1')}>
            <InfoTip content={tooltip} inHeader />
          </span>
        ) : (
          <InfoTip content={tooltip} inHeader />
        )}
      </span>
    </TableHead>
  );
}
