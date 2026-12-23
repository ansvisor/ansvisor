/**
 * Sign-out after inactivity (00678, #3486): the choices an Admin has, and the
 * timer's arithmetic, kept pure so it can be tested on its own. The browser
 * part is components/auth/idle-sign-out.tsx; the setting is saved by
 * lib/actions/idle-sign-out.ts.
 *
 * Every Ansvisor tab in a browser shares one "last activity" time in
 * localStorage, so working in one tab keeps the others open, and all of them
 * warn and sign out together.
 */

/** The presets the card offers, in minutes; the table's check holds the same list. */
export const IDLE_TIMEOUT_MINUTES = [15, 30, 60, 120, 240, 480, 720] as const;
export type IdleTimeoutMinutes = (typeof IDLE_TIMEOUT_MINUTES)[number];

export const isIdleTimeoutMinutes = (value: unknown): value is IdleTimeoutMinutes =>
  typeof value === 'number' && (IDLE_TIMEOUT_MINUTES as readonly number[]).includes(value);

/** The warning shows this long before the sign-out. */
export const IDLE_WARNING_MS = 60_000;

/** localStorage: the last activity in any tab (epoch ms). */
export const IDLE_LAST_ACTIVE_KEY = 'ansvisor.idle.lastActive';
/** localStorage: set when a tab signs out for inactivity, so the others follow at once. */
export const IDLE_SIGNED_OUT_KEY = 'ansvisor.idle.signedOut';

/** Activity is written at most this often, so a moving mouse doesn't write all the time. */
export const IDLE_WRITE_EVERY_MS = 5_000;

/** The sign-in page's `?signed_out=` after an idle sign-out. */
export const IDLE_SIGNED_OUT_PARAM = 'signed_out';
export const IDLE_SIGNED_OUT_VALUE = 'idle';

export type IdlePhase =
  | { phase: 'active'; warnInMs: number }
  | { phase: 'warning'; msLeft: number }
  | { phase: 'expired' };

/** Where the timer stands at `now`, from the last activity in any tab. */
export function idlePhase(now: number, lastActive: number, timeoutMinutes: number): IdlePhase {
  const timeoutMs = timeoutMinutes * 60_000;
  const left = lastActive + timeoutMs - now;
  if (left <= 0) return { phase: 'expired' };
  if (left <= IDLE_WARNING_MS) return { phase: 'warning', msLeft: left };
  return { phase: 'active', warnInMs: left - IDLE_WARNING_MS };
}

/**
 * The last activity to count from: the stored one, unless it is missing,
 * unreadable, in the future, or from before this session's sign-in (a time
 * left by an earlier session must not sign a new one out at once). Then now.
 */
export function startingLastActive(
  stored: string | null,
  now: number,
  signedInAt: number | null,
): number {
  const value = stored === null ? NaN : Number(stored);
  if (!Number.isFinite(value) || value > now) return now;
  if (signedInAt !== null && value < signedInAt) return now;
  return value;
}

/** Whether new activity is worth writing: the stored time is at least IDLE_WRITE_EVERY_MS old. */
export const shouldWriteActivity = (now: number, lastWritten: number): boolean =>
  now - lastWritten >= IDLE_WRITE_EVERY_MS;

/** "m:ss" for the warning's countdown, never below 0:00. */
export function countdownLabel(msLeft: number): string {
  const seconds = Math.max(0, Math.ceil(msLeft / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/**
 * The sign-in address after an idle sign-out: the note, and the page to come
 * back to (only a path of ours, as the sign-in form reads `next`).
 */
export function idleSignInPath(pathname: string, search: string): string {
  const params = new URLSearchParams({ [IDLE_SIGNED_OUT_PARAM]: IDLE_SIGNED_OUT_VALUE });
  if (pathname.startsWith('/') && !pathname.startsWith('//')) {
    params.set('next', `${pathname}${search}`);
  }
  return `/sign-in?${params.toString()}`;
}
