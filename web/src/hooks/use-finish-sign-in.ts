'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/** How long a sign-in's window is waited for, and how often it's checked. */
const DEADLINE_MS = 120_000;
const POLL_MS = 3000;
/** Checks of a sign-in left unfinished, when its card opens again. */
const RESUME_TRIES = 5;
/** A sign-in left longer than this isn't finished on return. */
const PENDING_MAX_MS = 30 * 60 * 1000;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** `gone`: the server knows no such sign-in any more, so it isn't asked about again. */
export type SignInCheck = 'connected' | 'pending' | 'gone';

function readPending(key: string): string | null {
  try {
    const pending = JSON.parse(localStorage.getItem(key) ?? 'null') as {
      accountId?: string;
      at?: number;
    } | null;
    if (!pending) return null;
    if (pending.accountId && Date.now() - (pending.at ?? 0) < PENDING_MAX_MS) {
      return pending.accountId;
    }
    localStorage.removeItem(key);
  } catch {
    // Storage blocked, or not ours: nothing to finish.
  }
  return null;
}

function writePending(key: string, accountId: string | null) {
  try {
    if (accountId) localStorage.setItem(key, JSON.stringify({ accountId, at: Date.now() }));
    else localStorage.removeItem(key);
  } catch {
    // Storage blocked: the sign-in is finished only while its card waits for it.
  }
}

/**
 * Finishes a sign-in that runs in a window of its own (Slack, a brand's
 * Google login): the server connects it only when it is asked to, after the
 * person has signed in there.
 *
 * `popup.closed` is no proof that they gave up: a page sent with
 * Cross-Origin-Opener-Policy (Slack's, Google's) reads as closed while it is
 * open. So the button is given back and the checks go on. A sign-in the
 * checks missed (it took longer, or went through this tab because the window
 * was blocked) is kept in the browser and finished when the card opens again
 * or the person comes back to the tab.
 */
export function useFinishSignIn({
  storageKey,
  check,
  onConnected,
}: {
  /** One per product and brand; null while there is no brand. */
  storageKey: string | null;
  check: (accountId: string) => Promise<SignInCheck>;
  onConnected: () => void;
}) {
  const [waiting, setWaiting] = useState(false);
  // Bumped to stop the checks: a newer sign-in, another brand, or the card going.
  const gens = useRef(0);
  const running = useRef(false);
  const latest = useRef({ check, onConnected });
  useEffect(() => {
    latest.current = { check, onConnected };
  });

  const run = useCallback(
    async (
      key: string,
      accountId: string,
      { popup, tries, quiet }: { popup?: Window; tries?: number; quiet?: boolean },
    ): Promise<'connected' | 'closed' | 'unfinished' | 'stopped'> => {
      const gen = ++gens.current;
      const stopped = () => gens.current !== gen;
      let closed = false;
      running.current = true;
      setWaiting(!quiet);
      try {
        const deadline = Date.now() + DEADLINE_MS;
        for (let n = 0; Date.now() < deadline && !(tries && n >= tries); n++) {
          // One already signed in is finished at once on return.
          if (popup || n > 0) await wait(POLL_MS);
          if (stopped()) return 'stopped';
          const result = await latest.current.check(accountId);
          if (stopped()) return 'stopped';
          if (result === 'connected') {
            writePending(key, null);
            popup?.close();
            latest.current.onConnected();
            return 'connected';
          }
          if (result === 'gone') {
            writePending(key, null);
            break;
          }
          if (popup?.closed && !closed) {
            closed = true;
            setWaiting(false);
          }
        }
        return closed ? 'closed' : 'unfinished';
      } finally {
        if (!stopped()) {
          running.current = false;
          setWaiting(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (!storageKey) return undefined;
    const resume = (tries: number, quiet: boolean) => {
      const accountId = running.current ? null : readPending(storageKey);
      if (accountId) void run(storageKey, accountId, { tries, quiet });
    };
    resume(RESUME_TRIES, false);
    const onFocus = () => resume(1, true);
    window.addEventListener('focus', onFocus);
    const stop = gens;
    return () => {
      window.removeEventListener('focus', onFocus);
      stop.current++;
      running.current = false;
      setWaiting(false);
    };
  }, [storageKey, run]);

  /** Kept before the window opens, so a blocked one can go through this tab. */
  const remember = useCallback(
    (accountId: string) => {
      if (storageKey) writePending(storageKey, accountId);
    },
    [storageKey],
  );
  /** The person chose something else: the sign-in left isn't finished later. */
  const forget = useCallback(() => {
    gens.current++;
    running.current = false;
    setWaiting(false);
    if (storageKey) writePending(storageKey, null);
  }, [storageKey]);
  /** Checks the window's sign-in; resolves when it is connected or given up. */
  const watch = useCallback(
    async (accountId: string, popup: Window) =>
      storageKey ? run(storageKey, accountId, { popup }) : ('stopped' as const),
    [storageKey, run],
  );

  return { waiting, remember, forget, watch };
}
