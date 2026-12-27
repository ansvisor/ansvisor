'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Link, useRouter } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { ArrowRight, Check } from 'lucide-react';
import { OAuthButtons } from '@/components/auth/oauth-buttons';
import { OrDivider } from '@/components/auth/or-divider';
import { AUTH_FIELD, passwordStrength, type AuthSubmitState } from '@/components/auth/auth-field';
import { AuthSubmitButton } from '@/components/auth/auth-submit-button';
import { useTypedEarly } from '@/hooks/use-typed-early';
import { siteConfig } from '@/config/site';
import { track } from '@/lib/analytics';
import { stripInviteParams } from '@/lib/analytics-privacy';
import {
  SIGNUP_AD_CLICK_KEY,
  adClickCookieIn,
  adClickCookieValue,
  adClickFromCookie,
} from '@/lib/ga4/config';
import {
  FROM_PARAM,
  SIGNUP_FROM_TOOL_KEY,
  fromToolInCookies,
  importToolById,
  keepFromTool,
  stripUnknownFrom,
} from '@/lib/signup-from';
import { FromToolLine } from '@/components/onboarding/from-tool-line';
import { cn } from '@/lib/utils';

/**
 * The sign-up form, top to bottom (the approved mockup, 2026-11-30): Google
 * and GitHub, "or", the e-mail form with Create account last, "No credit card
 * needed to start" while the free trial starts without one (2026-12-04), then
 * the terms. The language is picked with the page's language button
 * (AuthShell), no longer in the form.
 *
 * From a compare page (`?from=<tool>`, #3842) a line above names the tool
 * whose prompts setup will offer to bring; never on an invitation.
 *
 * An address that already has an account gets no e-mail: Supabase answers as
 * if it signed up (no error) but sends nothing, and gives the user no
 * identities. The form then says the account exists, with Log in and a
 * password reset, instead of "we sent you an e-mail" (owner, 2026-12-14). An
 * address signed up but never confirmed does get the e-mail again.
 */
