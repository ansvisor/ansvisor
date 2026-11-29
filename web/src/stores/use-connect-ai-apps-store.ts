import { create } from 'zustand';

/**
 * The Connect AI apps window (MCP), opened from the menu item under Chat on
 * the sidebar and on the phone's menu. One window for the dashboard, mounted
 * by its layout, so it stays open when the phone's menu closes behind it.
 */
interface ConnectAiAppsStore {
  open: boolean;
  setOpen: (open: boolean) => void;
}

export const useConnectAiAppsStore = create<ConnectAiAppsStore>()((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));
