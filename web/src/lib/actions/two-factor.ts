'use server';

import { revalidatePath } from 'next/cache';
import { hasVerifiedTotp, isAal2, sessionClaims, type SessionClaims } from '@/lib/mfa/gate';
import {
  RECOVERY_CODE_COUNT,
  hashRecoveryCode,
  newRecoveryCodes,
  normalizeRecoveryCode,
} from '@/lib/mfa/recovery-codes';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * Two-factor authentication (TOTP, #3482), Settings › Profile and the
 * sign-in code page. The authenticator itself is added and checked in the
 * browser with Supabase Auth's MFA API (enroll, challenge, verify), which
 * upgrades the session to aal2. These actions do the rest, for the signed-in
 * person alone (never an id from the page):
 *
 *   * the recovery codes (00679): made once the session is aal2, shown once;
 *   * turning two-factor off, from an aal2 session, unless the workspace
 *     requires it;
 *   * signing in with a recovery code, from a session waiting for its code:
 *     the code is used up and the authenticator removed, so the person sets
 *     it up again on their new phone.
 *
 * Open on every plan and while a workspace is read-only (the person's own
 * account security; subscription-guard-coverage OPEN_ACTIONS).
 */

export interface TwoFactorStatus {
  enabled: boolean;
  /** When the authenticator was added (ISO), for "Added on …". */
  addedAt: string | null;
  /** Recovery codes not used yet. */
  codesLeft: number;
  codesTotal: number;
  /** The workspace requires two-factor: it can't be turned off here. */
  required: boolean;
}

export type RecoveryCodesResult =
  | { ok: true; codes: string[] }
  | { ok: false; reason: 'signed_out' | 'no_factor' | 'code_needed' };

export type TurnOffResult =
  | { ok: true }
  | { ok: false; reason: 'signed_out' | 'code_needed' | 'required' };

export type RecoveryCodeResult = { ok: true } | { ok: false; reason: 'signed_out' | 'invalid' };

interface SignedIn {
  user: {
    id: string;
    factors?: { id: string; status: string; factor_type: string; created_at: string }[];
  };
  claims: SessionClaims | null;
}

/** The signed-in person, checked with Supabase Auth, and their session's claims. */
async function signedIn(): Promise<SignedIn | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  // The same session getUser just checked: its token's level is the session's.
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return { user: user as SignedIn['user'], claims: sessionClaims(session?.access_token) };
}

/** Whether the person's workspace requires two-factor (00679). */
async function workspaceRequires(userId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('organizations!profiles_organization_id_fkey(require_mfa)')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const org = (data as { organizations: { require_mfa: boolean } | null } | null)?.organizations;
  return Boolean(org?.require_mfa);
}

async function codesLeft(userId: string): Promise<number> {
  const { count, error } = await supabaseAdmin
    .from('mfa_recovery_codes')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .is('used_at', null);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/** The person's two-factor: whether it's on, since when, and their codes. */
export async function getTwoFactorStatus(): Promise<TwoFactorStatus | null> {
  const me = await signedIn();
  if (!me) return null;
  const verified = (me.user.factors ?? []).filter(
    (f) => f.status === 'verified' && f.factor_type === 'totp',
  );
  const [left, required] = await Promise.all([
    codesLeft(me.user.id),
    workspaceRequires(me.user.id),
  ]);
  return {
    enabled: verified.length > 0,
    addedAt: verified[0]?.created_at ?? null,
    codesLeft: left,
    codesTotal: RECOVERY_CODE_COUNT,
    required,
  };
}

/**
 * New recovery codes, replacing any earlier ones: right after the
 * authenticator is set up, or from Profile's Regenerate. Only from a session
 * that entered its code (aal2). The codes are returned once.
 */
export async function createRecoveryCodes(): Promise<RecoveryCodesResult> {
  const me = await signedIn();
  if (!me) return { ok: false, reason: 'signed_out' };
  if (!hasVerifiedTotp(me.user)) return { ok: false, reason: 'no_factor' };
  if (!isAal2(me.claims)) return { ok: false, reason: 'code_needed' };

  const codes = newRecoveryCodes();
  const { error: deleteError } = await supabaseAdmin
    .from('mfa_recovery_codes')
    .delete()
    .eq('user_id', me.user.id);
  if (deleteError) throw new Error(deleteError.message);
  const { error } = await supabaseAdmin
    .from('mfa_recovery_codes')
    .insert(codes.map((code) => ({ user_id: me.user.id, code_hash: hashRecoveryCode(code) })));
  if (error) throw new Error(error.message);
  revalidatePath('/dashboard/settings/account');
  return { ok: true, codes };
}

/** Removes every authenticator the person has, and their recovery codes. */
async function removeTwoFactor(user: SignedIn['user']): Promise<void> {
  for (const factor of user.factors ?? []) {
    const { error } = await supabaseAdmin.auth.admin.mfa.deleteFactor({
      id: factor.id,
      userId: user.id,
    });
    if (error) throw new Error(error.message);
  }
  const { error } = await supabaseAdmin.from('mfa_recovery_codes').delete().eq('user_id', user.id);
  if (error) throw new Error(error.message);
}

/**
 * Turns two-factor off: from a session that entered its code just now (the
 * dialog asks for one), and never while the workspace requires it.
 */
export async function turnOffTwoFactor(): Promise<TurnOffResult> {
  const me = await signedIn();
  if (!me) return { ok: false, reason: 'signed_out' };
  if (!isAal2(me.claims)) return { ok: false, reason: 'code_needed' };
  if (await workspaceRequires(me.user.id)) return { ok: false, reason: 'required' };
  await removeTwoFactor(me.user);
  revalidatePath('/dashboard/settings/account');
  return { ok: true };
}

/**
 * Signs in with a recovery code instead of the authenticator's: the code is
 * used up, and the authenticator and the other codes are removed, so the
 * session goes on and the person sets two-factor up again (Profile opens its
 * set-up). A wrong or used code changes nothing.
 */
export async function redeemRecoveryCode(input: string): Promise<RecoveryCodeResult> {
  const me = await signedIn();
  if (!me) return { ok: false, reason: 'signed_out' };
  const code = normalizeRecoveryCode(input);
  if (!code || !hasVerifiedTotp(me.user)) return { ok: false, reason: 'invalid' };

  const { data, error } = await supabaseAdmin
    .from('mfa_recovery_codes')
    .update({ used_at: new Date().toISOString() })
    .eq('user_id', me.user.id)
    .eq('code_hash', hashRecoveryCode(code))
    .is('used_at', null)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) return { ok: false, reason: 'invalid' };

  await removeTwoFactor(me.user);
  return { ok: true };
}
