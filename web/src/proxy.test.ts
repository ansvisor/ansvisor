import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { siteConfig } from '@/config/site';

/**
 * A signed-out visitor of a dashboard page goes to sign-in with the page as
 * `?next=`, query included, so signing in brings them back to it — an
 * e-mail's "Open AI Traffic" button, say.
 */

// The locale routing isn't what's tested here (and its ESM build doesn't load in Vitest).
// It keeps the request it is given, for the headers the page would read.
const seen = vi.hoisted(() => ({ headers: null as Headers | null }));
vi.mock('next-intl/middleware', () => ({
  default: () => (request: NextRequest) => {
    seen.headers = new Headers(request.headers);
    return NextResponse.next();
  },
}));
const session = vi.hoisted(() => ({
  user: null as { id: string; factors?: { factor_type: string; status: string }[] } | null,
  aal: 'aal1',
  organizationId: 'org-1' as string | null,
}));
vi.mock('@/lib/supabase/middleware', () => ({
  updateSession: async () => ({
    supabaseResponse: NextResponse.next(),
    user: session.user,
    supabase: {
      auth: {
        getSession: async () => ({
          data: { session: { access_token: `h.${btoa(JSON.stringify({ aal: session.aal }))}.s` } },
        }),
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { organization_id: session.organizationId },
              error: null,
            }),
          }),
        }),
      }),
    },
  }),
}));

// The IP allowlist (#3491): whether the workspace lets this address in.
const ip = vi.hoisted(() => ({
  allowed: true,
  refusals: [] as { userId: string | null; via: string }[],
}));
vi.mock('@/lib/ip-allowlist/access', () => ({
  ipAccessForUser: async () =>
    ip.allowed ? { allowed: true } : { allowed: false, organizationId: 'org-1', ip: null },
  logIpRefusal: async (_refusal: unknown, entry: { userId: string | null; via: string }) => {
    ip.refusals.push(entry);
  },
}));

const { proxy } = await import('./proxy');

describe('the public demo (#3839)', () => {
  it('opens for a signed-out visitor, with and without the locale prefix', async () => {
    for (const path of ['/demo', '/en/demo', '/demo?utm_source=www']) {
      const res = await proxy(new NextRequest(`https://app.example.com${path}`));
      expect(res.status, path).toBe(200);
      expect(res.headers.get('location'), path).toBeNull();
    }
  });

  it('opens nothing else: the dashboard still asks for sign-in, one named after the demo too', async () => {
    for (const path of [
      '/dashboard',
      '/dashboard/demo',
      '/dashboard/insights',
      '/dashboard/prompts',
      '/dashboard/competitors',
      '/dashboard/citations',
      '/dashboard/action-center',
      '/en/dashboard/settings',
    ]) {
      const res = await proxy(new NextRequest(`https://app.example.com${path}`));
      expect(res.status, path).toBe(307);
      expect(new URL(res.headers.get('location')!).pathname, path).toBe('/sign-in');
    }
  });
});

/**
 * The picture a shared link shows: app/opengraph-image.tsx, outside [locale].
 * The locale routing would rewrite it to a page that doesn't exist (a 404).
 */
