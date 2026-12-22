import { useTranslations } from 'next-intl';
import { SignUpForm } from '@/components/auth/sign-up-form';
import { AuthShell, AuthTitleLink } from '@/components/auth/auth-shell';
import { NewUserTheme } from '@/components/theme/new-user-theme';
import { getSignUpLanguageState } from '@/lib/i18n/sign-up-language';
import { isCloud } from '@/config/plans';
import { noCardTrialOn } from '@/lib/billing/no-card-trial';
import { AdClickCapture } from '@/components/analytics/ad-click-capture';

export default async function SignUpPage() {
  return (
    <SignUpView
      languages={await getSignUpLanguageState()}
      noCardNeeded={isCloud() && noCardTrialOn()}
      captureAdClick={isCloud()}
    />
  );
}

function SignUpView({
  languages,
  noCardNeeded,
  captureAdClick,
}: {
  languages: Awaited<ReturnType<typeof getSignUpLanguageState>>;
  noCardNeeded: boolean;
  captureAdClick: boolean;
}) {
  const t = useTranslations('auth');

  return (
    <>
      {/* Before the page: a new person starts on the light theme (config/theme.ts). */}
      <NewUserTheme />
      {/* The ad click www put on the link, kept for the account (cloud only). */}
      {captureAdClick && <AdClickCapture />}
      <AuthShell
        title={t('signUpTitle')}
        subtitle={t.rich('hasAccountLine', {
          link: (chunks) => <AuthTitleLink href="/sign-in">{chunks}</AuthTitleLink>,
        })}
        languages={languages}
        backdrop="agent"
      >
        <SignUpForm noCardNeeded={noCardNeeded} />
      </AuthShell>
    </>
  );
}
