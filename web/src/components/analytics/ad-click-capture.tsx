'use client';

import { useEffect } from 'react';
import {
  AD_CLICK_COOKIE,
  AD_CLICK_COOKIE_MAX_AGE,
  adClickCookieIn,
  adClickCookieValue,
  adClickFromCookie,
  keptAdClick,
  parseLandingAdClick,
} from '@/lib/ga4/config';

/**
 * The sign-up and sign-in pages keep the ad click in a first-party cookie,
 * checked value by value: the ft_* www put on the link (ft_gclid, ft_src,
 * ft_med, ft_cmp, ft_lp), else the gclid and utm_* of an ad or a link
 * straight to the app (parseLandingAdClick). One with a click id is never
 * replaced by one without (keptAdClick). The account's first signed-in page
 * stores it with the account and sends it with PostHog's signed_up
 * (lib/signup-event.ts). That page may come after Google's sign-in or an
 * e-mail confirmation: a cookie outlives both, in the same browser, and an
 * e-mail sign-up also sends it with the account for another browser
 * (SIGNUP_AD_CLICK_KEY). Renders nothing.
 */
export function AdClickCapture() {
  useEffect(() => {
    try {
      const query = new URLSearchParams(window.location.search);
      const incoming = parseLandingAdClick((name) => query.get(name), window.location.pathname);
      if (!incoming) return;
      const click = keptAdClick(adClickFromCookie(adClickCookieIn(document.cookie)), incoming);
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