describe('the share image', () => {
  const image = 'https://app.example.com/opengraph-image';
  const passesUntouched = async (request: NextRequest) => {
    seen.headers = null;
    const res = await proxy(request);
    return res.headers.get('x-middleware-next') === '1' && seen.headers === null;
  };
  afterEach(() => {
    session.user = null;
    ip.allowed = true;
    ip.refusals = [];
  });

  it('is at the address the site config names', () => {
    expect(new URL(siteConfig.ogImage).pathname).toBe('/opengraph-image');
    expect(existsSync(path.join(__dirname, 'app/opengraph-image.tsx'))).toBe(true);
  });

  it('skips the locale routing, with the hash the pages name too, signed in or out', async () => {
    for (const url of [image, `${image}?67a94f60810e3df0`]) {
      expect(await passesUntouched(new NextRequest(url)), url).toBe(true);
      expect(await passesUntouched(new NextRequest(url, { method: 'HEAD' })), url).toBe(true);
    }
    session.user = { id: 'user-1', factors: [{ factor_type: 'totp', status: 'verified' }] };
    ip.allowed = false;
    expect(await passesUntouched(new NextRequest(image))).toBe(true);
  });

  it('lets no other address skip the checks', async () => {
    for (const other of [
      '/opengraph-image/',
      '/opengraph-image/dashboard',
      '/opengraph-image-2',
      '/en/opengraph-image',
      '/demo',
    ]) {
      const request = new NextRequest(`https://app.example.com${other}`);
      expect(await passesUntouched(request), other).toBe(false);
    }
    for (const page of ['/dashboard', '/dashboard/opengraph-image', '/en/dashboard']) {
      const res = await proxy(new NextRequest(`https://app.example.com${page}`));
      expect(res.status, page).toBe(307);
      expect(new URL(res.headers.get('location')!).pathname, page).toBe('/sign-in');
    }
  });

  it('is read only: a server action sent to it meets two-factor and the IP allowlist', async () => {
    const action = () =>
      new NextRequest(image, { method: 'POST', headers: { 'next-action': 'abc' } });
    session.user = { id: 'user-1', factors: [{ factor_type: 'totp', status: 'verified' }] };
    expect((await proxy(action())).status).toBe(401);
    session.user = { id: 'user-2' };
    ip.allowed = false;
    expect((await proxy(action())).status).toBe(403);
  });
});

describe('the free public tools (#3838)', () => {
  const header = 'x-ansvisor-tool-locale';

  it('open for a signed-out visitor, in the language of the address', async () => {
    for (const [path, locale] of [
      ['/tools/robots-txt-builder', 'en'],
      ['/tools/robots-txt-builder/tr', 'tr'],
      ['/en/tools/robots-txt-builder/pt-br', 'pt-BR'],
    ]) {
      const res = await proxy(
        new NextRequest(`https://app.example.com${path}`, { headers: { [header]: 'de' } }),
      );
      expect(res.status, path).toBe(200);
      expect(res.headers.get('location'), path).toBeNull();
      expect(seen.headers?.get(header), path).toBe(locale);
    }
  });

  it('change no other page: its language is not the address’s, and the dashboard asks for sign-in', async () => {
    await proxy(new NextRequest('https://app.example.com/demo', { headers: { [header]: 'de' } }));
    expect(seen.headers?.get(header)).toBeNull();
    for (const path of ['/dashboard', '/dashboard/tools/robots-txt-builder', '/en/dashboard']) {
      const res = await proxy(new NextRequest(`https://app.example.com${path}`));
      expect(res.status, path).toBe(307);
      expect(new URL(res.headers.get('location')!).pathname, path).toBe('/sign-in');
    }
  });
});

