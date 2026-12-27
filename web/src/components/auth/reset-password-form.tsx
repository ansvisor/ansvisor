'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';
import { PasswordInput } from '@/components/ui/password-input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { AUTH_FIELD } from '@/components/auth/auth-field';
import { AuthSubmitButton } from '@/components/auth/auth-submit-button';
import { useTypedEarly } from '@/hooks/use-typed-early';

export function ResetPasswordForm() {
  const t = useTranslations('auth');
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const form = useTypedEarly({ password: setPassword, confirmPassword: setConfirm });
  const [isLoading, setIsLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    if (password.length < 8) {
      toast.error(t('errors.passwordTooShort'));
      return;
    }

    if (password !== confirm) {
      toast.error(t('errors.passwordMismatch'));
      return;
    }

    setIsLoading(true);
    const supabase = createClient();

    const { error } = await supabase.auth.updateUser({ password });

    if (error) {
      toast.error(t('errors.generic'));
      setIsLoading(false);
      return;
    }

    toast.success(t('passwordUpdated'));
    await supabase.auth.signOut();
    router.push('/sign-in');
    router.refresh();
  }

  return (
    <form ref={form} onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="password">{t('newPassword')}</Label>
        <PasswordInput
          id="password"
          placeholder={t('passwordPlaceholder')}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          autoComplete="new-password"
          disabled={isLoading}
          className={AUTH_FIELD}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="confirmPassword">{t('confirmPassword')}</Label>
        <PasswordInput
          id="confirmPassword"
          placeholder={t('passwordPlaceholder')}
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          required
          autoComplete="new-password"
          disabled={isLoading}
          className={AUTH_FIELD}
        />
      </div>

      <AuthSubmitButton
        state={isLoading ? 'loading' : 'idle'}
        filled={Boolean(password && confirm)}
        loadingLabel={t('updatingPassword')}
      >
        {t('updatePassword')}
      </AuthSubmitButton>
    </form>
  );
}
