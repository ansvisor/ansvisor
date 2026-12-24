'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { createClient } from '@/lib/supabase/client';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AUTH_FIELD, type AuthSubmitState } from '@/components/auth/auth-field';
import { AuthSubmitButton } from '@/components/auth/auth-submit-button';
import { redeemRecoveryCode } from '@/lib/actions/two-factor';
import { cn } from '@/lib/utils';

/** Where a recovery code's sign-in goes: Profile, with two-factor's set-up open. */
export const SET_UP_AGAIN_PATH = '/dashboard/settings/account?two-factor=setup';

const LINK = 'text-sm text-muted-foreground underline-offset-4 hover:text-primary hover:underline';

/**
 * The sign-in code step (#3482, the approved mockup, 2026-12-23): the
 * authenticator's 6-digit code, checked with Supabase Auth (the session
 * becomes aal2), or a recovery code instead. "Use a different account"
 * signs out.
 */
export function TwoFactorForm({ next }: { next: string }) {
  const t = useTranslations('auth.twoFactor');
  const [mode, setMode] = useState<'code' | 'recovery'>('code');
  const [value, setValue] = useState('');
  const [state, setState] = useState<AuthSubmitState>('idle');
  const [error, setError] = useState<string | null>(null);
  const recovery = mode === 'recovery';

  function switchMode() {
    setMode(recovery ? 'code' : 'recovery');
    setValue('');
    setError(null);
  }

  async function verifyCode(): Promise<boolean> {
    const supabase = createClient();
    const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
    const factor = factors?.totp.find((f) => f.status === 'verified');
    if (listError || !factor) return false;
    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
      factorId: factor.id,
      code: value.replace(/\s/g, ''),
    });
    return !verifyError;
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setState('loading');
    setError(null);
    try {
      if (recovery) {
        const result = await redeemRecoveryCode(value);
        if (!result.ok) {
          setError(t('errors.recovery'));
          setState('idle');
          return;
        }
        setState('done');
        window.location.assign(SET_UP_AGAIN_PATH);
        return;
      }
      if (!(await verifyCode())) {
        setError(t('errors.code'));
        setState('idle');
        return;
      }
      setState('done');
      // A full load: the next page reads the upgraded session's cookie.
      window.location.assign(next);
    } catch {
      setError(t('errors.generic'));
      setState('idle');
    }
  }

  async function signOut() {
    await createClient().auth.signOut();
    window.location.assign('/sign-in');
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="two-factor-code">{recovery ? t('recoveryLabel') : t('codeLabel')}</Label>
        <Input
          id="two-factor-code"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          inputMode={recovery ? 'text' : 'numeric'}
          autoComplete="one-time-code"
          autoFocus
          required
          maxLength={recovery ? 16 : 7}
          placeholder={recovery ? 'xxxxx-xxxxx' : '123456'}
          aria-invalid={error ? true : undefined}
          disabled={state !== 'idle'}
          className={cn(AUTH_FIELD, 'font-mono tracking-[0.35em]')}
        />
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : recovery ? (
          <p className="text-xs text-muted-foreground">{t('recoveryHint')}</p>
        ) : null}
      </div>
      <AuthSubmitButton
        state={state}
        filled={value.trim().length > 0}
        loadingLabel={t('verifying')}
      >
        {t('verify')}
      </AuthSubmitButton>
      <div className="flex flex-col items-center gap-2 text-center">
        <button type="button" className={LINK} onClick={switchMode}>
          {recovery ? t('useApp') : t('useRecovery')}
        </button>
        <button type="button" className={LINK} onClick={signOut}>
          {t('otherAccount')}
        </button>
      </div>
    </form>
  );
}
