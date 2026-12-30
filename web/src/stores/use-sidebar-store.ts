import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface SidebarStore {
  isOpen: boolean;
  isCollapsed: boolean;
  toggle: () => void;
  open: () => void;
  close: () => void;
  toggleCollapse: () => void;
  /** Settings › Appearance › Sidebar: Auto-hide (true) or Keep open, the pin's two states. */
  setCollapsed: (isCollapsed: boolean) => void;
}

/** Under this the page has no room beside an open menu: it starts as icons there. */
const OPEN_FROM_WIDTH = 1280;

/** How the menu starts for someone who hasn't chosen: open, where the window has the room. */
export const startsCollapsed = (): boolean =>
  typeof window !== 'undefined' && window.innerWidth < OPEN_FROM_WIDTH;

export const useSidebarStore = create<SidebarStore>()(
  persist(
    (set) => ({
      isOpen: true,
      // Open by default (owner, 29 Dec 2026): the areas are read by name. Its
      // button folds it to icons for those who want the room, and it stays so.
      isCollapsed: startsCollapsed(),
      toggle: () => set((state) => ({ isOpen: !state.isOpen })),
      open: () => set({ isOpen: true }),
      close: () => set({ isOpen: false }),
      toggleCollapse: () => set((state) => ({ isCollapsed: !state.isCollapsed })),
      setCollapsed: (isCollapsed) => set({ isCollapsed }),
    }),
    {
      name: 'sidebar-store',
      // Version 2 made open the default, for everyone coming back too: a state
      // stored before it may hold the old default rather than a choice, so it
      // starts open once, and what is chosen after stays.
      version: 2,
      migrate: (persisted, version) =>
        version < 2
          ? { ...(persisted as SidebarStore), isCollapsed: startsCollapsed() }
          : persisted,
    },
  ),
);
