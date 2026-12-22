'use client';

import { isCloud } from '@/config/plans';
import { LIGHT_ONCE_ID, LIGHT_ONCE_STORAGE_KEY, THEME_STORAGE_KEY } from '@/config/theme';

/**
 * The script that switches a browser to light once, before the page paints
 * (so dark never flashes first), and marks it with `id` so it never runs
 * again: a theme picked afterwards stays. Exported for its test.
 */
export function lightOnceScript(id: string, markKey: string, themeKey: string): string {
  const i = JSON.stringify(id);
  const m = JSON.stringify(markKey);
  const k = JSON.stringify(themeKey);
  return (
    `try{if(localStorage.getItem(${m})!==${i}){localStorage.setItem(${k},"light");` +
    `localStorage.setItem(${m},${i});var d=document.documentElement;` +
    `d.classList.remove('light','dark');d.classList.add('light');d.style.colorScheme='light'}}catch(e){}`
  );
}

/**
 * Switches every browser on Ansvisor Cloud to light once (LIGHT_ONCE_ID,
 * config/theme.ts), on whichever page it opens first: it sits in the root
 * layout, whose inline script runs on every page loaded from the server.
 * It comes after the ThemeProvider's own script, so its class wins, and
 * next-themes reads the stored light on hydration. Self-hosted, it does
 * nothing.
 */
export function LightOnce() {
  if (!isCloud() || !LIGHT_ONCE_ID) return null;
  return (
    <script
      dangerouslySetInnerHTML={{
        __html: lightOnceScript(LIGHT_ONCE_ID, LIGHT_ONCE_STORAGE_KEY, THEME_STORAGE_KEY),
      }}
    />
  );
}
