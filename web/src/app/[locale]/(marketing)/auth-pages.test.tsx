import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../messages/en.json';
import { newUserThemeScript } from '@/components/theme/new-user-theme';

/**
 * What each page in the auth frame shows. Sign-up and log-in (the approved
 * mockups, 2026-11-30, after Resend's): one card with the logo, a title and
 * the link to the other page, Google and GitHub first, the form, its button
 * last (the card, 2026-12-04); a Home link and the language button above,
 * the agent animation behind. Forgot and reset password (options D and E, 2026-11-10) keep the
 * logo above a card, and the consent page the logo in the header, with
 * nothing behind them. On Ansvisor Cloud, sign-up, log-in and the password
 * pages start a browser with no theme yet on light (NEW_USER_THEME).
 */

vi.mock('next/image', () => ({
  // eslint-disable-next-line @next/next/no-img-element -- a stand-in for next/image
  default: ({ alt, src }: { alt: string; src: string }) => <img alt={alt} src={src} />,
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
  notFound: vi.fn(),
  redirect: vi.fn(),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({
    href,
    children,
    className,
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('@/lib/supabase/client', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
// Sign-up asks lib/billing/no-card-trial whether the trial needs a card; its module reaches the admin client.
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: {} }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/lib/mcp-oauth/config', () => ({ mcpOAuthEnabled: () => true }));
vi.mock('@/lib/mcp-oauth/consent', () => ({
  appForSignIn: async () => null,
  loadConsent: vi.fn(),
}));
vi.mock('@/lib/mcp-oauth/consent-actions', () => ({
  approveConnection: vi.fn(),
  denyConnection: vi.fn(),
  switchAccount: vi.fn(),
}));
vi.mock('@/lib/mcp-oauth/authorize', () => ({ CONSENT_ERROR_CODES: ['invalid_request'] }));

// Sign-up and log-in read the language button's state from the request; English only, unless a test offers more.
const languageState = vi.hoisted(() => ({
  value: { options: ['en'], selected: 'en' } as { options: string[]; selected: string },
}));
vi.mock('@/lib/i18n/sign-up-language', () => ({
  getSignUpLanguageState: async () => languageState.value,
}));

const { default: SignUpPage } = await import('./sign-up/page');
const { default: SignInPage } = await import('./sign-in/page');
const { default: ForgotPasswordPage } = await import('./forgot-password/page');
const { default: ResetPasswordPage } = await import('./reset-password/page');
const { default: ConsentPage } = await import('./oauth/consent/page');

function html(node: React.ReactNode) {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      {node}
    </NextIntlClientProvider>,
  );
}

const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');

const OLD_PITCH = ['AI visibility platform', 'Drive Growth.', 'Discover new opportunities'];

const signUpPage = await SignUpPage();

/** Where each needle first shows, to check the order of the page's parts. */
const order = (markup: string, needles: string[]) => needles.map((n) => markup.indexOf(n));
const ascending = (at: number[]) => at.every((n, i) => n >= 0 && (i === 0 || n > at[i - 1]));

describe('the sign-up page', () => {
  const markup = html(signUpPage);
  const words = text(markup);

  it('has one title, Create an Ansvisor account, under the logo, and a Log in link under it', () => {
    expect(markup.match(/<h1/g)).toHaveLength(1);
    expect(markup).toMatch(/<h1[^>]*>Create an Ansvisor account<\/h1>/);
    expect(markup).toContain('data-slot="auth-mark"');
    expect(markup.indexOf('data-slot="auth-mark"')).toBeLessThan(markup.indexOf('<h1'));
    expect(words).toContain('Already have an account? Log in .');
    expect(markup).toMatch(/<p data-slot="auth-subtitle" class="mt-5 [^"]*">/);
    expect(markup).toMatch(/<a href="\/sign-in" class="[^"]*">Log in<\/a>/);
    expect(words).not.toContain('Sign in');
  });

  it('is one card, with no headline, footnote or pitch, and keeps the animation behind', () => {
    expect(markup).toContain('data-card="column"');
    expect(markup).not.toContain('data-slot="auth-card"');
    expect(words).not.toContain('Be the answer AI gives.');
    expect(words).not.toContain('Tracks ChatGPT');
    expect(markup).not.toContain('auth-footnote');
    expect(markup).toContain('data-slot="agent-backdrop"');
    expect(markup).not.toContain('data-slot="auth-fade"');
    for (const line of OLD_PITCH) expect(words).not.toContain(line);
  });

  it('has a Home link to the website in the top bar, and no logo or Sign in button there', () => {
    expect(markup).toMatch(
      /<a href="https:\/\/ansvisor.com" data-slot="auth-home"[^>]*>.*Home<\/a>/,
    );
    expect(markup).not.toContain('data-place="header"');
    expect(markup).not.toContain('border-black/10');
  });

  it('goes logo, title, link, Google and GitHub, or, the fields, Create account, terms', () => {
    expect(
      ascending(
        order(markup, [
          'data-slot="auth-mark"',
          'Create an Ansvisor account',
          'Already have an account?',
          'Sign up with Google',
          'Sign up with GitHub',
          '>or<',
          'for="fullName"',
          'for="email"',
          'for="password"',
          'At least 8 characters',
          'Create account<',
          'By creating an account, you agree to our',
        ]),
      ),
    ).toBe(true);
  });

  it('asks for an Email, suggesting a work one at the end of its label row', () => {
    expect(markup).toMatch(
      /<label[^>]*for="email"[^>]*>Email<\/label><p id="email-hint"[^>]*>Work email suggested<\/p>/,
    );
    expect(markup).toMatch(/<input[^>]*aria-describedby="email-hint"[^>]*>/);
  });

  it('keeps the terms, with their links', () => {
    expect(words).toContain(
      'By creating an account, you agree to our Terms of Service and Privacy Policy',
    );
    expect(markup).toContain('href="https://www.ansvisor.com/terms-of-service"');
    expect(markup).toContain('href="https://www.ansvisor.com/privacy-policy"');
  });

  it('has no Language field in the form, and no language button with one language', () => {
    expect(markup).not.toContain('<select');
    expect(markup).not.toContain('signup-language');
    expect(markup).not.toContain('data-slot="auth-language"');
  });
});

describe('the sign-up page: "No credit card needed to start"', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('shows on Ansvisor Cloud while the free trial starts without a card, after Create account', async () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    vi.stubEnv('NO_CARD_TRIAL', '');
    const markup = html(await SignUpPage());
    expect(markup).toContain('data-slot="no-card-needed"');
    expect(
      ascending(
        order(markup, [
          'Create account<',
          'No credit card needed to start',
          'By creating an account, you agree to our',
        ]),
      ),
    ).toBe(true);
  });

  it('is left out when the trial needs a card, and on a self-hosted instance', async () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    vi.stubEnv('NO_CARD_TRIAL', 'off');
    expect(html(await SignUpPage())).not.toContain('No credit card needed to start');
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    vi.stubEnv('NO_CARD_TRIAL', 'on');
    expect(html(await SignUpPage())).not.toContain('No credit card needed to start');
  });
});

describe('the log-in page', () => {
  it('has one title, Log in to Ansvisor, a Sign up link under it, all in one card, and no welcome line', async () => {
    const markup = html(await SignInPage({ searchParams: Promise.resolve({}) }));
    const words = text(markup);
    expect(markup.match(/<h1/g)).toHaveLength(1);
    expect(markup).toMatch(/<h1[^>]*>Log in to Ansvisor<\/h1>/);
    expect(words).toContain("Don't have an account? Sign up .");
    expect(markup).toMatch(/<a href="\/sign-up" class="[^"]*">Sign up<\/a>/);
    expect(words).not.toContain('Welcome back!');
    expect(words).not.toContain('Sign in');
    expect(markup).toContain('data-card="column"');
    expect(words).not.toContain('No credit card needed to start');
    expect(markup).not.toContain('data-slot="auth-card"');
    expect(markup).toContain('data-slot="agent-backdrop"');
    expect(markup).toContain('data-slot="auth-home"');
    for (const line of OLD_PITCH) expect(words).not.toContain(line);
  });

  it('goes logo, title, link, Google and GitHub, or, Email, Password and Forgot password?, Log in', async () => {
    const markup = html(await SignInPage({ searchParams: Promise.resolve({}) }));
    expect(
      ascending(
        order(markup, [
          'data-slot="auth-mark"',
          'Log in to Ansvisor',
          'have an account?',
          'Log in with Google',
          'Log in with GitHub',
          '>or<',
          'for="email"',
          'for="password"',
          'href="/forgot-password"',
          'Log in<svg',
        ]),
      ),
    ).toBe(true);
  });

  it('still says a verification e-mail is on its way, under the title and before the form', async () => {
    const markup = html(
      await SignInPage({ searchParams: Promise.resolve({ verified: 'pending' }) }),
    );
    const words = text(markup);
    expect(words).toContain(
      'We sent a verification email to your inbox. Please click the link to verify your account before logging in.',
    );
    expect(
      ascending(
        order(words, ['Log in to Ansvisor', 'We sent a verification email', 'Log in with Google']),
      ),
    ).toBe(true);
  });
});

describe('the language button on sign-up and log-in', () => {
  afterEach(() => {
    languageState.value = { options: ['en'], selected: 'en' };
  });

  it.each([
    ['sign-up', async () => html(await SignUpPage())],
    ['log-in', async () => html(await SignInPage({ searchParams: Promise.resolve({}) }))],
  ] as const)('%s: shows the current language at the end of the top bar', async (_, page) => {
    languageState.value = { options: ['en', 'tr', 'de'], selected: 'de' };
    const host = document.createElement('div');
    host.innerHTML = await page();
    const button = host.querySelector('header [data-slot="auth-language"]')!;
    expect(button.textContent).toBe('Deutsch');
    expect(button.getAttribute('aria-label')).toBe('Language: Deutsch');
    expect(host.querySelector('select')).toBeNull();
  });
});

describe('the other pages in the auth frame', () => {
  it('forgot password: the logo above a card, Sign in in the header, and nothing behind it', () => {
    const markup = html(<ForgotPasswordPage />);
    expect(text(markup)).toContain('Reset your password');
    expect(markup).toContain('data-place="above-card"');
    expect(markup).not.toContain('data-slot="agent-backdrop"');
    expect(markup).toMatch(/<a href="\/sign-in" class="[^"]*">Sign in<\/a>/);
    expect(markup).toContain('data-slot="auth-card"');
    expect(markup).toContain('data-card="raised"');
    expect(markup).not.toContain('data-slot="auth-title"');
    expect(markup).not.toContain('data-slot="auth-home"');
  });

  it('reset password: the logo above a card, Sign in in the header, and nothing behind it', () => {
    const markup = html(<ResetPasswordPage />);
    expect(text(markup)).toContain('Set a new password');
    expect(markup).toContain('data-place="above-card"');
    expect(markup).not.toContain('data-slot="agent-backdrop"');
    expect(markup).toMatch(/<a href="\/sign-in" class="[^"]*">Sign in<\/a>/);
    expect(markup).toContain('data-slot="auth-card"');
    expect(markup).not.toContain('data-slot="auth-title"');
  });

  it('the consent page: the logo in the header and a wider column', async () => {
    const markup = html(
      await ConsentPage({ searchParams: Promise.resolve({ error: 'invalid_request' }) }),
    );
    expect(text(markup)).toContain("This connection request can't be used");
    expect(markup).toContain('data-place="header"');
    expect(markup).toContain('max-w-lg');
    // Nothing behind the consent page.
    expect(markup).not.toContain('data-slot="agent-backdrop"');
    expect(markup).not.toContain('data-slot="auth-title"');
    expect(markup).not.toContain('data-slot="auth-home"');
  });
});

describe('a browser with no theme yet starts on light (config/theme.ts)', () => {
  const script = `<script>${newUserThemeScript('light', 'theme')}</script>`;
  const pages = [
    ['sign-up', async () => html(await SignUpPage())],
    ['log-in', async () => html(await SignInPage({ searchParams: Promise.resolve({}) }))],
    ['forgot password', async () => html(<ForgotPasswordPage />)],
    ['reset password', async () => html(<ResetPasswordPage />)],
  ] as const;

  afterEach(() => vi.unstubAllEnvs());

  it.each(pages)('%s: the script comes before the page, on Ansvisor Cloud', async (_, page) => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    const markup = await page();
    // First, after the logo's preload links React puts on top; and once.
    expect(markup.replace(/^(<link [^>]*\/>)*/, '').startsWith(script)).toBe(true);
    expect(markup.split(script)).toHaveLength(2);
  });

  it.each(pages)('%s: nothing self-hosted', async (_, page) => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    expect(await page()).not.toContain('<script');
  });

  it('the consent page leaves the theme alone (signed out, it sends a person to sign-in)', async () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    const markup = html(
      await ConsentPage({ searchParams: Promise.resolve({ error: 'invalid_request' }) }),
    );
    expect(markup).not.toContain('<script');
  });
});