describe('proxy', () => {
  it('sends a signed-out visitor to sign-in with the page they asked for', async () => {
    const res = await proxy(
      new NextRequest('https://app.example.com/dashboard/settings?tab=notifications'),
    );
    expect(res.status).toBe(307);
    const location = new URL(res.headers.get('location')!);
    expect(location.pathname).toBe('/sign-in');
    expect(location.searchParams.get('next')).toBe('/dashboard/settings?tab=notifications');
  });

  it('names the page without its locale prefix', async () => {
    const res = await proxy(new NextRequest('https://app.example.com/en/dashboard/traffic'));
    expect(new URL(res.headers.get('location')!).searchParams.get('next')).toBe(
      '/dashboard/traffic',
    );
  });

  it('opens the landing a signed-in person chose from the app’s address and the sign-in pages', async () => {
    session.user = { id: 'user-1' };
    try {
      for (const url of [
        'https://app.example.com/',
        'https://app.example.com/sign-in',
        'https://app.example.com/en/sign-up',
      ]) {
        const res = await proxy(new NextRequest(url));
        const location = new URL(res.headers.get('location')!);
        expect(`${location.pathname}${location.search}`, url).toBe('/dashboard?start=1');
      }
    } finally {
      session.user = null;
    }
    // Signed out, the app's address is the sign-in page, as before.
    const res = await proxy(new NextRequest('https://app.example.com/'));
    expect(new URL(res.headers.get('location')!).pathname).toBe('/sign-in');
  });

  it('keeps an ad click on the way from the app’s address to sign-in', async () => {
    const res = await proxy(
      new NextRequest('https://app.example.com/?gclid=Cj0_abc&_gl=1*x9*_ga*MTE&ft_src=google'),
    );
    const location = new URL(res.headers.get('location')!);
    expect(location.pathname).toBe('/sign-in');
    expect(location.searchParams.get('gclid')).toBe('Cj0_abc');
    expect(location.searchParams.get('_gl')).toBe('1*x9*_ga*MTE');
    expect(location.searchParams.get('ft_src')).toBe('google');
  });
});

/**
 * Agent Chat's old addresses (CHAT-01 item 2): with the new Chat on for the
 * person's workspace, a 301 to the matching /dashboard/chat address, query
 * kept; with it off, the old page as today.
 */
describe('proxy: the old Agent addresses', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    session.user = null;
    session.organizationId = 'org-1';
  });

  it('moves them to Chat with a 301, query kept, where the new Chat is on', async () => {
    vi.stubEnv('CHAT_AGENTIC', 'true');
    vi.stubEnv('CHAT_AGENTIC_ORGS', 'org-1');
    session.user = { id: 'user-1' };
    const res = await proxy(new NextRequest('https://app.example.com/en/dashboard/agent/x1?q=a'));
    expect(res.status).toBe(301);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const location = new URL(res.headers.get('location')!);
    expect(location.pathname).toBe('/dashboard/chat/x1');
    expect(location.search).toBe('?q=a');
  });

  it('leaves them alone while the new Chat is off, or off for this workspace', async () => {
    session.user = { id: 'user-1' };
    expect(
      (await proxy(new NextRequest('https://app.example.com/dashboard/agent'))).status,
    ).not.toBe(301);
    vi.stubEnv('CHAT_AGENTIC', 'true');
    vi.stubEnv('CHAT_AGENTIC_ORGS', 'org-2');
    expect(
      (await proxy(new NextRequest('https://app.example.com/dashboard/agent'))).status,
    ).not.toBe(301);
  });

  it('sends a signed-out visitor to sign-in first', async () => {
    vi.stubEnv('CHAT_AGENTIC', 'true');
    const res = await proxy(new NextRequest('https://app.example.com/dashboard/agent'));
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get('location')!).pathname).toBe('/sign-in');
  });
});
/**
 * The IP allowlist (#3491): a signed-in person whose workspace doesn't allow
 * their network gets the page that says so; a server action or the app's own
 * /api route a 403. The page itself, and routes with their own check, stay open.
 */
