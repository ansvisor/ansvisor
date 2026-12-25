import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

/**
 * Sign-up from an invitation link (`?invite=…&email=…&next=/invite/…`): the
 * form keeps the invited address and the way back, and the link's token and
 * address leave the address bar once read (SEC-10a).
 */

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => router,
  Link: ({ href, ...props }: { href: string }) => <a href={href} {...props} />,
}));
const auth = vi.hoisted(() => ({
  signUp: vi.fn(
    async (
      input: unknown,
    ): Promise<{ data?: { user: { identities: unknown[] } | null }; error: Error | null }> => {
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
const oauthNext = vi.hoisted(() => [] as (string | null | undefined)[]);
const oauthIntent = vi.hoisted(() => [] as (string | undefined)[]);
vi.mock('@/components/auth/oauth-buttons', () => ({
  OAuthButtons: ({ next, intent }: { next?: string | null; intent?: string }) => {
    oauthNext.push(next);
    oauthIntent.push(intent);
    return <div data-testid="oauth-buttons" />;
  },
}));

const { SignUpForm } = await import('./sign-up-form');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  oauthNext.length = 0;
  oauthIntent.length = 0;
  router.push.mockReset();
  auth.signUp.mockClear();
  toast.success.mockReset();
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
        <SignUpForm />
      </NextIntlClientProvider>,
    ),
  );
}

const emailInput = () => container.querySelector<HTMLInputElement>('#email')!;

describe('SignUpForm', () => {
  it("takes an invitation's token and address out of the address bar, and keeps them", () => {
    window.history.replaceState(
      null,
      '',
      '/en/sign-up?invite=tok_123&email=cal%40acme.test&next=%2Fen%2Finvite%2Ftok_123',
    );
    render();
    expect(window.location.pathname).toBe('/en/sign-up');
    expect(window.location.search).toBe('');

    // Drawn again with the clean address: the form still has what it read.
    render();
    expect(emailInput().value).toBe('cal@acme.test');
    expect(emailInput().disabled).toBe(true);
    expect(oauthNext.at(-1)).toBe('/en/invite/tok_123');
  });

  it('labels the address Email, and only suggests a work one', () => {
    render();
    expect(container.querySelector('label[for="email"]')?.textContent).toBe('Email');
    expect(container.querySelector('#email-hint')?.textContent).toBe('Work email suggested');
    expect(emailInput().getAttribute('aria-describedby')).toBe('email-hint');
    // A suggestion, not a rule: any address is accepted.
    expect(emailInput().type).toBe('email');
    expect(emailInput().getAttribute('pattern')).toBeNull();
  });

  it('ties the 8-character rule to the password field, readable in both themes (#3443)', () => {
    render();
    const password = container.querySelector<HTMLInputElement>('#password')!;
    expect(password.getAttribute('aria-describedby')).toBe('password-rule');
    const rule = container.querySelector('#password-rule')!;
    expect(rule.textContent).toBe('At least 8 characters');
    // Muted, never faded below it: 70% of the muted colour was 2.97:1 on the card.
    expect(rule.className).toContain('text-muted-foreground');
    expect(rule.className).not.toMatch(/text-muted-foreground\/\d/);
  });

  it('leaves a sign-up without an invitation as it is', () => {
    window.history.replaceState(null, '', '/en/sign-up?next=%2Fen%2Fdashboard%2Fchat');
    render();
    expect(window.location.search).toBe('?next=%2Fen%2Fdashboard%2Fchat');
    expect(emailInput().value).toBe('');
    expect(emailInput().disabled).toBe(false);
    expect(oauthNext.at(-1)).toBe('/en/dashboard/chat');
  });
});

/** The form's order and parts, from the approved mockup (2026-11-30). */
describe('SignUpForm: layout', () => {
  it('starts with Google and GitHub, then "or", then the e-mail form, Create account last', () => {
    render();
    const root = container.firstElementChild!;
    const parts = [...root.children];
    expect(parts[0].getAttribute('data-testid')).toBe('oauth-buttons');
    expect(parts[1].textContent).toBe('or');
    expect(parts[2].tagName).toBe('FORM');
    // The terms close the page, under the form.
    expect(parts[3].textContent).toBe(
      'By creating an account, you agree to our Terms of Service and Privacy Policy.',
    );
    expect(parts).toHaveLength(4);
    expect(oauthIntent.at(-1)).toBe('signUp');
    // In the form: Full name, Email, Password, then the button.
    const form = parts[2] as HTMLFormElement;
    expect([...form.querySelectorAll('input')].map((input) => input.id)).toEqual([
      'fullName',
      'email',
      'password',
    ]);
    const button = form.lastElementChild!;
    expect(button.tagName).toBe('BUTTON');
    expect(button.getAttribute('type')).toBe('submit');
    expect(button.textContent).toBe('Create account');
  });

  it('has no Language field: the language is picked at the top of the page', () => {
    render();
    expect(container.querySelector('select')).toBeNull();
    expect(container.querySelector('#signup-language')).toBeNull();
    expect(container.textContent).not.toContain('Language');
  });

  it('suggests a work e-mail at the end of the Email label row', () => {
    render();
    const hint = container.querySelector('#email-hint')!;
    const row = hint.parentElement!;
    expect(row.firstElementChild).toBe(container.querySelector('label[for="email"]'));
    expect(row.lastElementChild).toBe(hint);
    expect(row.getAttribute('class')).toContain('justify-between');
    // The row comes before the field.
    expect(row.nextElementSibling).toBe(emailInput());
  });

  it('keeps the password rule, ticked from 8 characters', async () => {
    render();
    const password = container.querySelector<HTMLInputElement>('#password')!;
    const rule = [...container.querySelectorAll('p')].find(
      (p) => p.textContent === 'At least 8 characters',
    )!;
    expect(rule.querySelector('svg')!.getAttribute('class')).toContain('text-muted-foreground/40');
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      set.call(password, '12345678');
      password.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(rule.querySelector('svg')!.getAttribute('class')).toContain('text-emerald-500');
  });
});

describe('SignUpForm: sending', () => {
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

  it('stops a password under 8 characters before asking Supabase', async () => {
    render();
    await fill({ fullName: 'Cal Acme', email: 'cal@acme.test', password: 'short' });
    await submit();
    expect(auth.signUp).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Password must be at least 8 characters.');
  });

  it('signs up, counts it, and goes to log in to wait for the e-mail, keeping next', async () => {
    window.history.replaceState(null, '', '/en/sign-up?next=%2Fen%2Fdashboard%2Fchat');
    render();
    await fill({ fullName: 'Cal Acme', email: 'cal@acme.test', password: 'long enough' });
    await submit();
    expect(auth.signUp).toHaveBeenCalledWith({
      email: 'cal@acme.test',
      password: 'long enough',
      options: { data: { full_name: 'Cal Acme' } },
    });
    expect(track).toHaveBeenCalledWith('signup_completed', { source: 'email' });
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith(
      '/sign-in?verified=pending&next=%2Fen%2Fdashboard%2Fchat',
    );
  });

  it('sends the ad click this browser kept with the account, checked again', async () => {
    document.cookie = 'ans_ad_click=ft_gclid%3DCj0_abc%26ft_src%3Dgoogle%26ft_med%3Dcpc; Path=/';
    try {
      render();
      await fill({ fullName: 'Cal Acme', email: 'cal@acme.test', password: 'long enough' });
      await submit();
      expect(auth.signUp).toHaveBeenCalledWith({
        email: 'cal@acme.test',
        password: 'long enough',
        options: {
          data: {
            full_name: 'Cal Acme',
            signup_ad_click: 'ft_gclid=Cj0_abc&ft_src=google&ft_med=cpc',
          },
        },
      });
    } finally {
      document.cookie = 'ans_ad_click=; Path=/; Max-Age=0';
    }
  });

  it('sends no ad click when the kept one fails its rules', async () => {
    document.cookie = 'ans_ad_click=ft_gclid%3D%253Cb%253E; Path=/';
    try {
      render();
      await fill({ fullName: 'Cal Acme', email: 'cal@acme.test', password: 'long enough' });
      await submit();
      expect(auth.signUp).toHaveBeenCalledWith(
        expect.objectContaining({ options: { data: { full_name: 'Cal Acme' } } }),
      );
    } finally {
      document.cookie = 'ans_ad_click=; Path=/; Max-Age=0';
    }
  });

  describe('from a compare page (#3842)', () => {
    const line = () => container.querySelector('[data-slot="from-tool"]')?.textContent;
    const open = (search: string) => window.history.replaceState(null, '', `/sign-up${search}`);
    const signUpData = () =>
      (auth.signUp.mock.calls.at(-1)![0] as { options: { data: object } }).options.data;
    afterEach(() => {
      document.cookie = 'ans_from_tool=; Path=/; Max-Age=0';
    });

    it('names the tool, keeps it for Google sign-in and sends it with an e-mail sign-up', async () => {
      open('?from=otterly');
      render();
      expect(line()).toBe('Coming from Otterly? Bring your prompts and competitors.');
      expect(document.cookie).toContain('ans_from_tool=otterly');
      await fill({ fullName: 'Cal Acme', email: 'cal@acme.test', password: 'long enough' });
      await submit();
      expect(signUpData()).toEqual({ full_name: 'Cal Acme', signup_from_tool: 'otterly' });
      // It opens no other page: where sign-up goes on is as before.
      expect(router.push).toHaveBeenCalledWith('/sign-in?verified=pending');
      expect(oauthNext.at(-1)).toBeNull();
    });

    it.each([
      ['unknown', 'nope'],
      ['very long', 'x'.repeat(50_000)],
      ['an address', 'https://evil.example'],
      ['another host', '//evil.example'],
      ['markup', '<img src=x>'],
    ])('changes nothing for a value that is %s', async (_, value) => {
      open('');
      render();
      const plain = container.innerHTML;
      act(() => root.unmount());
      root = createRoot(container);

      open(`?from=${encodeURIComponent(value)}`);
      render();
      expect(container.innerHTML).toBe(plain);
      expect(window.location.search).toBe('');
      expect(document.cookie).not.toContain('ans_from_tool');
      await fill({ fullName: 'Cal Acme', email: 'cal@acme.test', password: 'long enough' });
      await submit();
      expect(signUpData()).toEqual({ full_name: 'Cal Acme' });
      expect(router.push).toHaveBeenCalledWith('/sign-in?verified=pending');
      expect(oauthNext.at(-1)).toBeNull();
    });

    it('says nothing on an invitation, and forgets a tool kept before', async () => {
      document.cookie = 'ans_from_tool=otterly; Path=/';
      open('?from=otterly&invite=tok&email=cal%40acme.test&next=%2Finvite%2Ftok');
      render();
      expect(line()).toBeUndefined();
      expect(document.cookie).not.toContain('ans_from_tool');
      expect(oauthNext.at(-1)).toBe('/invite/tok');
      await fill({ fullName: 'Cal Acme', password: 'long enough' });
      await submit();
      expect(signUpData()).toEqual({ full_name: 'Cal Acme' });
    });
  });

  it('says so, and lets the person try again, when Supabase refuses', async () => {
    auth.signUp.mockResolvedValueOnce({ error: new Error('nope') });
    render();
    await fill({ fullName: 'Cal Acme', email: 'cal@acme.test', password: 'long enough' });
    await submit();
    expect(toast.error).toHaveBeenCalledWith('An error occurred. Please try again.');
    expect(router.push).not.toHaveBeenCalled();
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(
      false,
    );
  });

  it('says the address already has an account, with Log in and a reset, and sends no "mail sent"', async () => {
    // Supabase's answer for an address with an account: no error, no e-mail, no identities.
    auth.signUp.mockResolvedValueOnce({ data: { user: { identities: [] } }, error: null });
    window.history.replaceState(null, '', '/en/sign-up?next=%2Fen%2Fdashboard%2Fchat');
    render();
    await fill({ fullName: 'Cal Acme', email: 'cal@acme.test', password: 'long enough' });
    await submit();
    const alert = container.querySelector('[data-slot="account-exists"]')!;
    expect(alert.getAttribute('role')).toBe('alert');
    expect(alert.textContent).toBe(
      "This email already has an account, so we didn't send a new email. Log in, or reset your password if you forgot it.",
    );
    expect([...alert.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      '/sign-in?next=%2Fen%2Fdashboard%2Fchat',
      '/forgot-password',
    ]);
    expect(toast.success).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalledWith('signup_completed', expect.anything());
    expect(router.push).not.toHaveBeenCalled();
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(
      false,
    );

    // Another address takes the line away.
    await fill({ email: 'other@acme.test' });
    expect(container.querySelector('[data-slot="account-exists"]')).toBeNull();
  });

  it('still says the e-mail was sent to an address signed up but never confirmed', async () => {
    // Supabase sends the confirmation again then, and the user keeps an identity.
    auth.signUp.mockResolvedValueOnce({
      data: { user: { identities: [{ provider: 'email' }] } },
      error: null,
    });
    render();
    await fill({ fullName: 'Cal Acme', email: 'cal@acme.test', password: 'long enough' });
    await submit();
    expect(container.querySelector('[data-slot="account-exists"]')).toBeNull();
    expect(toast.success).toHaveBeenCalledWith(
      'We sent you a verification email. Check your inbox to confirm your account.',
    );
    expect(router.push).toHaveBeenCalledWith('/sign-in?verified=pending');
  });
});
