import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

/**
 * The log-in form (the approved mockup, 2026-11-30): Google and GitHub, "or",
 * then e-mail and password with Log in last. It still sends a person back to
 * the page they came for (`?next=`, only one of ours), and Forgot password?
 * sits at the end of the Password label row.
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
  signInWithPassword: vi.fn(
    async (input: unknown): Promise<{ error: { message: string } | null }> => {
      void input;
      return { error: null };
    },
  ),
}));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
const track = vi.hoisted(() => vi.fn());
vi.mock('@/lib/analytics', () => ({ track }));
const oauth = vi.hoisted(() => [] as { next?: string | null; intent?: string }[]);
vi.mock('@/components/auth/oauth-buttons', () => ({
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

beforeEach(() => {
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
    const button = form.lastElementChild!;
    expect(button.getAttribute('type')).toBe('submit');
    expect(button.textContent).toBe('Log in');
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
    const dim = () => button.classList.contains('opacity-30');
    expect(dim()).toBe(true);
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
});
