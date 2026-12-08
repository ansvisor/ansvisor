'use client';

import { useEffect } from 'react';
import {
  AD_CLICK_COOKIE,
  AD_CLICK_COOKIE_MAX_AGE,
  adClickCookieValue,
  parseAdClick,
} from '@/lib/ga4/config';

/**
 * The sign-up page keeps the ad click www put on its link (ft_gclid, ft_src,
 * ft_med, ft_cmp, ft_lp) in a first-party cookie, checked value by value
 * (parseAdClick), until the account's first signed-in page stores it with the
 * account and sends it with PostHog's signed_up (lib/signup-event.ts). That
 * page may come after Google's sign-in or an e-mail confirmation: a cookie
 * outlives both, in the same browser. Renders nothing.
 */
export function AdClickCapture() {
  useEffect(() => {
    try {
      const query = new URLSearchParams(window.location.search);
      const click = parseAdClick((name) => query.get(name));
      if (!click) return;
      const secure = window.location.protocol === 'https:' ? '; Secure' : '';
      document.cookie =
        `${AD_CLICK_COOKIE}=${encodeURIComponent(adClickCookieValue(click))}` +
        `; Path=/; Max-Age=${AD_CLICK_COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
    } catch {
      // Nothing kept; the sign-up goes on.
    }
  }, []);
  return null;
}
