import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** How the left menu starts: open for everyone, until the person folds it. */

const KEY = 'sidebar-store';

const start = async (width: number, stored?: object) => {
  vi.resetModules();
  localStorage.clear();
  if (stored) localStorage.setItem(KEY, JSON.stringify(stored));
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
  return (await import('./use-sidebar-store')).useSidebarStore;
};

const width = window.innerWidth;
beforeEach(() => localStorage.clear());
afterEach(() => {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
});

describe('the menu as someone arrives', () => {
  it('is open for someone new, and as icons in a narrow window', async () => {
    expect((await start(1440)).getState().isCollapsed).toBe(false);
    expect((await start(1024)).getState().isCollapsed).toBe(true);
  });

  it('opens once for someone coming back from when icons were the default', async () => {
    const before = { state: { isOpen: true, isCollapsed: true }, version: 1 };
    expect((await start(1440, before)).getState().isCollapsed).toBe(false);
  });

  it('stays as icons for someone who folds it from now on', async () => {
    const store = await start(1440);
    store.getState().toggleCollapse();
    const kept = JSON.parse(localStorage.getItem(KEY)!);
    expect((await start(1440, kept)).getState().isCollapsed).toBe(true);
  });
});
