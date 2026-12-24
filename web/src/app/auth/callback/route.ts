import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { NEXT_COOKIE, nextFromCookie, signInNextPath } from '@/lib/auth-next';
import { ssoProviderIdOf } from '@/lib/sso';
import { joinSsoWorkspace } from '@/lib/sso-join';

/**
 * GET /auth/callback — where GitHub, Google and company (SSO) sign-in come
 * back. Goes on to the page the visitor asked for: `?next=`, or the cookie
 * the sign-in buttons set before leaving (the provider's redirect URL stays
 * the same), and only to a page on this site. With neither, the landing the
 * person chose in Settings › Appearance (signInNextPath).
 *
 * After an SSO sign-in the person is first put in their company's workspace
 * (lib/sso-join.ts). When that can't be done (no seat left, or the company's
 * connection was removed, or their company turned them off by SCIM) they
 * are signed out and told why on the sign-in page, so nobody signed in by
 * SSO ends up making a workspace of their own.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const next = signInNextPath(
    searchParams.get('next') ?? nextFromCookie(request.cookies.get(NEXT_COOKIE)?.value),
  );

  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const providerId = ssoProviderIdOf(data?.user ?? null);
      if (providerId && data?.user) {
        let outcome: Awaited<ReturnType<typeof joinSsoWorkspace>>;
        try {
          outcome = await joinSsoWorkspace(data.user.id, providerId);
        } catch (joinError) {
          console.error('[auth/callback] SSO join failed', joinError);
          outcome = 'no_connection';
        }
        if (outcome === 'seats' || outcome === 'no_connection' || outcome === 'deactivated') {
          await supabase.auth.signOut();
          const reason =
            outcome === 'seats' ? 'sso_seats' : outcome === 'deactivated' ? 'sso_removed' : 'sso';
          return NextResponse.redirect(`${origin}/sign-in?error=${reason}`);
        }
      }
      const response = NextResponse.redirect(`${origin}${next}`);
      response.cookies.delete(NEXT_COOKIE);
      return response;
    }
  }

  return NextResponse.redirect(`${origin}/sign-in?error=auth`);
}
