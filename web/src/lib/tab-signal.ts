import type { DotColour } from '@/lib/menu-dots';

/**
 * The browser tab's live signal (owner's mockup, idea 16, 5 Dec 2026): with
 * something that needs you, the tab's title starts with its count, such as
 * "(1) Action Center · Ansvisor", and its icon carries a gold dot. Counted:
 * the menu's yellow (waiting for you) and red (something broke) dots; new
 * results (green) and work in progress (grey) wait for you to come back.
 */
export function needsYouCount(dots: Partial<Record<string, DotColour>>): number {
  return Object.values(dots).filter((colour) => colour === 'yellow' || colour === 'red').length;
}

const PREFIX = /^\(\d+\)\s/;

/** The title with the count in front, or without one at 0; never twice. */
export function signalTitle(title: string, count: number): string {
  const plain = title.replace(PREFIX, '');
  return count > 0 ? `(${count}) ${plain}` : plain;
}

/** The logo's gold, the dot on the tab's icon. */
export const TAB_DOT_COLOR = '#e3b66a';
