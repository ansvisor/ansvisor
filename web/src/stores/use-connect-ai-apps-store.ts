import { create } from 'zustand';
import { fetchConnections } from '@/lib/mcp/connections-client';

/**
 * The Connect AI apps window (MCP), opened from the menu item under Chat on
 * the sidebar and the phone's menu, from Settings › MCP & API Keys, and from a
 * link with ?connect (=claude, =chatgpt, =cursor, =vscode or =other opens on
 * that app's steps). One window for the dashboard, mounted by its layout, so
 * it stays open when the phone's menu closes behind it.
 */

export const CONNECT_APPS = ['claude', 'chatgpt', 'cursor', 'vscode', 'other'] as const;
export type ConnectApp = (typeof CONNECT_APPS)[number];

export function isConnectApp(value: string | null | undefined): value is ConnectApp {
  return CONNECT_APPS.includes(value as ConnectApp);
}

interface ConnectAiAppsStore {
  open: boolean;
  /** The app the window opens on; null opens the list of apps. */
  startApp: ConnectApp | null;
  setOpen: (open: boolean) => void;
  openFor: (app?: ConnectApp | null) => void;
  /**
   * How many apps this person connected by signing in, for the menu item;
   * null until read, or with app sign-in off.
   */
  connected: number | null;
  setConnected: (count: number | null) => void;
  /** Reads the count again; on an error it keeps the last one. */
  refreshConnected: () => Promise<void>;
}

export const useConnectAiAppsStore = create<ConnectAiAppsStore>()((set) => ({
  open: false,
  startApp: null,
  setOpen: (open) => set(open ? { open } : { open, startApp: null }),
  openFor: (app = null) => set({ open: true, startApp: app }),
  connected: null,
  setConnected: (connected) => set({ connected }),
  refreshConnected: async () => {
    try {
      const list = await fetchConnections();
      set({ connected: list ? list.connections.length : null });
    } catch {
      // Keep the last count.
    }
  },
}));
