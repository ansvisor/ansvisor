'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { AlertDialog } from '@base-ui/react/alert-dialog';
import { TimerIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { forgetKept } from '@/lib/kept-reads';
import { createClient } from '@/lib/supabase/client';
import {
  IDLE_LAST_ACTIVE_KEY,
  IDLE_SIGNED_OUT_KEY,
  countdownLabel,
  idlePhase,
  idleSignInPath,
  shouldWriteActivity,
  startingLastActive,
} from '@/lib/idle-sign-out';

/** What counts as activity: a pointer, a key, a wheel or a touch, in any tab. */
const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const;

// Centred on screen, as the app's Dialog is: the same in either direction.
const POPUP =
  'fixed top-1/2 left-1/2 z-50 grid w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 grid-cols-[minmax(0,1fr)] gap-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 sm:max-w-md'; // rtl-ok

const read = (key: string): string | null => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private mode or a full store: this tab still keeps its own time.
  }
};

/**
 * Sign-out after inactivity (00678, #3486), on every dashboard page of a
 * workspace that set a limit. Activity in any Ansvisor tab keeps all of them
 * open (one time in localStorage); a minute before the limit an alert dialog
 * offers "Stay signed in"; at the limit every tab signs out and opens the
 * sign-in page with a note and the page to come back to. Only this browser's
 * session ends: API keys and MCP connections don't use it.
 */
export function IdleSignOut({
  minutes,
  signedInAt,
}: {
  minutes: number;
  /** This session's sign-in (ms), so a time left by an earlier session doesn't count. */
  signedInAt: number | null;
}) {
  const t = useTranslations('idleSignOut');
  const pathname = usePathname();
  const lastActive = useRef<number>(0);
  const signingOut = useRef(false);
  const [msLeft, setMsLeft] = useState<number | null>(null);
  const warning = msLeft !== null;
  const warningRef = useRef(false);
  const stayButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    warningRef.current = warning;
  }, [warning]);

  const markActive = useCallback((force = false) => {
    const now = Date.now();
    if (!force && !shouldWriteActivity(now, lastActive.current)) return;
    lastActive.current = now;
    write(IDLE_LAST_ACTIVE_KEY, String(now));
  }, []);

  const signOut = useCallback(async () => {
    if (signingOut.current) return;
    signingOut.current = true;
    write(IDLE_SIGNED_OUT_KEY, String(Date.now()));
    forgetKept();
    try {
      await createClient().auth.signOut({ scope: 'local' });
    } catch {
      // Signed out or not, the sign-in page is next; the dashboard asks again there.
    }
    window.location.assign(idleSignInPath(window.location.pathname, window.location.search));
  }, []);

  // Where the timer stands: from the newest activity in any tab.
  const check = useCallback(() => {
    if (signingOut.current) return;
    const stored = Number(read(IDLE_LAST_ACTIVE_KEY));
    if (Number.isFinite(stored) && stored > lastActive.current && stored <= Date.now()) {
      lastActive.current = stored;
    }
    const state = idlePhase(Date.now(), lastActive.current, minutes);
    if (state.phase === 'expired') {
      setMsLeft(0);
      void signOut();
    } else if (state.phase === 'warning') {
      setMsLeft(state.msLeft);
    } else {
      setMsLeft(null);
    }
  }, [minutes, signOut]);

  // Start: the stored time when it is from this session (a computer that
  // slept or a browser reopened past the limit signs out at once), else now.
  useEffect(() => {
    lastActive.current = startingLastActive(read(IDLE_LAST_ACTIVE_KEY), Date.now(), signedInAt);
    write(IDLE_LAST_ACTIVE_KEY, String(lastActive.current));
    // Past the limit already: out now. A warning, if due, shows on the clock's next tick.
    if (idlePhase(Date.now(), lastActive.current, minutes).phase === 'expired') void signOut();
  }, [signedInAt, minutes, signOut]);

  // Activity here. While the warning is open only its buttons count, so
  // moving to "Stay signed in" doesn't close it by itself.
  useEffect(() => {
    const onActivity = () => {
      if (!warningRef.current) markActive();
    };
    for (const name of ACTIVITY_EVENTS) {
      window.addEventListener(name, onActivity, { passive: true, capture: true });
    }
    return () => {
      for (const name of ACTIVITY_EVENTS) {
        window.removeEventListener(name, onActivity, { capture: true });
      }
    };
  }, [markActive]);

  // Moving to another page is activity too.
  useEffect(() => {
    if (!warningRef.current) markActive(true);
  }, [pathname, markActive]);

  // Other tabs: their activity, their "Stay signed in", their sign-out.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === IDLE_SIGNED_OUT_KEY && event.newValue) {
        signingOut.current = true;
        window.location.assign(idleSignInPath(window.location.pathname, window.location.search));
      } else if (event.key === IDLE_LAST_ACTIVE_KEY) {
        check();
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [check]);

  // The clock: each second (a hidden tab's timers slow down, so the time is
  // always read from the clock, never counted).
  useEffect(() => {
    const id = window.setInterval(check, 1000);
    return () => window.clearInterval(id);
  }, [check]);

  const stay = () => {
    markActive(true);
    setMsLeft(null);
  };

  return (
    <AlertDialog.Root open={warning}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="fixed inset-0 isolate z-50 bg-black/10 duration-100 supports-backdrop-filter:backdrop-blur-xs data-open:animate-in data-open:fade-in-0" />
        <AlertDialog.Popup
          data-slot="idle-sign-out-warning"
          initialFocus={stayButton}
          className={POPUP}
        >
          <div className="flex flex-col gap-2">
            <span
              aria-hidden
              className="mb-1 flex size-10 items-center justify-center rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400"
            >
              <TimerIcon className="size-5" />
            </span>
            <AlertDialog.Title className="text-base leading-none font-medium">
              {t('title')}
            </AlertDialog.Title>
            <AlertDialog.Description className="text-sm text-muted-foreground">
              {t.rich('body', {
                time: () => (
                  <b className="font-medium text-foreground tabular-nums">
                    {countdownLabel(msLeft ?? 0)}
                  </b>
                ),
              })}
            </AlertDialog.Description>
          </div>
          <div className="-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/50 p-4 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => void signOut()}>
              {t('signOut')}
            </Button>
            <Button ref={stayButton} onClick={stay}>
              {t('stay')}
            </Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
