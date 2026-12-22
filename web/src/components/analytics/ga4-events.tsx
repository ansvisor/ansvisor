'use client';

import { useEffect } from 'react';
import { claimGa4Events } from '@/lib/actions/ga4-events';

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

/** This tab has nothing more to send (sessionStorage). */
const DONE_KEY = 'ans_ga4_events_done';

/**
 * Sends the signed-in account's GA4 conversions (sign_up, trial_start) once,
 * from the dashboard's and the setup wizard's layouts: the server claims them
 * first (claimGa4Events), so another tab or page never sends them again.
 * Rendered only where GA4 is on (Ga4Script loads gtag). Renders nothing.
 */
export function Ga4Events() {
  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(DONE_KEY)) return;
    } catch {
      // No storage: ask anyway.
    }
    claimGa4Events()
      .then(({ userId, events, done }) => {
        const gtag = window.gtag;
        if (gtag && userId) gtag('set', { user_id: userId });
        for (const event of events) gtag?.('event', event.name, event.params);
        if (done) {
          try {
            window.sessionStorage.setItem(DONE_KEY, '1');
          } catch {
            // Asked again on the next page.
          }
        }
      })
      // Sent even if the page moved on meanwhile: the claim is already written.
      .catch(() => {});
  }, []);
  return null;
}
