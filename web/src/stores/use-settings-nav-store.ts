import { create } from 'zustand';

/**
 * Settings' page and the sidebar's Settings menu (the redesign): on Settings'
 * addresses the sidebar lists the sections in place of the areas. The page
 * says which section it shows (`active`, also after an in-page jump that only
 * replaced the address) and how many access requests wait for an Admin
 * (`pendingRequests`, the count on Team & access), which it reads already.
 * `active` is null while no Settings page is shown.
 */
interface SettingsNavStore {
  active: string | null;
  setActive: (active: string | null) => void;
  pendingRequests: number;
  setPendingRequests: (count: number) => void;
}

export const useSettingsNavStore = create<SettingsNavStore>()((set) => ({
  active: null,
  setActive: (active) => set({ active }),
  pendingRequests: 0,
  setPendingRequests: (pendingRequests) => set({ pendingRequests }),
}));
