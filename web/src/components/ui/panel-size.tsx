'use client';

import { useCallback, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { useTranslations } from 'next-intl';
import {
  PANEL_SIZES,
  nextPanelSize,
  sheetSizeKey,
  SHEET_SIZES_MIN,
  sheetSizeOf,
  sheetWidth,
  type PanelSize,
  type SheetPanel,
} from '@/lib/sheet-size';
import { cn } from '@/lib/utils';

/** The size group's icons (Chat panel mockup `.szg`): the panel's share of a window. */
export function PanelSizeIcon({ size }: { size: PanelSize }) {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden
      className="size-4 fill-none stroke-current"
      strokeWidth={1.4}
    >
      <rect
        x="1.5"
        y="2.5"
        width="13"
        height="11"
        rx="2"
        fill={size === 'full' ? 'currentColor' : 'none'}
      />
      {size === 'compact' && <rect x="10.5" y="2.5" width="4" height="11" fill="currentColor" />}
      {size === 'wide' && <rect x="7.5" y="2.5" width="7" height="11" fill="currentColor" />}
    </svg>
  );
}

function readSize(panel: SheetPanel): PanelSize {
  if (typeof window === 'undefined') return 'compact';
  try {
    return sheetSizeOf(window.localStorage.getItem(sheetSizeKey(panel)));
  } catch {
    return 'compact';
  }
}

const SIZES_QUERY = `(min-width: ${SHEET_SIZES_MIN}px)`;

/** No matchMedia (an old browser, a test page): the window counts as narrow. */
const sizesQuery = () =>
  typeof window.matchMedia === 'function' ? window.matchMedia(SIZES_QUERY) : null;

function watchSizesShown(onChange: () => void) {
  const query = sizesQuery();
  if (!query) return () => {};
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

/** Whether the window is wide enough for the size buttons (and a size other than full width). */
export function useSheetSizesShown(): boolean {
  return useSyncExternalStore(
    watchSizesShown,
    () => sizesQuery()?.matches ?? false,
    () => false,
  );
}

/**
 * A side panel's size, remembered per panel in this browser. `className` and
 * `style` go on its SheetContent: from 760px wide they set Wide or Full
 * screen's width over the panel's own (compact) classes; narrower, a sheet
 * stays full width as before.
 */
export function useSheetSize(panel: SheetPanel) {
  const [size, setSize] = useState<PanelSize>(() => readSize(panel));
  const before = useRef<Exclude<PanelSize, 'full'>>(size === 'full' ? 'compact' : size);
  const resize = useCallback(
    (clicked: PanelSize) => {
      const next = nextPanelSize(size, clicked, before.current);
      if (next !== 'full') before.current = next;
      setSize(next);
      try {
        window.localStorage.setItem(sheetSizeKey(panel), next);
      } catch {
        // Private mode: the size holds until the page reloads.
      }
    },
    [panel, size],
  );
  const width = sheetWidth(panel, size);
  return {
    size,
    resize,
    className: width
      ? // Important: a sheet's own `data-[side=right]:sm:max-w-*` comes later in
        // the stylesheet and would otherwise keep it at its compact width.
        'min-[760px]:data-[side=right]:w-(--sheet-width)! min-[760px]:data-[side=right]:max-w-none!'
      : undefined,
    style: width ? ({ '--sheet-width': width } as CSSProperties) : undefined,
  };
}

/**
 * Compact · Wide · Full screen, next to a sheet's close button (top end).
 * Full screen again goes back to the size before, as in Chat's panel.
 */
export function PanelSizeButtons({
  size,
  onResize,
  className,
}: {
  size: PanelSize;
  onResize: (size: PanelSize) => void;
  className?: string;
}) {
  const t = useTranslations('panelSize');
  return (
    <div
      role="group"
      aria-label={t('group')}
      className={cn(
        'absolute end-12 top-3 z-10 hidden items-center rounded-lg border bg-card p-0.5 min-[760px]:flex',
        className,
      )}
    >
      {PANEL_SIZES.map((option) => (
        <button
          key={option}
          type="button"
          data-action="sheet.size"
          data-psize={option}
          aria-label={t(option)}
          title={t(option)}
          aria-pressed={size === option}
          onClick={() => onResize(option)}
          className={cn(
            'flex size-6 items-center justify-center rounded-md text-muted-foreground hover:text-foreground',
            size === option && 'bg-muted text-foreground',
          )}
        >
          <PanelSizeIcon size={option} />
        </button>
      ))}
    </div>
  );
}