export function SignUpForm({
  noCardNeeded = false,
}: {
  /** The free trial starts without a card here (cloud, NO_CARD_TRIAL on). */
  noCardNeeded?: boolean;
}) {
  const t = useTranslations('auth');
  const tBring = useTranslations('onboarding.bring');
  const router = useRouter();
  const searchParams = useSearchParams();
  // An invitation link's address and way back are read once: the link's token
  // and the invited address then leave the address bar (history, replays).
  const [invitedEmail] = useState(() => searchParams.get('email') ?? '');
  const [nextPath] = useState(() => searchParams.get('next'));
  const [invited] = useState(
    () => Boolean(invitedEmail) || searchParams.has('invite') || /\/invite\//.test(nextPath ?? ''),
  );
  const [fromTool] = useState(() =>
    invited ? null : importToolById(searchParams.get(FROM_PARAM)),
  );
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState(invitedEmail);
  const [password, setPassword] = useState('');
  const form = useTypedEarly({ fullName: setFullName, email: setEmail, password: setPassword });
  const [state, setState] = useState<AuthSubmitState>('idle');
  // The address typed already has an account: no e-mail was sent.
  const [accountExists, setAccountExists] = useState(false);
  const isLoading = state !== 'idle';
  const strength = passwordStrength(password);

  useEffect(() => {
    const clean = stripInviteParams(window.location.href);
    if (clean) window.history.replaceState(null, '', clean);
    const known = stripUnknownFrom(window.location.href);
    if (known) window.history.replaceState(null, '', known);
    // An invited person sets up no brand: a tool kept from an earlier visit goes.
    if (fromTool || invited) keepFromTool(fromTool);
  }, [fromTool, invited]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    if (password.length < 8) {
      toast.error(t('errors.passwordTooShort'));
      return;
    }

    setState('loading');
    setAccountExists(false);
    const supabase = createClient();

    // The ad click kept on this browser (AdClickCapture) goes with the
    // account too, for a confirmation link opened in another browser.
    const adClick = adClickFromCookie(adClickCookieIn(document.cookie));
    const tool = invited ? null : (fromTool ?? fromToolInCookies(document.cookie));
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
          ...(adClick ? { [SIGNUP_AD_CLICK_KEY]: adClickCookieValue(adClick) } : {}),
          ...(tool ? { [SIGNUP_FROM_TOOL_KEY]: tool.id } : {}),
        },
      },
    });

    if (error) {
      toast.error(t('errors.generic'));
      setState('idle');
      return;
    }

    if (data?.user?.identities?.length === 0) {
      setAccountExists(true);
      setState('idle');
      return;
    }

    track('signup_completed', { source: 'email' });
    setState('done');

    toast.success(t('verificationEmailSent'));
    const nextQuery = nextPath ? `&next=${encodeURIComponent(nextPath)}` : '';
    router.push(`/sign-in?verified=pending${nextQuery}`);
  }

  return (
    <div className="space-y-5">
      {fromTool && (
        <FromToolLine className="rounded-[14px] bg-muted/50">
          <span className="font-medium text-foreground">
            {tBring('fromTool', { tool: fromTool.name })}
          </span>{' '}
          {tBring('body')}
        </FromToolLine>
      )}
      <OAuthButtons next={nextPath} intent="signUp" />
      <OrDivider label={t('or')} />

      <form ref={form} onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="fullName">{t('fullName')}</Label>
          <Input
            id="fullName"
            type="text"
            placeholder={t('fullNamePlaceholder')}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
            autoComplete="name"
            disabled={isLoading}
            className={AUTH_FIELD}
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-3">
            <Label htmlFor="email">{t('email')}</Label>
            {/* A suggestion only: any address can sign up. */}
            <p id="email-hint" className="text-xs text-muted-foreground">
              {t('workEmailSuggested')}
            </p>
          </div>
          <Input
            id="email"
            type="email"
            placeholder={t('emailPlaceholder')}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setAccountExists(false);
            }}
            required
            autoComplete="email"
            aria-describedby="email-hint"
            disabled={isLoading || Boolean(invitedEmail)}
            className={AUTH_FIELD}
          />
          {accountExists && (
            <p role="alert" data-slot="account-exists" className="text-sm text-foreground">
              {t.rich('emailAlreadyRegistered', {
                login: (chunks) => (
                  <Link
                    href={nextPath ? `/sign-in?next=${encodeURIComponent(nextPath)}` : '/sign-in'}
                    className="font-medium underline underline-offset-4"
                  >
                    {chunks}
                  </Link>
                ),
                reset: (chunks) => (
                  <Link
                    href="/forgot-password"
                    className="font-medium underline underline-offset-4"
                  >
                    {chunks}
                  </Link>
                ),
              })}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="password">{t('password')}</Label>
          <PasswordInput
            id="password"
            placeholder={t('passwordPlaceholder')}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="new-password"
            aria-describedby="password-rule"
            disabled={isLoading}
            className={AUTH_FIELD}
          />
          {/* A hint only: the 8-character rule below is the one enforced. */}
          <div
            role="meter"
            aria-label={t('passwordStrength')}
            aria-valuemin={0}
            aria-valuemax={4}
            aria-valuenow={strength}
            className="flex gap-1 pt-0.5"
          >
            {[1, 2, 3, 4].map((bar) => (
              <span
                key={bar}
                className={cn(
                  'h-[3px] flex-1 rounded-full transition-colors duration-200',
                  bar > strength ? 'bg-border' : strength === 4 ? 'bg-gold' : 'bg-foreground',
                )}
              />
            ))}
          </div>
          <p id="password-rule" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Check
              className={cn(
                'h-4 w-4',
                password.length >= 8 ? 'text-emerald-500' : 'text-muted-foreground/40',
              )}
              aria-hidden
            />
            {t('passwordRuleLength')}
          </p>
        </div>

        <AuthSubmitButton
          state={state}
          filled={Boolean(fullName && email && password)}
          loadingLabel={t('signingUp')}
          doneLabel={t('accountCreated')}
        >
          {t('createAccount')}
          <ArrowRight className="h-4 w-4" />
        </AuthSubmitButton>
      </form>

      {noCardNeeded && (
        <p
          data-slot="no-card-needed"
          className="flex items-center justify-center gap-1.5 text-[13px] font-medium"
        >
          <Check className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
          {t('noCardNeeded')}
        </p>
      )}

      <p className="text-balance text-center text-[13px] text-muted-foreground">
        {t('termsAgreement')}{' '}
        <a
          href={siteConfig.legal.terms}
          target="_blank"
          rel="noopener noreferrer"
          className="underline-offset-4 hover:text-foreground hover:underline"
        >
          {t('termsOfService')}
        </a>{' '}
        {t('and')}{' '}
        <a
          href={siteConfig.legal.privacy}
          target="_blank"
          rel="noopener noreferrer"
          className="underline-offset-4 hover:text-foreground hover:underline"
        >
          {t('privacyPolicy')}
        </a>
        .
      </p>
    </div>
  );
}
