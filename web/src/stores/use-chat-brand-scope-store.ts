import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface ChatBrandScopeStore {
  /** Chat's lists show every brand's chats (true) or the open brand's only, the default. */
  allBrands: boolean;
  setAllBrands: (allBrands: boolean) => void;
}

export const useChatBrandScopeStore = create<ChatBrandScopeStore>()(
  persist(
    (set) => ({
      allBrands: false,
      setAllBrands: (allBrands) => set({ allBrands }),
    }),
    { name: 'chat-brand-scope' },
  ),
);
