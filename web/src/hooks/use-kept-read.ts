'use client';

import { useCallback, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { useEarlyAccess } from '@/components/early-access/context';
import { RoleContext } from '@/components/providers/role-provider';
import {
  changesOf,
  forgetKept,
  peekKept,
  setKept,
  subscribeKept,
  updateKept,
} from '@/lib/kept-reads';

type Arg = string | number | boolean;

/**
 * What to do with an answer: `keep` it for the next visit, `show` it now only
 * (a plan missing), or treat it as `failed`, shown only when there is nothing
 * else to show.
 */
export type KeptAs = 'keep' | 'show' | 'failed';

export interface KeptRead<T> {
  /** What was kept at once, then what was just read; undefined while there is neither. */
  value: T | undefined;
  /** It couldn't be read, and there is nothing kept to show. */
  failed: boolean;
  /** Reads again behind what is shown; says whether it answered. */
  reload: () => Promise<boolean>;
  /** Starts over after a failure. */
  retry: () => void;
  /** Changes what is shown, as a save does. */
  update: (change: (value: T) => T) => void;
}

/** How long a read waits once the page was changed while it was on its way. */
const AFTER_CHANGE_MS = 3000;

/** Reads `key` with what it was made of, and keeps the answer; says whether it answered. */
async function readInto<T, A extends Arg[]>(
  key: string,
  read: (...args: A) => Promise<T>,
  as: (value: T) => KeptAs,
): Promise<boolean> {
  const args = JSON.parse(key).slice(2) as A;
  for (let tries = 0; tries < 3; tries++) {
    const before = changesOf(key);
    let value: T;
    try {
      value = await read(...args);
    } catch (err) {
      console.error('Failed to read a page:', err);
      return false;
    }
    if (changesOf(key) === before) {
      const how = as(value);
      if (how !== 'failed') setKept(key, value, how === 'keep');
      else if (peekKept(key) === undefined) setKept(key, value, false);
      return how !== 'failed';
    }
    // Read before the change was saved, perhaps: it would take it back.
    await new Promise((resolve) => setTimeout(resolve, AFTER_CHANGE_MS));
  }
  return true;
}

const keepAll = () => 'keep' as const;

/**
 * A page's read that never makes the person wait twice (owner, 2027-01-02):
 * shows what it last brought for the same person, brand and choices at once,
 * after a tab change and after a refresh, and reads it again behind it.
 * `read` and `as` must be the same function on every render; `args` null reads
 * nothing yet. What `read` brings must be plain JSON.
 */
export function useKeptRead<T, A extends Arg[]>(
  name: string,
  read: (...args: A) => Promise<T>,
  args: A | null,
  as: (value: T) => KeptAs = keepAll,
): KeptRead<T> {
  const { role, person = '' } = useContext(RoleContext);
  // Early access shows an example: kept apart, so it never shows once the area is open.
  const shownAs = useEarlyAccess() ? `example:${name}` : name;
  const key = args && JSON.stringify([`${person}:${role}`, shownAs, ...args]);
  const value = useSyncExternalStore(
    subscribeKept,
    () => (key === null ? undefined : peekKept<T>(key)),
    () => undefined,
  );
  const [failedKey, setFailedKey] = useState<string | null>(null);

  const answered = useCallback(
    (ok: boolean) => setFailedKey((was) => (ok ? (was === key ? null : was) : key)),
    [key],
  );
  const reload = useCallback(async () => {
    if (key === null) return false;
    const ok = await readInto(key, read, as);
    answered(ok);
    return ok;
  }, [key, read, as, answered]);

  useEffect(() => {
    if (key === null) return;
    void readInto(key, read, as).then(answered);
    return () => {
      // A failed answer isn't what the next visit opens with.
      const last = peekKept<T>(key);
      if (last !== undefined && as(last) === 'failed') forgetKept(key);
    };
  }, [key, read, as, answered]);

  const retry = useCallback(() => {
    if (key === null) return;
    setFailedKey(null);
    forgetKept(key);
    void reload();
  }, [key, reload]);
  const update = useCallback(
    (change: (value: T) => T) => {
      if (key !== null) updateKept(key, change);
    },
    [key],
  );

  const failed = key !== null && failedKey === key && value === undefined;
  return { value, failed, reload, retry, update };
}
