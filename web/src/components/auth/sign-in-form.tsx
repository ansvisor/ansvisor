'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useRouter, Link } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { ArrowRight, Building2, Info } from 'lucide-react';
import { OAuthButtons, rememberNext } from '@/components/auth/oauth-buttons';
import { OrDivider } from '@/components/auth/or-divider';
import { AUTH_FIELD, type AuthSubmitState } from '@/components/auth/auth-field';
import { AuthSubmitButton } from '@/components/auth/auth-submit-button';
import { useTypedEarly } from '@/hooks/use-typed-early';
import { track } from '@/lib/analytics';
import { signInNextPath } from '@/lib/auth-next';
import { emailDomain } from '@/lib/sso';
import { MFA_VERIFY_PATH } from '@/lib/mfa/gate';

/** How long typing pauses before the e-mail's domain is looked up. */
const SSO_LOOKUP_MS = 350;

/** Does this domain sign in with a company account (POST /api/auth/sso)? */
async function domainHasSso(domain: string): Promise<boolean> {
  try {
    const res = await fetch('/api/auth/sso', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domain }),
    });
    if (!res.ok) return false;
    return Boolean(((await res.json()) as { sso?: unknown }).sso);
  } catch {
    return false;
  }
}

/** The sign-in page's `?error=` from a company sign-in that came back (auth callback). */
const SSO_ERRORS = {
  sso: 'failed',
  sso_seats: 'seats',
  sso_required: 'required',
  sso_removed: 'removed',
} as const;

/**
 * The log-in form, top to bottom (the approved mockup, 2026-11-30): Google
 * and GitHub, "or", then e-mail and password with Log in last.
 *
 * Company sign-in (SAML SSO, 00639; the approved mockup, 2026-12-16): no
 * extra button. When the e-mail typed is on a domain with company sign-in,
 * the password gives way to "Continue with company account", which opens
 * the company's own sign-in page. A quiet link under Log in does the same
 * for someone who goes looking for SSO.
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
  const form = useTypedEarly({ email: setEmail, password: setPassword });
  const [state, setState] = useState<AuthSubmitState>('idle');
  const isLoading = state !== 'idle';
  // Company sign-in: the domain found to have it, the domain last looked up,
  // and whether the person chose "Continue with company account" below.
  const [ssoDomain, setSsoDomain] = useState<string | null>(null);
  const [checkedDomain, setCheckedDomain] = useState<string | null>(null);
  const [ssoChosen, setSsoChosen] = useState(false);
  const lookup = useRef(0);
  const domain = emailDomain(email);
  const ssoError = SSO_ERRORS[searchParams.get('error') as keyof typeof SSO_ERRORS];

  useEffect(() => {
    // An old answer stays but no longer counts: both are compared with the domain typed now.
    if (!domain) return;
    const id = ++lookup.current;
    const timer = setTimeout(async () => {
      const sso = await domainHasSso(domain);
      // Only the answer for what is still typed counts.
      if (id !== lookup.current) return;
      setCheckedDomain(domain);
      setSsoDomain(sso ? domain : null);
    }, SSO_LOOKUP_MS);
    return () => clearTimeout(timer);
  }, [domain]);

  const ssoFound = ssoDomain !== null && ssoDomain === domain;
  const showSso = ssoFound || ssoChosen;
  const noSso = ssoChosen && !ssoFound && domain !== null && checkedDomain === domain;

  async function startSso() {
    if (!domain) return;
    setState('loading');
    if (!ssoFound && !(await domainHasSso(domain))) {
      setCheckedDomain(domain);
      setState('idle');
      return;
    }
    rememberNext(searchParams.get('next') ? nextPath : null);
    const supabase = createClient();
    const { data, error } = await supabase.auth.signInWithSSO({
      domain,
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error || !data?.url) {
      toast.error(t('sso.errors.start'));
      setState('idle');
      return;
    }
    track('signin_started', { source: 'sso' });
    window.location.assign(data.url);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (showSso) {
      await startSso();
      return;
    }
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

    // Two-factor (#3482): with an authenticator, its code comes first.
    const { data: level } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (level?.nextLevel === 'aal2' && level.currentLevel !== 'aal2') {
      router.push(`${MFA_VERIFY_PATH}?next=${encodeURIComponent(nextPath)}`);
      return;
    }

    router.push(nextPath);
    router.refresh();
  }

  return (
    <div className="space-y-5">
      {ssoError ? (
        <p
          role="alert"
          className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {t(`sso.errors.${ssoError}`)}
        </p>
      ) : null}
      <OAuthButtons next={searchParams.get('next') ? nextPath : null} intent="logIn" />
      <OrDivider label={t('or')} />

      <form ref={form} onSubmit={handleSubmit} className="space-y-4">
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

        {showSso ? (
          noSso ? (
            <p
              role="status"
              className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
            >
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {t('sso.noSso', { domain: domain ?? '' })}
            </p>
          ) : ssoFound ? (
            <p
              role="status"
              data-slot="sso-found"
              className="flex gap-2 rounded-lg border bg-muted/40 px-3 py-2.5 text-sm"
            >
              <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              {t('sso.found', { domain: ssoDomain ?? '' })}
            </p>
          ) : null
        ) : (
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
        )}

        {showSso ? (
          <AuthSubmitButton
            state={state}
            filled={domain !== null && !noSso}
            loadingLabel={t('sso.opening')}
            doneLabel={t('sso.opening')}
          >
            {t('sso.continue')}
            <ArrowRight className="h-4 w-4" />
          </AuthSubmitButton>
        ) : (
          <AuthSubmitButton
            state={state}
            filled={Boolean(email && password)}
            loadingLabel={t('loggingIn')}
            doneLabel={t('signedIn')}
          >
            {t('logIn')}
            <ArrowRight className="h-4 w-4" />
          </AuthSubmitButton>
        )}

        <div className="text-center">
          {ssoFound ? (
            <button
              type="button"
              onClick={() => {
                setEmail('');
                setSsoChosen(false);
              }}
              className="text-sm text-muted-foreground underline-offset-4 hover:text-primary hover:underline"
            >
              {t('sso.otherEmail')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setSsoChosen((on) => !on)}
              className="text-sm text-muted-foreground underline-offset-4 hover:text-primary hover:underline"
            >
              {ssoChosen ? t('sso.withPassword') : t('sso.link')}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
