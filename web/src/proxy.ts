import createMiddleware from 'next-intl/middleware';
import { type NextRequest, NextResponse } from 'next/server';
import { routing } from '@/i18n/routing';
import { updateSession } from '@/lib/supabase/middleware';
import { START_PATH, nextFromRequest } from '@/lib/auth-next';
import { UI_LOCALE_COOKIE, UI_LOCALE_COOKIE_MAX_AGE } from '@/lib/i18n/ui-locale-cookie';
import { uiLocaleCookieOnSignIn } from '@/lib/i18n/sign-in-locale';
import { chatAgenticForUser, chatPathOfAgentPath } from '@/lib/chat/legacy-route';
import { ipAccessForUser, logIpRefusal } from '@/lib/ip-allowlist/access';
import { clientIpFromHeaders } from '@/lib/ip-allowlist/client-ip';
import { IP_BLOCKED_PATH, IP_REFUSED_CODE } from '@/lib/ip-allowlist/constants';
import { TOOL_LOCALE_HEADER, publicToolAt } from '@/lib/public-tools/tools';
import {
  MFA_REQUIRED,
  MFA_VERIFY_PATH,
  hasVerifiedTotp,
  needsMfaCode,
  openWhilePending,
  sessionClaims,
  type MfaUserLike,
} from '@/lib/mfa/gate';

const intlMiddleware = createMiddleware(routing);

/**
 * The share image the pages' `og:image` names (app/opengraph-image.tsx). It
 * sits outside [locale] and its address has no dot for the matcher to skip,
 * so the locale rewrite would send it to a page that doesn't exist.
 */
const SHARE_IMAGE_PATH = '/opengraph-image';

const protectedPathnames = ['/dashboard'];
const authPathnames = ['/sign-in', '/sign-up'];

