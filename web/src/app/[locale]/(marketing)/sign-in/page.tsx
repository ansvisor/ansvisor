import { useTranslations } from 'next-intl';
import { SignInForm } from '@/components/auth/sign-in-form';
import { AuthShell, AuthTitleLink } from '@/components/auth/auth-shell';
import { NewUserTheme } from '@/components/theme/new-user-theme';
import { Clock, Link2, MailCheck } from 'lucide-react';
import { IDLE_SIGNED_OUT_VALUE } from '@/lib/idle-sign-out';
import { mcpOAuthEnabled } from '@/lib/mcp-oauth/config';
import { appForSignIn, type ConsentApp } from '@/lib/mcp-oauth/consent';
import { getSignUpLanguageState } from '@/lib/i18n/sign-up-language';
import { isCloud } from '@/config/plans';
import { AdClickCapture } from '@/components/analytics/ad-click-capture';

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ verified?: string; next?: string; signed_out?: string }>;
}) {
  const params = await searchParams;
  const showVerificationBanner = params.verified === 'pending';
  // Signed out after a period of inactivity (00678, #3486): the workspace's setting.
  const signedOutIdle = params.signed_out === IDLE_SIGNED_OUT_VALUE;
  // On the way to connecting an app (MCP over OAuth): the line names it.
  const [connecting, languages] = await Promise.all([
    mcpOAuthEnabled() ? appForSignIn(params.next) : null,
    getSignUpLanguageState(),
  ]);

  return (
    <SignInView
      showVerificationBanner={showVerificationBanner}
      signedOutIdle={signedOutIdle}
      connecting={connecting}
      languages={languages}
      captureAdClick={isCloud()}
    />
  );
}

function SignInView({
  showVerificationBanner,
  signedOutIdle,
  connecting,
  languages,
  captureAdClick,
}: {
  showVerificationBanner: boolean;
  signedOutIdle: boolean;
  connecting: ConsentApp | null;
  languages: Awaited<ReturnType<typeof getSignUpLanguageState>>;
  captureAdClick: boolean;
}) {
  const t = useTranslations('auth');

  return (
    <>
      {/* Before the page: a browser with no theme yet starts on light
          (config/theme.ts). New and returning people look the same here. */}
      <NewUserTheme />
      {/* An ad click that lands here, where Google can make a new account (cloud only). */}
      {captureAdClick && <AdClickCapture />}
      <AuthShell
        title={t('logInTitle')}
        subtitle={t.rich('noAccountLine', {
          link: (chunks) => <AuthTitleLink href="/sign-up">{chunks}</AuthTitleLink>,
        })}
        languages={languages}
        backdrop="agent"
      >
        {/* The notes about this visit, under the title and before the form. */}
        <div className="flex flex-col gap-6">
          {connecting && <ConnectingBanner app={connecting} />}
          {signedOutIdle && <IdleSignedOutBanner />}
          {showVerificationBanner && <VerificationBanner />}
          <SignInForm />
        </div>
      </AuthShell>
    </>
  );
}

function VerificationBanner() {
  const t = useTranslations('auth');

  return (
    <div className="flex items-start gap-3 rounded-lg border border-blue-200 bg-blue-50 p-4 dark:border-blue-900 dark:bg-blue-950/50">
      <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
      <p className="text-sm text-blue-800 dark:text-blue-300">{t('verificationPending')}</p>
    </div>
  );
}

function IdleSignedOutBanner() {
  const t = useTranslations('auth');

  return (
    <div
      role="status"
      data-slot="idle-signed-out"
      className="flex items-start gap-3 rounded-lg border border-blue-200 bg-blue-50 p-4 dark:border-blue-900 dark:bg-blue-950/50"
    >
      <Clock className="mt-0.5 h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
      <p className="text-sm text-blue-800 dark:text-blue-300">{t('signedOutIdle')}</p>
    </div>
  );
}

function ConnectingBanner({ app }: { app: ConsentApp }) {
  const t = useTranslations('auth');
  const bold = (chunks: React.ReactNode) => <b className="font-semibold">{chunks}</b>;

  return (
    <div
      data-slot="oauth-sign-in-line"
      className="flex items-start gap-3 rounded-lg border border-blue-200 bg-blue-50 p-4 dark:border-blue-900 dark:bg-blue-950/50"
    >
      <Link2 className="mt-0.5 h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
      <p className="text-sm text-blue-800 dark:text-blue-300">
        {app.recognised && app.name
          ? t.rich('oauthSignInLine', { app: app.name, b: bold })
          : t.rich('oauthSignInLineUnchecked', { b: bold })}
      </p>
    </div>
  );
}
