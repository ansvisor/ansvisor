'use client';

import { createContext, useContext, type ReactNode } from 'react';

/**
 * Whether Ads is on (ADS_ENABLED, lib/ads/flag.ts), read once by the
 * dashboard's layout on the server: the variable never reaches the browser,
 * only this answer. Off by default, so a tree without the provider has no
 * Ads on its menu.
 *
 * `earlyAccess`: Ads off on the cloud (owner, 2026-12-05). The menu still
 * shows Ads, marked "Early access", and its page says what Ads brings with
 * Contact us; nothing of Ads runs, so everything else reads Ads as off.
 */
const AdsContext = createContext({ enabled: false, earlyAccess: false });

export function AdsProvider({
  enabled,
  earlyAccess = false,
  children,
}: {
  enabled: boolean;
  earlyAccess?: boolean;
  children: ReactNode;
}) {
  return (
    <AdsContext.Provider value={{ enabled, earlyAccess: !enabled && earlyAccess }}>
      {children}
    </AdsContext.Provider>
  );
}

export function useAdsEnabled(): boolean {
  return useContext(AdsContext).enabled;
}

/** Ads off on the cloud, where its menu item leads to the early-access page. */
export function useAdsEarlyAccess(): boolean {
  return useContext(AdsContext).earlyAccess;
}

/** Whether the sidebar and the mobile menu list Ads: on, or in early access. */
export function useAdsOnMenu(): boolean {
  const { enabled, earlyAccess } = useContext(AdsContext);
  return enabled || earlyAccess;
}
