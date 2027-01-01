'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { SIMULATION_SECTIONS, menuSectionsFor } from '@/lib/menu-access';
import { useChatAgentic } from '@/components/providers/chat-agentic-provider';
import { useAdsEnabled } from '@/components/providers/ads-provider';

interface MenuAccessValue {
  /** The left-menu sections the viewer's menu leaves out. */
  hidden: ReadonlySet<string>;
  /** Admin, or a manager an admin let change menus: Settings › Menu access. */
  canManageMenus: boolean;
  /** The customer simulation is on (SIMULATION_ENABLED): the menu can list it. */
  simulation: boolean;
}

/**
 * The viewer's menu access (00374), read once by the dashboard layout. The
 * whole menu by default, so a tree without the provider shows every section
 * but the customer simulation's, off unless told otherwise.
 */
const MenuAccessContext = createContext<MenuAccessValue>({
  hidden: new Set(SIMULATION_SECTIONS),
  canManageMenus: false,
  simulation: false,
});

export function MenuAccessProvider({
  hidden,
  canManageMenus,
  simulation = false,
  children,
}: {
  hidden: string[];
  canManageMenus: boolean;
  simulation?: boolean;
  children: ReactNode;
}) {
  const value = useMemo(
    () => ({
      hidden: new Set(simulation ? hidden : [...hidden, ...SIMULATION_SECTIONS]),
      canManageMenus,
      simulation,
    }),
    [hidden, canManageMenus, simulation],
  );
  return <MenuAccessContext.Provider value={value}>{children}</MenuAccessContext.Provider>;
}

export function useHiddenMenuSections(): ReadonlySet<string> {
  return useContext(MenuAccessContext).hidden;
}

export function useCanManageMenus(): boolean {
  return useContext(MenuAccessContext).canManageMenus;
}

/** Whether the customer simulation is on here (SIMULATION_ENABLED). */
export function useSimulationOn(): boolean {
  return useContext(MenuAccessContext).simulation;
}

/**
 * The left menu's sections this workspace has, in its order: Agents only
 * with the new Chat on (CHAT_AGENTIC), Ads only with Ads on (ADS_ENABLED),
 * Customer Simulation only with it on (SIMULATION_ENABLED).
 * What the menu-access lists show.
 */
export function useMenuSections(): string[] {
  const chatAgentic = useChatAgentic();
  const ads = useAdsEnabled();
  const { simulation } = useContext(MenuAccessContext);
  return useMemo(
    () => menuSectionsFor(chatAgentic, ads, simulation),
    [chatAgentic, ads, simulation],
  );
}
