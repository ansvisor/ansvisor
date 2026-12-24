import { create } from 'zustand';

/**
 * The app sidebar on Chat's screens. Chat's own menu (New chat, Inbox, the
 * chats…) shows inside the sidebar, in place of the areas' list, while it is
 * open: `open`, as the person left it on any device
 * (chat_user_prefs.menu_open), set by the Chat shell from the server.
 * Closed, the sidebar is the icon rail and Chat's header shows its strip.
 * `slot` is where the sidebar keeps the menu's place; the Chat shell draws its
 * menu there (a portal), so the menu stays inside Chat's providers.
 * Elsewhere the sidebar keeps its own pinned state (use-sidebar-store).
 */
interface ChatRailStore {
  open: boolean;
  setOpen: (open: boolean) => void;
  slot: HTMLElement | null;
  setSlot: (slot: HTMLElement | null) => void;
}

export const useChatRailStore = create<ChatRailStore>()((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  slot: null,
  setSlot: (slot) => set({ slot }),
}));
