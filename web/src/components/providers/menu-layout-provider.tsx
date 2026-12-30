'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { saveMenuLayout } from '@/lib/actions/menu-layout';
import { EMPTY_LAYOUT, type MenuLayout } from '@/lib/menu-layout';

interface MenuLayoutValue {
  layout: MenuLayout;
  /** Shows the menu so at once and keeps it; `said` is what the toast says, with Undo. */
  change: (next: MenuLayout, said: string) => void;
}

/** The menu as it comes, so a tree without the provider (the demo) shows every row in order. */
const MenuLayoutContext = createContext<MenuLayoutValue>({
  layout: EMPTY_LAYOUT,
  change: () => {},
});

const TOAST = 'menu-layout';

/**
 * How the person arranged their own left menu, read once by the dashboard
 * layout. One for the sidebar, the phone's menu and the line on a hidden page.
 */
export function MenuLayoutProvider({
  initial,
  children,
}: {
  initial: MenuLayout;
  children: ReactNode;
}) {
  const t = useTranslations('nav.arrange');
  const [layout, setLayout] = useState(initial);
  const saved = useRef(initial);
  // One save at a time, in the order made: a slow one never lands over a later one.
  const saves = useRef(Promise.resolve());
  // The latest arrangement: one still waiting behind it is never sent.
  const latest = useRef(initial);

  const keep = useCallback(
    (next: MenuLayout) => {
      setLayout(next);
      latest.current = next;
      saves.current = saves.current.then(async () => {
        if (latest.current !== next) return;
        const { ok } = await saveMenuLayout(next).catch(() => ({ ok: false }));
        if (ok) {
          saved.current = next;
          return;
        }
        // Back to what is kept, unless the menu was changed again meanwhile.
        setLayout((now) => (now === next ? saved.current : now));
        toast.error(t('failed'), { id: TOAST });
      });
    },
    [t],
  );
  const change = useCallback(
    (next: MenuLayout, said: string) => {
      if (next === layout) return;
      keep(next);
      toast(said, { id: TOAST, action: { label: t('undo'), onClick: () => keep(layout) } });
    },
    [keep, layout, t],
  );
  const value = useMemo(() => ({ layout, change }), [layout, change]);
  return <MenuLayoutContext.Provider value={value}>{children}</MenuLayoutContext.Provider>;
}

export const useMenuLayout = () => useContext(MenuLayoutContext);
