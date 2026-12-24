'use client';

import { useEffect, useState } from 'react';

/**
 * A finished playbook steps aside (owner, 6 Dec 2026): once every step is
 * done, its tab moves to the end of the Action Center's tabs with a tick,
 * still there for the steps and the day-14 report. Playbook and Today read
 * the playbook already; what they find is noted in this browser per brand,
 * so the tabs need no read of their own.
 */

export const PLAYBOOK_DONE_KEY = 'ansvisor.playbook.done';
const CHANGE_EVENT = 'ansvisor:playbook-done';

function readDone(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(PLAYBOOK_DONE_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

/** Whether this browser saw the brand's playbook with every step done. */
export function isPlaybookDone(brandId: string | null | undefined): boolean {
  return !!brandId && readDone().includes(brandId);
}

/** Notes what a read of the brand's playbook found: every step done, or not. */
export function rememberPlaybookDone(brandId: string, done: boolean): void {
  const ids = readDone();
  if (ids.includes(brandId) === done) return;
  const next = done ? [...ids, brandId] : ids.filter((id) => id !== brandId);
  try {
    localStorage.setItem(PLAYBOOK_DONE_KEY, JSON.stringify(next));
  } catch {
    return;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** The brand's playbook done, kept current as Playbook or Today read it. */
export function usePlaybookDone(brandId: string | null | undefined): boolean {
  const [done, setDone] = useState(false);
  useEffect(() => {
    const read = () => setDone(isPlaybookDone(brandId));
    read();
    window.addEventListener(CHANGE_EVENT, read);
    window.addEventListener('storage', read);
    return () => {
      window.removeEventListener(CHANGE_EVENT, read);
      window.removeEventListener('storage', read);
    };
  }, [brandId]);
  return done;
}

/** The tabs in order, a finished playbook's last. */
export function orderTabs<T extends { key: string }>(
  tabs: readonly T[],
  playbookDone: boolean,
): T[] {
  if (!playbookDone) return [...tabs];
  return [
    ...tabs.filter((tab) => tab.key !== 'playbook'),
    ...tabs.filter((tab) => tab.key === 'playbook'),
  ];
}