function isProtected(pathname: string): boolean {
  return protectedPathnames.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

function isAuthRoute(pathname: string): boolean {
  return authPathnames.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * The app's /api routes the IP allowlist (#3491) leaves to their own checks:
 * the Public API and MCP check it with their key (lib/mcp-auth.ts); MCP
 * sign-in, SCIM, cron, the server's internal calls and webhooks come from
 * other servers; SSO is how a person signs in; the rest are public.
 */
const IP_EXEMPT_API_PREFIXES = [
  '/api/v1',
  '/api/mcp',
  '/api/oauth',
  '/api/scim',
  '/api/cron',
  '/api/internal',
  '/api/auth',
  '/api/public',
  '/api/well-known',
  '/api/stripe/webhook',
];

function ipExemptApi(pathname: string): boolean {
  return IP_EXEMPT_API_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * The interface language cookie (LOC-005) for a person whose cookie is missing
 * or is another person's: their profiles.ui_language (00549), a language they
 * picked while signing up (saved on their profile now), or Automatic. One
 * small read, only until the cookie is set; null when nothing to set.
 */
async function uiLocaleCookieFor(
  request: NextRequest,
  user: { id: string } | null,
  supabase: Awaited<ReturnType<typeof updateSession>>['supabase'] | null,
): Promise<string | null> {
  if (!user || !supabase) return null;
  try {
    return await uiLocaleCookieOnSignIn(
      request.cookies.get(UI_LOCALE_COOKIE)?.value,
      user.id,
      supabase,
    );
  } catch {
    return null;
  }
}

/** Whether a request carries a Supabase session cookie (sb-<project>-auth-token, maybe in parts). */
function hasSessionCookie(request: NextRequest): boolean {
  return request.cookies.getAll().some((c) => /^sb-.+-auth-token(\.\d+)?$/.test(c.name));
}

/**
 * Two-factor (#3482): whether this signed-in session has to enter its
 * authenticator code first (lib/mfa/gate.ts). `user` is the one getUser
 * just checked, so its factors are current; the level is the same session's.
 */
async function pendingMfa(
  user: MfaUserLike | null,
  supabase: Awaited<ReturnType<typeof updateSession>>['supabase'] | null,
): Promise<boolean> {
  // Most people have no authenticator: nothing more to read for them.
  if (!user || !supabase || !hasVerifiedTotp(user)) return false;
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return needsMfaCode(user, sessionClaims(session?.access_token));
}

/** A refused call's answer: 401 with the code the browser reads. */
function mfaRequiredResponse(): NextResponse {
  const response = NextResponse.json(MFA_REQUIRED, { status: 401 });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

/**
 * The web's API routes with a session cookie (the dashboard's own calls):
 * refused while the session waits for its two-factor code (#3482), and with
 * a 403 when the person's workspace IP allowlist (#3491) doesn't hold the
 * address the request came from. A call without the cookie (an API key, a
 * webhook, SCIM, the MCP) goes on untouched; its route checks what it carries.
 */
async function proxyApi(request: NextRequest): Promise<NextResponse> {
  if (!hasSessionCookie(request)) return NextResponse.next();
  const checkIp = !ipExemptApi(request.nextUrl.pathname);
  // A token that says aal2 needs no more two-factor check: the route checks
  // the token itself.
  const token = request.cookies.getAll().find((c) => /^sb-.+-auth-token$/.test(c.name));
  const aal2 = Boolean(token && tokenSaysAal2(token.value));
  if (aal2 && !checkIp) return NextResponse.next();
  let session: Awaited<ReturnType<typeof updateSession>>;
  try {
    session = await updateSession(request);
    if (!aal2 && (await pendingMfa(session.user, session.supabase))) return mfaRequiredResponse();
  } catch {
    // The route reads the session itself and answers 401 without one.
    return NextResponse.next();
  }
  if (checkIp && session.user) {
    const access = await ipAccessForUser(session.user.id, clientIpFromHeaders(request.headers));
    if (!access.allowed) {
      await logIpRefusal(access, { userId: session.user.id, via: 'dashboard' });
      return NextResponse.json(
        {
          error: "Your workspace doesn't allow access from this network",
          code: IP_REFUSED_CODE,
        },
        { status: 403 },
      );
    }
  }
  return session.supabaseResponse;
}

/** Whether an unsplit session cookie's access token says aal2 (base64- or JSON-encoded). */
function tokenSaysAal2(value: string): boolean {
  try {
    const raw = value.startsWith('base64-')
      ? atob(value.slice(7).replace(/-/g, '+').replace(/_/g, '/'))
      : value;
    const parsed = JSON.parse(raw) as { access_token?: string } | null;
    return sessionClaims(parsed?.access_token)?.aal === 'aal2';
  } catch {
    return false;
  }
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname === '/api' || pathname.startsWith('/api/')) return proxyApi(request);

  // The same picture for everyone, read only: this exact address and nothing
  // under or beside it goes on without the checks below.
  if (pathname === SHARE_IMAGE_PATH && (request.method === 'GET' || request.method === 'HEAD')) {
    return NextResponse.next();
  }

  const pathnameWithoutLocale = pathname.replace(/^\/(en)/, '') || '/';

  // A free public tool's language is its address's (lib/public-tools/tools.ts):
  // on this very request, for request.ts. Never the visitor's own header.
  request.headers.delete(TOOL_LOCALE_HEADER);
  const tool = publicToolAt(pathname);
  if (tool) request.headers.set(TOOL_LOCALE_HEADER, tool.locale);

  let supabaseResponse: NextResponse | undefined;
  let user: ({ id: string } & MfaUserLike) | null = null;
  let supabase: Awaited<ReturnType<typeof updateSession>>['supabase'] | null = null;

  try {
    const session = await updateSession(request);
    supabaseResponse = session.supabaseResponse;
    user = session.user;
    supabase = session.supabase;
  } catch {
    // Supabase session refresh failed — continue without auth context
    // so next-intl locale routing still works
  }

  // Signed in, the app's own address and the sign-in pages open the landing
  // the person chose in Settings › Appearance (START_PATH; Open Ansvisor in).
  // Signed out, to sign-in with the query kept: an ad's gclid, Google's _gl
  // and www's ft_* reach the page that keeps them (AdClickCapture).
  if (pathnameWithoutLocale === '/') {
    const target = user ? START_PATH : `/sign-in${request.nextUrl.search}`;
    return NextResponse.redirect(new URL(target, request.url));
  }

  // The pricing page lives on the marketing site (ansvisor.com/pricing) now,
  // not the app subdomain — redirect any stale links / bookmarks so they
  // land on the canonical page instead of 404'ing (#113).
  if (pathnameWithoutLocale === '/pricing') {
    return NextResponse.redirect('https://ansvisor.com/pricing', 302);
  }

  if (isProtected(pathnameWithoutLocale) && !user) {
    // Back to this page after signing in, query included (an e-mail's
    // `?tab=notifications`): `next` is what the sign-in form and the OAuth
    // callback read.
    const signInUrl = new URL('/sign-in', request.url);
    signInUrl.searchParams.set(
      'next',
      nextFromRequest(pathnameWithoutLocale, request.nextUrl.search),
    );
    return NextResponse.redirect(signInUrl);
  }

  // Two-factor (#3482): a session that signed in with its password alone,
  // for a person with an authenticator, enters its code before anything
  // else. Pages go to the code page and come back; server actions and RSC
  // calls are refused (lib/mfa/gate.ts).
  if (user && !openWhilePending(pathnameWithoutLocale) && (await pendingMfa(user, supabase))) {
    if (request.headers.has('next-action') || request.method !== 'GET') {
      return mfaRequiredResponse();
    }
    const verifyUrl = new URL(MFA_VERIFY_PATH, request.url);
    if (isProtected(pathnameWithoutLocale)) {
      verifyUrl.searchParams.set(
        'next',
        nextFromRequest(pathnameWithoutLocale, request.nextUrl.search),
      );
    }
    const response = NextResponse.redirect(verifyUrl);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  }

  if (isAuthRoute(pathnameWithoutLocale) && user) {
    return NextResponse.redirect(new URL(START_PATH, request.url));
  }

  // The IP allowlist (#3491): a signed-in person whose workspace limits
  // where it's opened from, coming from elsewhere, gets the page that says
  // so; a server action or a page's data request a 403. The page itself,
  // signing in and signing out stay open.
  const isRscOrAction = request.headers.has('rsc') || request.headers.has('next-action');
  if (
    user &&
    pathnameWithoutLocale !== IP_BLOCKED_PATH &&
    (isProtected(pathnameWithoutLocale) || isRscOrAction)
  ) {
    const access = await ipAccessForUser(user.id, clientIpFromHeaders(request.headers));
    if (!access.allowed) {
      await logIpRefusal(access, { userId: user.id, via: 'dashboard' });
      if (request.headers.has('next-action')) {
        return NextResponse.json(
          {
            error: "Your workspace doesn't allow access from this network",
            code: IP_REFUSED_CODE,
          },
          { status: 403 },
        );
      }
      const response = NextResponse.redirect(new URL(IP_BLOCKED_PATH, request.url));
      response.headers.set('Cache-Control', 'no-store');
      supabaseResponse?.cookies.getAll().forEach((cookie) => {
        response.cookies.set(cookie.name, cookie.value, cookie);
      });
      return response;
    }
  }

  // Agent Chat's old addresses open the new Chat, where it is on for the
  // person's workspace (CHAT-01 item 2): a 301 to the matching
  // /dashboard/chat address, query kept. Not kept by the browser
  // (no-store), so it stops at once if the flag is turned off again.
  const chatPath = chatPathOfAgentPath(pathnameWithoutLocale);
  if (chatPath && user && supabase) {
    const db = supabase;
    const signedIn = user;
    const on = await chatAgenticForUser(async () => {
      const { data } = await db
        .from('profiles')
        .select('organization_id')
        .eq('id', signedIn.id)
        .maybeSingle();
      return data?.organization_id ?? null;
    }).catch(() => false);
    if (on) {
      const response = NextResponse.redirect(
        new URL(`${chatPath}${request.nextUrl.search}`, request.url),
        301,
      );
      response.headers.set('Cache-Control', 'no-store');
      supabaseResponse?.cookies.getAll().forEach((cookie) => {
        response.cookies.set(cookie.name, cookie.value, cookie);
      });
      return response;
    }
  }

  // Workaround for a Next.js framework issue (vercel/next.js#91723): RSC
  // prefetch/navigation requests and server-action POSTs that go through
  // next-intl's middleware intermittently die server-side with "The router
  // state header was sent but could not be parsed" — and the client then
  // holds its whole server-action queue behind the failed transition, which
  // froze the Prompts page. With a single 'en' locale the only thing the
  // intl middleware does for these requests is the /en rewrite, so do that
  // by hand and skip the intl machinery entirely.
  // The person's language is in a cookie the server reads before it renders:
  // set here once, and on this very request (request.ts reads it below).
  const uiLocaleCookie = await uiLocaleCookieFor(request, user, supabase);
  if (uiLocaleCookie) request.cookies.set(UI_LOCALE_COOKIE, uiLocaleCookie);
  const withUiLocale = <T extends NextResponse>(response: T): T => {
    if (uiLocaleCookie) {
      response.cookies.set(UI_LOCALE_COOKIE, uiLocaleCookie, {
        path: '/',
        maxAge: UI_LOCALE_COOKIE_MAX_AGE,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
      });
    }
    return response;
  };

  if (isRscOrAction) {
    const needsLocalePrefix = !(pathname === '/en' || pathname.startsWith('/en/'));
    const response = needsLocalePrefix
      ? NextResponse.rewrite(new URL(`/en${pathname}${request.nextUrl.search}`, request.url), {
          request,
        })
      : NextResponse.next({ request });
    if (supabaseResponse) {
      supabaseResponse.cookies.getAll().forEach((cookie) => {
        response.cookies.set(cookie.name, cookie.value, cookie);
      });
    }
    return withUiLocale(response);
  }

  const intlResponse = intlMiddleware(request);

  if (supabaseResponse) {
    supabaseResponse.cookies.getAll().forEach((cookie) => {
      intlResponse.cookies.set(cookie.name, cookie.value, cookie);
    });
  }

  return withUiLocale(intlResponse);
}

export const config = {
  // The API routes too, for two-factor and the IP allowlist alone
  // (proxyApi): nothing else here runs for them.
  matcher: ['/api/:path*', '/((?!api|_next|_vercel|.*\\..*).*)'],
};
