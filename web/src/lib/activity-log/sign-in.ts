import { after } from 'next/server';
import { sessionClaims } from '@/lib/mfa/gate';
import { admin, recordActivity } from './record';

/**
 * Sign-ins in the workspace's activity log (#3891). Signing in happens
 * between the browser and Supabase Auth, or on /auth/callback, so it is
 * logged from the first dashboard page a session opens: past two-factor and
 * "Only company sign-in", for a member of the workspace. Once per session:
 * the row's target is the session's id, and a unique index (00714) keeps one.
 *
 * A refused password never reaches the app, so it isn't here.
 */

/** A session older than this was logged on its first page, or began before the log had sign-ins. */
export const SIGN_IN_LOGGED_WITHIN_MS = 24 * 60 * 60_000;

export type SignInMethod = 'sso' | 'password' | 'social' | 'link';

const METHODS: Readonly<Record<string, SignInMethod>> = {
  'sso/saml': 'sso',
  password: 'password',
  oauth: 'social',
  otp: 'link',
  magiclink: 'link',
  recovery: 'link',
  invite: 'link',
  'email/signup': 'link',
};

export interface SignIn {
  sessionId: string;
  method: SignInMethod | null;
  twoFactor: boolean;
}

/**
 * The sign-in an access token's session began with, while it is new; null
 * for an older session or a token that doesn't say. Reads the claims only:
 * the caller has had the token checked (getUser).
 */
export function signInOf(token: string | null | undefined, now = Date.now()): SignIn | null {
  const claims = sessionClaims(token) as {
    session_id?: unknown;
    amr?: unknown;
  } | null;
  if (!claims || typeof claims.session_id !== 'string' || !Array.isArray(claims.amr)) return null;
  const steps = (claims.amr as { method?: unknown; timestamp?: unknown }[]).filter(
    (step) => typeof step?.method === 'string' && typeof step.timestamp === 'number',
  ) as { method: string; timestamp: number }[];
  if (steps.length === 0) return null;
  // The code of two-factor comes after the sign-in itself: the first step dates it.
  const startedAt = Math.min(...steps.map((step) => step.timestamp)) * 1000;
  if (now - startedAt > SIGN_IN_LOGGED_WITHIN_MS) return null;
  const known = steps.find((step) => Object.hasOwn(METHODS, step.method));
  return {
    sessionId: claims.session_id,
    method: known ? METHODS[known.method] : null,
    twoFactor: steps.some((step) => step.method === 'totp'),
  };
}

/** The session's access token from its cookie, or null when it can't be read: never throws. */
export async function sessionToken(supabase: {
  auth: {
    getSession: () => Promise<{ data: { session: { access_token: string } | null } }>;
  };
}): Promise<string | null> {
  try {
    return (await supabase.auth.getSession()).data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

/** Whether the session's sign-in is in the log. */
async function isLogged(organizationId: string, userId: string, sessionId: string) {
  const { data, error } = await (await admin())
    .from('workspace_activity_log')
    .select('id')
    .eq('organization_id', organizationId)
    .eq('actor_id', userId)
    .eq('action', 'sign_in.signed_in')
    .eq('target_id', sessionId)
    .limit(1);
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}

/**
 * Logs the session's sign-in once, after the page is sent: never slows the
 * page down, never throws.
 */
export function logSignInOnce(entry: {
  organizationId: string;
  userId: string;
  accessToken: string | null | undefined;
  /** Where the page was opened from: the row is written once it is sent, when it can't be read. */
  address: string | null;
}): void {
  try {
    const signIn = signInOf(entry.accessToken);
    if (!signIn) return;
    after(async () => {
      try {
        if (await isLogged(entry.organizationId, entry.userId, signIn.sessionId)) return;
        await recordActivity({
          organizationId: entry.organizationId,
          actorId: entry.userId,
          action: 'sign_in.signed_in',
          target: { type: 'session', id: signIn.sessionId },
          details: {
            method: signIn.method ?? undefined,
            twoFactor: signIn.twoFactor || undefined,
          },
          address: entry.address,
        });
      } catch (err) {
        console.error('Activity log: could not log a sign-in:', err);
      }
    });
  } catch (err) {
    console.error('Activity log: could not log a sign-in:', err);
  }
}
