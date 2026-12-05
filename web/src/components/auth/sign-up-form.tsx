'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useRouter } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { ArrowRight, Check, Loader2 } from 'lucide-react';
import { OAuthButtons } from '@/components/auth/oauth-buttons';
import { OrDivider } from '@/components/auth/or-divider';
import { siteConfig } from '@/config/site';
import { track } from '@/lib/analytics';
import { stripInviteParams } from '@/lib/analytics-privacy';
import { cn } from '@/lib/utils';

/**
 * The sign-up form, top to bottom (the approved mockup, 2026-11-30): Google
 * and GitHub, "or", the e-mail form with Create account last, "No credit card
 * needed to start" while the free trial starts without one (2026-12-04), then
 * the terms. The language is picked with the page's language button
 * (AuthShell), no longer in the form.
 */
export function SignUpForm({
  noCardNeeded = false,
}: {
  /** The free trial starts without a card here (cloud, NO_CARD_TRIAL on). */
  noCardNeeded?: boolean;
}) {
  const t = useTranslations('auth');
  const router = useRouter();
  const searchParams = useSearchParams();
  // An invitation link's address and way back are read once: the link's token
  // and the invited address then leave the address bar (history, replays).
  const [invitedEmail] = useState(() => searchParams.get('email') ?? '');
  const [nextPath] = useState(() => searchParams.get('next'));
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState(invitedEmail);
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    const clean = stripInviteParams(window.location.href);
    if (clean) window.history.replaceState(null, '', clean);
  }, []);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    if (password.length < 8) {
      toast.error(t('errors.passwordTooShort'));
      return;
    }

    setIsLoading(true);
    const supabase = createClient();

    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
        },
      },
    });

    if (error) {
      toast.error(t('errors.generic'));
      setIsLoading(false);
      return;
    }

    track('signup_completed', { source: 'email' });

    toast.success(t('verificationEmailSent'));
    const nextQuery = nextPath ? `&next=${encodeURIComponent(nextPath)}` : '';
    router.push(`/sign-in?verified=pending${nextQuery}`);
  }

  return (
    <div className="space-y-5">
      <OAuthButtons next={nextPath} intent="signUp" />
      <OrDivider label={t('or')} />

      <form onSubmit={handleSubmit} className="space-y-4">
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
            className="h-11"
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
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
            aria-describedby="email-hint"
            disabled={isLoading || Boolean(invitedEmail)}
            className="h-11"
          />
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
            disabled={isLoading}
            className="h-11"
          />
          <p
            className={cn(
              'flex items-center gap-2 text-sm transition-colors',
              password.length >= 8 ? 'text-muted-foreground' : 'text-muted-foreground/70',
            )}
          >
            <Check
              className={cn(
                'h-4 w-4',
                password.length >= 8 ? 'text-emerald-500' : 'text-muted-foreground/40',
              )}
            />
            {t('passwordRuleLength')}
          </p>
        </div>

        <Button type="submit" className="h-11 w-full text-base" disabled={isLoading}>
          {isLoading ? (
            <>
              <Loader2 className="me-2 h-4 w-4 animate-spin" />
              {t('signingUp')}
            </>
          ) : (
            <>
              {t('createAccount')}
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </Button>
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
