'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { createClient } from '@/lib/supabase/client';
import { NEXT_COOKIE, NEXT_COOKIE_MAX_AGE, safeNextPath } from '@/lib/auth-next';
import { Button } from '@/components/ui/button';
import { AUTH_OAUTH_BUTTON } from '@/components/auth/auth-field';
import { Loader2 } from 'lucide-react';

function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z" />
    </svg>
  );
}

/** Google's G in one colour, the button's text colour (white on dark), as Resend draws it. */
function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M12 10.2v3.9h5.4c-.2 1.3-1.6 3.8-5.4 3.8-3.2 0-5.9-2.7-5.9-6s2.7-6 5.9-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.3 14.6 2.3 12 2.3 6.6 2.3 2.3 6.6 2.3 12s4.3 9.7 9.7 9.7c5.6 0 9.3-3.9 9.3-9.5 0-.6-.1-1.1-.2-1.6H12z" />
    </svg>
  );
}

type Provider = 'github' | 'google';

/** The buttons in the order they show: Google first, as on the approved mockups. */
const PROVIDERS = [
  { id: 'google', name: 'Google', Icon: GoogleIcon },
  { id: 'github', name: 'GitHub', Icon: GitHubIcon },
] as const satisfies readonly {
  id: Provider;
  name: string;
  Icon: (props: { className?: string }) => React.ReactNode;
}[];

/** Keeps `next` for /auth/callback (10 minutes), or clears an old one when there is none. */
export function rememberNext(next: string | null | undefined) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = next
    ? `${NEXT_COOKIE}=${encodeURIComponent(safeNextPath(next))}; Path=/; Max-Age=${NEXT_COOKIE_MAX_AGE}; SameSite=Lax${secure}`
    : `${NEXT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
}

/**
 * Google and GitHub sign-in, named for the page: "Sign up with …" on sign-up,
 * "Log in with …" on log-in. `next` is the page to come back to: kept in a
 * short-lived cookie for /auth/callback, so the redirect URL the providers
 * and Supabase allow stays exactly the same.
 */
export function OAuthButtons({
  next,
  intent = 'logIn',
}: { next?: string | null; intent?: 'signUp' | 'logIn' } = {}) {
  const t = useTranslations('auth');
  const [loadingProvider, setLoadingProvider] = useState<Provider | null>(null);

  async function handleOAuth(provider: Provider) {
    setLoadingProvider(provider);
    const supabase = createClient();
    rememberNext(next);

    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });

    if (error) {
      setLoadingProvider(null);
    }
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {PROVIDERS.map(({ id, name, Icon }) => (
        <Button
          key={id}
          variant="outline"
          type="button"
          data-provider={id}
          className={AUTH_OAUTH_BUTTON}
          disabled={loadingProvider !== null}
          onClick={() => handleOAuth(id)}
        >
          {loadingProvider === id ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Icon className="h-4 w-4" />
          )}
          {t(intent === 'signUp' ? 'signUpWith' : 'logInWith', { provider: name })}
        </Button>
      ))}
    </div>
  );
}
