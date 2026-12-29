'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { EyeOff, GripVertical } from 'lucide-react';
import { useMenuLayout } from '@/components/providers/menu-layout-provider';
import { hideRow, moveRow, orderRows } from '@/lib/menu-layout';
import { cn } from '@/lib/utils';

const TOOL =
  'flex h-6 w-5 items-center justify-center rounded text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50';

/** The rows of the group on screen, top to bottom. */
const rowsShown = (group: string) =>
  [...document.querySelectorAll<HTMLElement>('[data-menu-row]')].filter(
    (el) => el.dataset.menuGroup === group,
  );

/**
 * A row of the sidebar with its two controls, shown while the pointer or the
 * keyboard is on it: the grip moves it within its group (dragged, or with the
 * arrow keys), the eye takes it off the person's own menu. They lie over the
 * row's end, so nothing moves as they come. With a `heading` it is a titled
 * group: the controls are the heading's, and move or hide all under it.
 */
export function MenuRow({
  id,
  group,
  rows,
  label,
  chevron = false,
  off = false,
  heading,
  children,
}: {
  id: string;
  group: string;
  /** Every row of the group in the menu's own order, hidden ones too. */
  rows: readonly string[];
  label: string;
  /** The row ends with its chevron: the controls stand before it. */
  chevron?: boolean;
  /** Icons alone: no controls. */
  off?: boolean;
  heading?: ReactNode;
  children: ReactNode;
}) {
  const t = useTranslations('nav.arrange');
  const { layout, change } = useMenuLayout();
  const grip = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  const stop = useRef<(() => void) | null>(null);
  // A row that moved keeps the keyboard's focus on its grip.
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    grip.current?.focus();
  }, [layout]);
  useEffect(() => () => stop.current?.(), []);

  const moveTo = (to: string | undefined) => {
    if (to) change(moveRow(layout, group, rows, id, to), t('moved', { label }));
  };

  /** While dragged, a line shows where it will stand; it moves once let go. */
  const drag = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const own = grip.current?.closest<HTMLElement>('[data-menu-row]');
    if (!own) return;
    own.dataset.dragging = '';
    let over: HTMLElement | null = null;
    const mark = (el: HTMLElement | null, edge = '') => {
      if (over && over !== el) delete over.dataset.drop;
      over = el;
      if (el) el.dataset.drop = edge;
    };
    const onMove = (at: PointerEvent) => {
      const shown = rowsShown(group);
      const from = shown.indexOf(own);
      const y = at.clientY;
      const middle = (el: HTMLElement) => {
        const box = el.getBoundingClientRect();
        return box.top + box.height / 2;
      };
      const above = shown.slice(0, from).find((el) => y < middle(el));
      const below = shown.slice(from + 1).findLast((el) => y > middle(el));
      if (above) mark(above, 'before');
      else if (below) mark(below, 'after');
      else mark(null);
    };
    const end = (keep: boolean) => {
      const to = over?.dataset.menuRow;
      stop.current?.();
      if (keep) moveTo(to);
    };
    const onUp = () => end(true);
    const onCancel = () => end(false);
    const onKey = (key: KeyboardEvent) => {
      if (key.key !== 'Escape') return;
      key.stopPropagation();
      end(false);
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onCancel);
    document.addEventListener('keydown', onKey, true);
    stop.current = () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onCancel);
      document.removeEventListener('keydown', onKey, true);
      mark(null);
      delete own.dataset.dragging;
      stop.current = null;
    };
  };

  const onArrow = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    e.stopPropagation();
    const shown = orderRows(rows, layout.order[group]).filter((row) =>
      rowsShown(group).some((el) => el.dataset.menuRow === row),
    );
    const to = shown[shown.indexOf(id) + (e.key === 'ArrowUp' ? -1 : 1)];
    if (!to) return;
    refocus.current = true;
    moveTo(to);
  };

  const tools = !off && (
    <span
      data-slot="menu-row-tools"
      className={cn(
        'absolute top-1/2 flex -translate-y-1/2 items-center rounded-md bg-sidebar-accent opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 [@media(hover:none)]:opacity-100',
        chevron ? 'end-7' : 'end-1',
      )}
    >
      <button
        ref={grip}
        type="button"
        data-action="menu.move"
        title={t('move')}
        aria-label={t('moveRow', { label })}
        onPointerDown={drag}
        onKeyDown={onArrow}
        className={cn(TOOL, 'cursor-grab touch-none active:cursor-grabbing')}
      >
        <GripVertical className="size-3.5" aria-hidden />
      </button>
      <button
        type="button"
        data-action="menu.hide"
        title={t('hide')}
        aria-label={t('hideRow', { label })}
        onClick={() => change(hideRow(layout, id), t('hiddenNow', { label }))}
        className={TOOL}
      >
        <EyeOff className="size-3.5" aria-hidden />
      </button>
    </span>
  );

  return (
    <div
      data-menu-row={id}
      data-menu-group={group}
      className={cn(
        'relative rounded-md data-[dragging]:opacity-60',
        !heading && 'group/row',
        'data-[drop]:before:absolute data-[drop]:before:inset-x-1 data-[drop]:before:z-10 data-[drop]:before:h-0.5 data-[drop]:before:rounded-full data-[drop]:before:bg-gold',
        'data-[drop=before]:before:-top-px data-[drop=after]:before:-bottom-px',
      )}
    >
      {heading && (
        <div className="group/row relative">
          {heading}
          {tools}
        </div>
      )}
      {children}
      {!heading && tools}
    </div>
  );
}
