import { act } from 'react';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

/**
 * The log-in form (the approved mockup, 2026-11-30): Google and GitHub, "or",
 * then e-mail and password with Log in last. It still sends a person back to
 * the page they came for (`?next=`, only one of ours), and Forgot password?
 * sits at the end of the Password label row.
 *
 * Company sign-in (00639; the approved mockup, 2026-12-16): no extra
 * button. A work e-mail on a domain with SSO swaps the password for
 * Continue with company account; a quiet link under Log in does the same.
 */

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => router,
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const auth = vi.hoisted(() => ({
  signInWithSSO: vi.fn(
    async (input: unknown): Promise<{ data: { url: string } | null; error: unknown }> => {
      void input;
      return { data: { url: 'https://sirket.okta.test/sso' }, error: null };
    },
  ),
  signInWithPassword: vi.fn(
    async (input: unknown): Promise<{ error: { message: string } | null }> => {
      void input;
      return { error: null };
    },
  ),
  mfa: {
    getAuthenticatorAssuranceLevel: vi.fn(async () => ({
      data: { currentLevel: 'aal1', nextLevel: 'aal1' },
      error: null,
    })),
  },
}));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
const track = vi.hoisted(() => vi.fn());
vi.mock('@/lib/analytics', () => ({ track }));
const oauth = vi.hoisted(() => [] as { next?: string | null; intent?: string }[]);
const rememberNext = vi.hoisted(() => vi.fn());
vi.mock('@/components/auth/oauth-buttons', () => ({
  rememberNext,
  OAuthButtons: (props: { next?: string | null; intent?: string }) => {
    oauth.push(props);
    return <div data-testid="oauth-buttons" />;
  },
}));

const { SignInForm } = await import('./sign-in-form');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

const ssoDomains = new Set<string>();
const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
  const { domain } = JSON.parse(String(init?.body ?? '{}')) as { domain?: string };
  return new Response(JSON.stringify({ sso: ssoDomains.has(domain ?? '') }));
});
const assign = vi.fn();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockClear();
  ssoDomains.clear();
  assign.mockReset();
  auth.signInWithSSO.mockClear();
  rememberNext.mockReset();
  oauth.length = 0;
  router.push.mockReset();
  router.refresh.mockReset();
  auth.signInWithPassword.mockClear();
  toast.error.mockReset();
  track.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

function render() {
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <SignInForm />
      </NextIntlClientProvider>,
    ),
  );
}