describe('proxy: the IP allowlist', () => {
  afterEach(() => {
    session.user = null;
    ip.allowed = true;
    ip.refusals = [];
  });

  const withSession = (url: string, init?: ConstructorParameters<typeof NextRequest>[1]) => {
    const req = new NextRequest(url, init);
    req.cookies.set('sb-abc-auth-token', 'x');
    return req;
  };

  it('sends a dashboard page to the blocked page, and logs it', async () => {
    session.user = { id: 'user-1' };
    ip.allowed = false;
    const res = await proxy(new NextRequest('https://app.example.com/dashboard/prompts'));
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get('location')!).pathname).toBe('/network-blocked');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(ip.refusals).toEqual([{ userId: 'user-1', via: 'dashboard' }]);
  });

  it('answers a server action with a 403', async () => {
    session.user = { id: 'user-1' };
    ip.allowed = false;
    const res = await proxy(
      new NextRequest('https://app.example.com/dashboard', {
        method: 'POST',
        headers: { 'next-action': 'abc' },
      }),
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'ip_not_allowed' });
  });

  it('leaves the blocked page open, and lets a listed address through', async () => {
    session.user = { id: 'user-1' };
    ip.allowed = false;
    const blocked = await proxy(new NextRequest('https://app.example.com/network-blocked'));
    expect(blocked.headers.get('location')).toBeNull();
    ip.allowed = true;
    const ok = await proxy(new NextRequest('https://app.example.com/dashboard/prompts'));
    expect(ok.headers.get('location')).toBeNull();
  });

  it("refuses the app's own /api route with the session, not one with its own check", async () => {
    session.user = { id: 'user-1' };
    ip.allowed = false;
    const own = await proxy(withSession('https://app.example.com/api/brands'));
    expect(own.status).toBe(403);
    for (const url of [
      'https://app.example.com/api/v1/brands',
      'https://app.example.com/api/mcp',
      'https://app.example.com/api/scim/v2/Users',
    ]) {
      const res = await proxy(withSession(url));
      expect(res.status, url).toBe(200);
    }
    // No session cookie: an API key or another server, left to the route.
    const keyed = await proxy(new NextRequest('https://app.example.com/api/brands'));
    expect(keyed.status).toBe(200);
  });
});

describe('proxy: two-factor (#3482)', () => {
  const withApp = { id: 'user-1', factors: [{ factor_type: 'totp', status: 'verified' }] };
  afterEach(() => {
    session.user = null;
    session.aal = 'aal1';
  });

  it('sends a session that has not entered its code to the code page, and back after', async () => {
    session.user = withApp;
    const res = await proxy(new NextRequest('https://app.example.com/dashboard/traffic?x=1'));
    expect(res.status).toBe(307);
    const location = new URL(res.headers.get('location')!);
    expect(location.pathname).toBe('/two-factor');
    expect(location.searchParams.get('next')).toBe('/dashboard/traffic?x=1');
  });

  it('refuses its server actions with mfa_required', async () => {
    session.user = withApp;
    const res = await proxy(
      new NextRequest('https://app.example.com/dashboard', {
        method: 'POST',
        headers: { 'next-action': 'abc' },
      }),
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ code: 'mfa_required' });
  });

  it('takes the level of an API call from the checked session, never from a cookie as sent', async () => {
    session.user = withApp;
    const says = (aal: string) =>
      `base64-${btoa(JSON.stringify({ access_token: `h.${btoa(JSON.stringify({ aal }))}.s` }))}`;
    const call = (path: string) =>
      proxy(
        new NextRequest(`https://app.example.com${path}`, {
          headers: {
            cookie: `sb-other-auth-token=${says('aal2')}; sb-app-auth-token=${says('aal1')}`,
          },
        }),
      );
    // One the IP allowlist checks, and one it leaves alone.
    for (const path of ['/api/keys', '/api/oauth/connections']) {
      const res = await call(path);
      expect(res.status, path).toBe(401);
      expect(await res.json(), path).toMatchObject({ code: 'mfa_required' });
    }
    session.aal = 'aal2';
    for (const path of ['/api/keys', '/api/oauth/connections']) {
      expect((await call(path)).status, path).toBe(200);
    }
  });

  it('keeps the code page open, and lets an aal2 session or a person without an app through', async () => {
    session.user = withApp;
    expect((await proxy(new NextRequest('https://app.example.com/two-factor'))).status).toBe(200);
    const goesTo = async () =>
      (await proxy(new NextRequest('https://app.example.com/dashboard'))).headers.get('location') ??
      '';
    session.aal = 'aal2';
    expect(await goesTo()).not.toContain('/two-factor');
    session.aal = 'aal1';
    session.user = { id: 'user-2' };
    expect(await goesTo()).not.toContain('/two-factor');
  });
});
