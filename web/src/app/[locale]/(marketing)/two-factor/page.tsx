import { getTranslations } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { AuthShell } from '@/components/auth/auth-shell';
import { TwoFactorForm } from '@/components/auth/two-factor-form';
import { signInNextPath } from '@/lib/auth-next';
import { getSignUpLanguageState } from '@/lib/i18n/sign-up-language';
import { needsMfaCode, sessionClaims } from '@/lib/mfa/gate';
import { createClient } from '@/lib/supabase/server';

/**
 * Two-factor's code step (#3482): where proxy.ts sends a session that
 * signed in with its password alone, for a person with an authenticator.
 * Signed out, to sign-in; a session that needs no code goes on to `next`.
 */
export default async function TwoFactorPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next: nextParam } = await searchParams;
  const next = signInNextPath(nextParam);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/sign-in');
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!needsMfaCode(user, sessionClaims(session?.access_token))) redirect(next);

  const [t, languages] = await Promise.all([
    getTranslations('auth.twoFactor'),
    getSignUpLanguageState(),
  ]);
  return (
    <AuthShell title={t('title')} subtitle={t('subtitle')} languages={languages}>
      <TwoFactorForm next={next} />
    </AuthShell>
  );
}