async function fill(fields: Record<string, string>) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  for (const [id, value] of Object.entries(fields)) {
    const input = container.querySelector<HTMLInputElement>(`#${id}`)!;
    await act(async () => {
      set.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
}

const submit = () =>
  act(async () => {
    container
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });

describe('SignInForm', () => {
  it('starts with Google and GitHub, then "or", then e-mail and password, Log in last', () => {
    render();
    const parts = [...container.firstElementChild!.children];
    expect(parts[0].getAttribute('data-testid')).toBe('oauth-buttons');
    expect(parts[1].textContent).toBe('or');
    expect(parts[2].tagName).toBe('FORM');
    expect(parts).toHaveLength(3);
    expect(oauth.at(-1)?.intent).toBe('logIn');
    const form = parts[2] as HTMLFormElement;
    expect([...form.querySelectorAll('input')].map((input) => input.id)).toEqual([
      'email',
      'password',
    ]);
    const button = form.querySelector('button[type="submit"]')!;
    expect(button.textContent).toBe('Log in');
    // Then only the quiet company sign-in link, no extra button.
    expect(form.lastElementChild!.textContent).toBe('Continue with company account (SSO)');
    expect(container.textContent).not.toContain('Sign in');
  });

  it('keeps Forgot password? at the end of the Password label row', () => {
    render();
    const forgot = [...container.querySelectorAll('a')].find(
      (a) => a.textContent === 'Forgot password?',
    )!;
    expect(forgot.getAttribute('href')).toBe('/forgot-password');
    const row = forgot.parentElement!;
    expect(row.firstElementChild).toBe(container.querySelector('label[for="password"]'));
    expect(row.lastElementChild).toBe(forgot);
  });

  it('passes the page to come back to on to Google and GitHub, only when one is asked for', () => {
    render();
    expect(oauth.at(-1)?.next).toBeNull();
    act(() => root.unmount());
    root = createRoot(container);
    window.history.replaceState(null, '', '/en/sign-in?next=%2Fen%2Fdashboard%2Fchat');
    render();
    expect(oauth.at(-1)?.next).toBe('/en/dashboard/chat');
    act(() => root.unmount());
    root = createRoot(container);
    // Another site is never a way back.
    window.history.replaceState(null, '', '/en/sign-in?next=%2F%2Fevil.test');
    render();
    expect(oauth.at(-1)?.next).toBe('/dashboard');
  });

  it('logs in, counts it, and goes to the page asked for', async () => {
    window.history.replaceState(null, '', '/en/sign-in?next=%2Fen%2Fdashboard%2Fchat');
    render();
    await fill({ email: 'cal@acme.test', password: 'long enough' });
    await submit();
    expect(auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'cal@acme.test',
      password: 'long enough',
    });
    expect(track).toHaveBeenCalledWith('signin_completed', { source: 'email' });
    expect(router.push).toHaveBeenCalledWith('/en/dashboard/chat');
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it('keeps what was typed before the page was ready, and logs in with it', async () => {
    const form = (
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <SignInForm />
      </NextIntlClientProvider>
    );
    act(() => root.unmount());
    // The server's page, typed into before React runs on it.
    container.innerHTML = renderToString(form);
    const box = (id: string) => container.querySelector<HTMLInputElement>(`#${id}`)!;
    box('email').value = 'cal@acme.test';
    box('password').value = 'long enough';
    await act(async () => {
      root = hydrateRoot(container, form);
    });
    // Typing on in one box renders the form again: the other keeps its text.
    await fill({ email: 'cal@acme.test.uk' });
    expect(box('password').value).toBe('long enough');
    await submit();
    expect(auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'cal@acme.test.uk',
      password: 'long enough',
    });
  });

  it('asks for the authenticator code first when the person has two-factor on (#3482)', async () => {
    window.history.replaceState(null, '', '/en/sign-in?next=%2Fen%2Fdashboard%2Fchat');
    auth.mfa.getAuthenticatorAssuranceLevel.mockResolvedValueOnce({
      data: { currentLevel: 'aal1', nextLevel: 'aal2' },
      error: null,
    });
    render();
    await fill({ email: 'cal@acme.test', password: 'long enough' });
    await submit();
    expect(router.push).toHaveBeenCalledWith('/two-factor?next=%2Fen%2Fdashboard%2Fchat');
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it('opens the landing the person chose (Open Ansvisor in) when no page is asked for', async () => {
    render();
    await fill({ email: 'cal@acme.test', password: 'long enough' });
    await submit();
    expect(router.push).toHaveBeenCalledWith('/dashboard?start=1');
  });

  it.each([
    ['Invalid login credentials', 'Invalid email or password.'],
    [
      'Email not confirmed',
      'Please verify your email address first. Check your inbox for the confirmation link.',
    ],
    ['Something else', 'An error occurred. Please try again.'],
  ])('says why it refused (%s), and lets the person try again', async (message, shown) => {
    auth.signInWithPassword.mockResolvedValueOnce({ error: { message } });
    render();
    await fill({ email: 'cal@acme.test', password: 'long enough' });
    await submit();
    expect(toast.error).toHaveBeenCalledWith(shown);
    expect(router.push).not.toHaveBeenCalled();
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(
      false,
    );
  });

  it('keeps Log in dim, but clickable, until both fields have something in them', async () => {
    render();
    const button = container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    // Dim, but its text still 4.5:1 in both themes: 30% was 1.9:1 (#3443).
    const dim = () => button.classList.contains('opacity-70');
    expect(dim()).toBe(true);
    expect(button.classList.contains('opacity-30')).toBe(false);
    expect(button.disabled).toBe(false);
    await fill({ email: 'cal@acme.test' });
    expect(dim()).toBe(true);
    await fill({ password: 'long enough' });
    expect(dim()).toBe(false);
  });

  it('shows a gold tick and Signed in once it is in, while the page moves on', async () => {
    render();
    await fill({ email: 'cal@acme.test', password: 'long enough' });
    await submit();
    const button = container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(button.dataset.state).toBe('done');
    expect(button.textContent).toBe('Signed in');
    expect(button.querySelector('.bg-gold')).not.toBeNull();
  });

  describe('company sign-in', () => {
    // The domain is looked up after a short pause in typing.
    const settle = () =>
      act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 400));
      });

    it('swaps the password for Continue with company account on an SSO domain', async () => {
      ssoDomains.add('sirket.com');
      render();
      vi.stubGlobal('location', { ...window.location, assign, origin: 'https://app.example.com' });
      await fill({ email: 'ayse@sirket.com' });
      await settle();
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/auth/sso',
        expect.objectContaining({ body: JSON.stringify({ domain: 'sirket.com' }) }),
      );
      expect(container.querySelector('#password')).toBeNull();
      expect(container.textContent).toContain('sirket.com signs in with a company account.');
      const button = container.querySelector('button[type="submit"]')!;
      expect(button.textContent).toBe('Continue with company account');

      await submit();
      expect(auth.signInWithSSO).toHaveBeenCalledWith({
        domain: 'sirket.com',
        options: { redirectTo: 'https://app.example.com/auth/callback' },
      });
      expect(assign).toHaveBeenCalledWith('https://sirket.okta.test/sso');
      expect(auth.signInWithPassword).not.toHaveBeenCalled();
    });

    it('sends only the domain, and keeps the password for any other domain', async () => {
      render();
      await fill({ email: 'cal@acme.test' });
      await settle();
      expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
        domain: 'acme.test',
      });
      expect(container.querySelector('#password')).not.toBeNull();
    });

    it('the quiet link asks only the e-mail, and says when the domain has no SSO', async () => {
      render();
      const link = [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Continue with company account (SSO)',
      )!;
      await act(async () => link.click());
      expect(container.querySelector('#password')).toBeNull();
      await fill({ email: 'deniz@baska.test' });
      await settle();
      expect(container.textContent).toContain('baska.test has no company sign-in set up.');
      await submit();
      expect(auth.signInWithSSO).not.toHaveBeenCalled();
      const back = [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Log in with a password',
      )!;
      await act(async () => back.click());
      expect(container.querySelector('#password')).not.toBeNull();
    });

    it.each([
      ['sso', "Company sign-in didn't work."],
      ['sso_seats', 'has no seats left'],
      ['sso_required', 'Your company asks you to sign in with your company account.'],
    ])('says why a company sign-in came back (?error=%s)', (error, shown) => {
      window.history.replaceState(null, '', `/en/sign-in?error=${error}`);
      render();
      expect(container.querySelector('[role="alert"]')!.textContent).toContain(shown);
    });
  });
});
