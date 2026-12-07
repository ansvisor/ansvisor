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

/** Full screen beside the app sidebar, as Chat's panel. */
export const SHEET_FULL_WIDTH = 'calc(100vw - 240px)';

/**
 * Each panel's Wide and Full screen widths. Wide is wider than compact and, on
 * a 1440px window, narrower than Full screen.
 */
export const SHEET_WIDTHS: Record<SheetPanel, { wide: string; full: string }> = {
  positions: { wide: `min(1040px, ${SHEET_FULL_WIDTH})`, full: SHEET_FULL_WIDTH },
  action: { wide: `min(960px, ${SHEET_FULL_WIDTH})`, full: SHEET_FULL_WIDTH },
  // An opportunity's compact is already 896px (max-w-4xl), so beside the
  // sidebar the three sizes were barely apart: Full screen covers the whole
  // window, and Wide sits halfway between compact and it (1168px at 1440px).
  opportunity: { wide: 'calc((min(896px, 100vw) + 100vw) / 2)', full: '100vw' },
};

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
  return SHEET_WIDTHS[panel][size];
}
