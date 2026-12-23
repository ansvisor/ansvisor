/**
 * Two-factor authentication (TOTP, #3482): the API's half of the web's rule
 * (web/src/lib/mfa/gate.ts). A person with a verified authenticator whose
 * session token is still `aal1` signed in with their password alone; the
 * API refuses that token until the session enters its code (aal2).
 *
 * `user` is the one Supabase Auth returned for the token (getUser), so its
 * factors are current and the token's signature was checked: its claims
 * are read here without checking it again.
 */

export const MFA_REQUIRED = {
  error: 'mfa_required',
  code: 'mfa_required',
  message: 'Enter the code from your authenticator app to continue.',
};

/** A JWT's claims, or null for anything that isn't one. */
export function tokenClaims(token) {
  if (typeof token !== 'string') return null;
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const claims = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    return claims && typeof claims === 'object' ? claims : null;
  } catch {
    return null;
  }
}

/** Whether the person has an authenticator app they finished setting up. */
export function hasVerifiedTotp(user) {
  return (user?.factors ?? []).some(
    (f) => f?.status === 'verified' && (f.factor_type ?? 'totp') === 'totp',
  );
}

/** Whether this token's session must enter its code before the API answers it. */
export function needsMfaCode(user, token) {
  return hasVerifiedTotp(user) && tokenClaims(token)?.aal !== 'aal2';
}
