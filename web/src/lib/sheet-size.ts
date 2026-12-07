/**
 * Size buttons on the app's big side panels (See positions, an action, a
 * content opportunity): the Chat panel's Compact · Wide · Full screen group
 * on sheets. Compact is the width each panel has always had; Wide and Full
 * screen only make it wider, so every field stays as it is. Each panel
 * remembers its own size in this browser. No React here.
 */
import { nextPanelSize, PANEL_SIZES, type PanelSize } from '@/lib/chat/panel';

export { nextPanelSize, PANEL_SIZES, type PanelSize };

export const SHEET_PANELS = ['positions', 'action', 'opportunity'] as const;
export type SheetPanel = (typeof SHEET_PANELS)[number];

/** Wide, in px: wider than compact and, on a 1440px window, narrower than Full screen (1200px). */
export const SHEET_WIDE_PX: Record<SheetPanel, number> = {
  positions: 1040,
  action: 960,
  opportunity: 1040,
};

/** Full screen leaves the app sidebar, as Chat's panel does. */
export const SHEET_FULL_WIDTH = 'calc(100vw - 240px)';

/** Below this viewport width a sheet is full width and has no size buttons (as Chat). */
export const SHEET_SIZES_MIN = 760;

export function sheetSizeKey(panel: SheetPanel): string {
  return `ansvisor.sheetSize.${panel}`;
}

/** A stored size, or compact for anything else. */
export function sheetSizeOf(value: unknown): PanelSize {
  return PANEL_SIZES.find((size) => size === value) ?? 'compact';
}

/** The sheet's width for a size; null for compact, which keeps the panel's own classes. */
export function sheetWidth(panel: SheetPanel, size: PanelSize): string | null {
  if (size === 'compact') return null;
  if (size === 'full') return SHEET_FULL_WIDTH;
  return `min(${SHEET_WIDE_PX[panel]}px, ${SHEET_FULL_WIDTH})`;
}
