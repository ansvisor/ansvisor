/**
 * Two-factor authentication (TOTP, #3482): whether a signed-in session may
 * go on, or must first enter its authenticator code.
 *
 * Supabase Auth keeps a person's authenticator apps (their factors) and
 * marks a session's level in its access token: `aal1` after a password,
 * Google or a magic link, `aal2` once the session entered a code. A person
 * with a verified factor whose session is still `aal1` has signed in with
 * their password alone: every page, server action and API call refuses
 * them until they enter the code at /two-factor (proxy.ts, the dashboard
 * layout, and the API server's decodeToken read this same rule).
 *
 * No Node APIs here: proxy.ts runs it on every request.
 */

/** The page where a session enters its code (or a recovery code). */
export const MFA_VERIFY_PATH = '/two-factor';

/** What a refused call answers: the browser and the API read the code. */
export const MFA_REQUIRED = {
  error: 'mfa_required',
  code: 'mfa_required',
  message: 'Enter the code from your authenticator app to continue.',
} as const;

export interface MfaFactorLike {
  factor_type?: string | null;
  status?: string | null;
}

export interface MfaUserLike {
  factors?: readonly MfaFactorLike[] | null;
}

/** The parts of a Supabase access token the rule reads. */
export interface SessionClaims {
  /** The session's assurance level: aal1 or aal2. */
  aal?: string | null;
  /** How the session signed in: password, oauth, sso/saml, totp, otp… */
  amr?: readonly { method?: string | null }[] | null;
}

/**
 * A Supabase access token's claims, read without checking its signature:
 * only ever for a token the caller has had checked (getUser), or to choose
 * a stricter path. Null for anything that isn't a JWT.
 */
export function sessionClaims(token: string | null | undefined): SessionClaims | null {
  if (!token) return null;
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const json = new TextDecoder().decode(Uint8Array.from(atob(padded), (c) => c.charCodeAt(0)));
    const claims = JSON.parse(json) as unknown;
    return claims && typeof claims === 'object' ? (claims as SessionClaims) : null;
  } catch {
    return null;
  }
}

/** Whether the person has an authenticator app they finished setting up. */
export function hasVerifiedTotp(user: MfaUserLike | null | undefined): boolean {
  return (user?.factors ?? []).some(
    (f) => f.status === 'verified' && (f.factor_type ?? 'totp') === 'totp',
  );
}

/** Whether this session entered an authenticator code. */
export function isAal2(claims: SessionClaims | null | undefined): boolean {
  return claims?.aal === 'aal2';
}

/**
 * Whether the session must enter its code before anything else: the person
 * has a verified authenticator and the session hasn't used it.
 */
export function needsMfaCode(
  user: MfaUserLike | null | undefined,
  claims: SessionClaims | null | undefined,
): boolean {
  return hasVerifiedTotp(user) && !isAal2(claims);
}

/**
 * Pages a session waiting for its code may still open: the code page
 * itself, signing in and out, and the public pages. The rest of the app
 * (the dashboard, onboarding, invitations, an app's sign-in consent) and
 * every server action and API call on the others waits for the code.
 */
const OPEN_WHILE_PENDING = [
  MFA_VERIFY_PATH,
  '/auth',
  '/sign-in',
  '/sign-up',
  '/forgot-password',
  '/reset-password',
  '/share',
];

/** Whether a path (without its locale) stays open to a session waiting for its code. */
export function openWhilePending(pathname: string): boolean {
  return OPEN_WHILE_PENDING.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
