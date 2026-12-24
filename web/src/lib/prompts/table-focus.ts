'use client';

import { useCallback, useSyncExternalStore } from 'react';

/**
 * Focus mode for the Tracked table (owner, 24 Dec 2026): the menu and the
 * page's header step aside and the table fills the window. The choice is
 * kept in this browser, as the menu's pin is, so the table opens the way
 * the person left it. Read through useSyncExternalStore: the server and the
 * first paint see it off, then the stored choice applies, with no
 * hydration mismatch.
 */
export const TABLE_FOCUS_KEY = 'prompts-table-focus';

const listeners = new Set<() => void>();

export function readTableFocus(storage: Pick<Storage, 'getItem'> | null): boolean {
  try {
    return storage?.getItem(TABLE_FOCUS_KEY) === '1';
  } catch {
    // Storage blocked (private mode, a policy): focus mode just isn't remembered.
    return false;
  }
}

export function writeTableFocus(
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null,
  on: boolean,
) {
  try {
    if (on) storage?.setItem(TABLE_FOCUS_KEY, '1');
    else storage?.removeItem(TABLE_FOCUS_KEY);
  } catch {
    // Not remembered; the page still switches.
  }
}

function browserStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Another tab switching it changes this one too.
  const onStorage = (event: StorageEvent) => {
    if (event.key === TABLE_FOCUS_KEY) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

/** Whether focus mode is on in this browser, and the switch. */
export function useTableFocus(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(
    subscribe,
    () => readTableFocus(browserStorage()),
    () => false,
  );
  const set = useCallback((next: boolean) => {
    writeTableFocus(browserStorage(), next);
    listeners.forEach((listener) => listener());
  }, []);
  return [on, set];
}

/** md and up, where the menu sits beside the page and focus mode has something to hide. */
export const TABLE_FOCUS_QUERY = '(min-width: 48rem)';

function subscribeWide(listener: () => void) {
  if (typeof window.matchMedia !== 'function') return () => {};
  const media = window.matchMedia(TABLE_FOCUS_QUERY);
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
}

/** Whether the window is wide enough for focus mode (md and up); off on the server. */
export function useFocusWide(): boolean {
  return useSyncExternalStore(
    subscribeWide,
    () => typeof window.matchMedia === 'function' && window.matchMedia(TABLE_FOCUS_QUERY).matches,
    () => false,
  );
}

/**
 * Open popups Esc closes first: a menu, a select's list, a popover or a
 * dialog (Base UI's popover is a dialog). One that is closing (data-closed)
 * or hidden doesn't count.
 */
const OPEN_POPUP =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-slot="popover-content"]';

/**
 * Whether this Esc leaves focus mode: not while the person types (the search
 * field folds on Esc), and not while a popup is open, which Esc closes
 * first. Read in the capture phase, before the popup's own handler closes it.
 */
export function escapeLeavesFocus(
  event: Pick<KeyboardEvent, 'key' | 'defaultPrevented' | 'isComposing' | 'target'>,
  doc: Pick<Document, 'querySelectorAll'>,
): boolean {
  if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return false;
  const target = event.target as Element | null;
  if (target && typeof target.closest === 'function') {
    if (target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) {
      return false;
    }
  }
  return ![...doc.querySelectorAll(OPEN_POPUP)].some(
    (el) => !el.hasAttribute('data-closed') && !el.closest('[hidden]'),
  );
}
