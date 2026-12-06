'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useRouter, Link } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { ArrowRight } from 'lucide-react';
import { OAuthButtons } from '@/components/auth/oauth-buttons';
import { OrDivider } from '@/components/auth/or-divider';
import { AUTH_FIELD, type AuthSubmitState } from '@/components/auth/auth-field';
import { AuthSubmitButton } from '@/components/auth/auth-submit-button';
import { track } from '@/lib/analytics';
import { signInNextPath } from '@/lib/auth-next';

/**
 * The log-in form, top to bottom (the approved mockup, 2026-11-30): Google
 * and GitHub, "or", then e-mail and password with Log in last.
 */
export function SignInForm() {
  const t = useTranslations('auth');
  const router = useRouter();
  const searchParams = useSearchParams();
  // The page the visitor was on before signing in; only one of ours. With
  // none, the landing the person chose (Settings › Appearance).
  const nextPath = signInNextPath(searchParams.get('next'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [state, setState] = useState<AuthSubmitState>('idle');
  const isLoading = state !== 'idle';

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setState('loading');

    const supabase = createClient();

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      const msg = error.message.toLowerCase();
      if (msg.includes('email not confirmed')) {
        toast.error(t('errors.emailNotConfirmed'));
      } else if (msg.includes('invalid login credentials')) {
        toast.error(t('errors.invalidCredentials'));
      } else {
        toast.error(t('errors.generic'));
      }
      setState('idle');
      return;
    }

    // identify() runs centrally in AuthProvider on the SIGNED_IN auth event,
    // so the form just needs to capture the funnel event.
    track('signin_completed', { source: 'email' });
    setState('done');

    router.push(nextPath);
    router.refresh();
  }

  return (
    <div className="space-y-5">
      <OAuthButtons next={searchParams.get('next') ? nextPath : null} intent="logIn" />
      <OrDivider label={t('or')} />

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email">{t('email')}</Label>
          <Input
            id="email"
            type="email"
            placeholder={t('emailPlaceholder')}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
            disabled={isLoading}
            className={AUTH_FIELD}
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="password">{t('password')}</Label>
            <Link
              href="/forgot-password"
              className="text-sm text-muted-foreground hover:text-primary underline-offset-4 hover:underline"
            >
              {t('forgotPassword')}
            </Link>
          </div>
          <PasswordInput
            id="password"
            placeholder={t('passwordPlaceholder')}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
            disabled={isLoading}
            className={AUTH_FIELD}
          />
        </div>

        <AuthSubmitButton
          state={state}
          filled={Boolean(email && password)}
          loadingLabel={t('loggingIn')}
          doneLabel={t('signedIn')}
        >
          {t('logIn')}
          <ArrowRight className="h-4 w-4" />
        </AuthSubmitButton>
      </form>
    </div>
  );
}
