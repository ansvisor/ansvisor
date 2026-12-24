import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

/**
 * The auth pages' frame. Sign-up and log-in (the approved mockups,
 * 2026-11-30) give it a title: the logo in a square above the title and the
 * form, in one card (2026-12-04), a Home link and the language button in the
 * top bar.
 * The other pages keep options D and E (2026-11-10): one centred column with
 * a card, the logo above it or in the header. The old product pitch is gone.
 */

vi.mock('next/image', () => ({
  default: ({ alt, src, className }: { alt: string; src: string; className?: string }) => (
    // eslint-disable-next-line @next/next/no-img-element -- a stand-in for next/image
    <img alt={alt} src={src} className={className} />
  ),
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
vi.mock('@/lib/actions/ui-language', () => ({ setSignUpUiLanguage: vi.fn() }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

const { AuthCard, AuthShell, AuthTitleLink } = await import('./auth-shell');

function html(node: React.ReactNode) {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      {node}
    </NextIntlClientProvider>,
  );
}

function dom(node: React.ReactNode) {
  const host = document.createElement('div');
  host.innerHTML = html(node);
  return host;
}

const count = (markup: string, needle: string) => markup.split(needle).length - 1;

const OLD_PITCH = [
  'AI visibility platform',
  'Improve AI Visibility and',
  'Drive Growth.',
  'Monitor brand mentions and citations',
  'Discover new opportunities',
  'Be the answer AI gives.',
  'Tracks ChatGPT',
];

describe('AuthShell, for a page with a card (forgot and reset password, consent)', () => {
  it('by default: the logo in the header, the card alone in the column', () => {
    const markup = html(
      <AuthShell
        prompt="Already have an account?"
        cta={{ href: '/sign-in', label: 'Sign in' }}
        aside={<span data-testid="aside">signed in as cal@acme.test</span>}
      >
        <p>the card</p>
      </AuthShell>,
    );
    expect(markup).toContain('data-place="header"');
    expect(markup).not.toContain('data-place="above-card"');
    expect(count(markup, 'src="/logo_light_gold.svg"')).toBe(1);
    expect(count(markup, 'src="/logo_dark_gold.svg"')).toBe(1);
    expect(markup).not.toContain('data-slot="auth-title"');
    expect(markup).not.toContain('data-slot="auth-home"');
    expect(markup).toContain('max-w-[420px]');
    // The header's button is outlined, and the prompt beside it stays off phones.
    expect(markup).toMatch(/<a href="\/sign-in" class="[^"]*border-black\/10[^"]*">Sign in<\/a>/);
    expect(markup).toMatch(/<span class="text-muted-foreground hidden sm:inline">Already/);
    expect(markup).toContain('signed in as cal@acme.test');
    expect(markup).toContain('the card');
    for (const line of OLD_PITCH) expect(markup).not.toContain(line);
  });

  it('puts the logo above the card, and none in the header', () => {
    const markup = html(
      <AuthShell
        prompt="Don't have an account?"
        cta={{ href: '/sign-up', label: 'Sign up' }}
        brandAboveCard
      >
        <p>the card</p>
      </AuthShell>,
    );
    expect(markup).toContain('data-place="above-card"');
    expect(markup).not.toContain('data-place="header"');
    expect(markup.indexOf('data-place="above-card"')).toBeLessThan(markup.indexOf('the card'));
    // With the logo off the header, the prompt shows on phones too.
    expect(markup).toMatch(/<span class="text-muted-foreground">Don&#x27;t have an account\?/);
  });

  it('raises the card on a soft shadow', () => {
    const raised = html(
      <AuthShell brandAboveCard>
        <AuthCard title="Reset your password">
          <p>form</p>
        </AuthCard>
      </AuthShell>,
    );
    expect(raised).toContain('data-card="raised"');
    expect(raised).toMatch(/data-slot="auth-card" class="[^"]*in-data-\[card=raised\]:shadow-/);
  });

  it('marks the text, links and card the backdrops keep clear of', () => {
    const host = dom(
      <AuthShell prompt="Already have an account?" cta={{ href: '/sign-in', label: 'Sign in' }}>
        <p>the card</p>
      </AuthShell>,
    );
    const marked = (value: string) =>
      [...host.querySelectorAll(`[data-keep-clear="${value}"]`)].map((el) =>
        (el.textContent ?? '').trim().slice(0, 24),
      );
    // In the header: the logo, and the question with its button; and the footer line.
    expect(marked('')).toEqual([
      'Ansvisor',
      'Already have an account?',
      `© ${new Date().getFullYear()} Ansvisor. Open so`,
    ]);
    expect(marked('column')).toEqual(['the card']);
  });

  it('widens the column for a card with more to say', () => {
    const markup = html(
      <AuthShell wide>
        <p>the card</p>
      </AuthShell>,
    );
    expect(markup).toContain('max-w-lg');
    expect(markup).not.toContain('max-w-[420px]');
  });
});

describe('AuthShell, for sign-up and log-in (a title, in one card)', () => {
  const page = (languages?: { options: ('en' | 'tr' | 'de')[]; selected: 'en' | 'tr' | 'de' }) =>
    dom(
      <AuthShell
        title="Create an Ansvisor account"
        subtitle={
          <>
            Already have an account? <AuthTitleLink href="/sign-in">Log in</AuthTitleLink>.
          </>
        }
        languages={languages}
        backdrop="agent"
      >
        <form data-testid="form">the form</form>
      </AuthShell>,
    );

  it('has a Home link to the website at the start of the top bar, its arrow turned in RTL', () => {
    const host = page();
    const home = host.querySelector<HTMLAnchorElement>('header > [data-slot="auth-home"]')!;
    expect(home.getAttribute('href')).toBe('https://ansvisor.com');
    expect(home.textContent).toBe('Home');
    expect(home.querySelector('svg')!.getAttribute('class')).toContain('rtl:rotate-180');
    expect(host.querySelector('header')!.firstElementChild).toBe(home);
    // No logo and name in the header, and no button to the other page there.
    expect(host.querySelector('[data-slot="auth-brand"]')).toBeNull();
    expect(host.querySelector('header')!.textContent).toBe('Home');
  });

  it('heads the form with the logo in a square, the title, and the line 20px under it', () => {
    const host = page();
    const title = host.querySelector('[data-slot="auth-title"]')!;
    const [mark, h1, line] = [...title.children];
    expect(mark.getAttribute('data-slot')).toBe('auth-mark');
    expect(mark.getAttribute('class')).toContain('size-13');
    // A link to the website in a new tab, with the menu's brand light.
    expect(mark.tagName).toBe('A');
    expect(mark.getAttribute('href')).toBe('https://www.ansvisor.com');
    expect(mark.getAttribute('target')).toBe('_blank');
    expect(mark.getAttribute('class')).toContain('brand-shine');
    // The page's colour, set apart from the card around it.
    expect(mark.getAttribute('class')).toContain('bg-background');
    expect(mark.getAttribute('class')).toMatch(/(^| )border( |$)/);
    // The real logo, one per theme.
    expect([...mark.querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual([
      '/logo_light_gold.svg',
      '/logo_dark_gold.svg',
    ]);
    expect(h1.tagName).toBe('H1');
    expect(h1.textContent).toBe('Create an Ansvisor account');
    expect(h1.getAttribute('class')).toContain('font-[family-name:var(--font-jakarta)]');
    expect(h1.getAttribute('class')).toContain('text-[30px]');
    expect(line.getAttribute('data-slot')).toBe('auth-subtitle');
    expect(line.getAttribute('class')).toMatch(/(^| )mt-5( |$)/);
    expect(line.textContent).toBe('Already have an account? Log in.');
    expect(line.querySelector('a')!.getAttribute('href')).toBe('/sign-in');
    expect(host.querySelectorAll('h1')).toHaveLength(1);
  });

  it('puts the title and the form in one card on the page, 480px inside, with no fade', () => {
    const host = page();
    const shell = host.querySelector('[data-card]')!;
    expect(shell.getAttribute('data-card')).toBe('column');
    // The other pages' card isn't used: the column itself is the card.
    expect(host.querySelector('[data-slot="auth-card"]')).toBeNull();
    const column = host.querySelector('[data-slot="auth-column"]')!;
    const cls = column.getAttribute('class')!;
    for (const part of ['w-full', 'max-w-[544px]', 'sm:px-8', 'rounded-2xl', 'bg-card'])
      expect(cls).toContain(part);
    expect(cls).toMatch(/(^| )border( |$)/);
    expect(cls).toContain('shadow-[0_30px_80px_rgba(60,45,30,0.10)]');
    expect(cls).toContain('dark:shadow-[0_30px_80px_rgba(0,0,0,0.6)]');
    // The title, then the form.
    expect(column.querySelector('[data-slot="auth-title"] ~ div [data-testid="form"]')).not.toBe(
      null,
    );
    // The card hides the animation behind it, so there's no fade any more.
    expect(host.querySelector('[data-slot="auth-fade"]')).toBeNull();
    expect(shell.getAttribute('class')).toContain('[--auth-page:#f7f5f1]');
    expect(shell.getAttribute('class')).toContain('dark:[--auth-page:var(--background)]');
    expect(shell.getAttribute('class')).toContain('bg-(--auth-page)');
    // Taller content makes the page longer: it scrolls, never clips.
    expect(shell.getAttribute('class')).toContain('min-h-svh');
    expect(shell.getAttribute('class')).not.toMatch(/(^| )h-(svh|screen|dvh)( |$)/);
  });

  it('keeps the agent animation behind everything', () => {
    const shell = page().querySelector('[data-card]')!;
    expect(shell.firstElementChild!.getAttribute('data-slot')).toBe('agent-backdrop');
    for (const part of shell.querySelectorAll(':scope > header, :scope > main, :scope > footer'))
      expect(part.className).toMatch(/\brelative z-10\b/);
  });

  it('shows the language button only while more than one language is offered', () => {
    expect(page().querySelector('[data-slot="auth-language"]')).toBeNull();
    expect(
      page({ options: ['en'], selected: 'en' }).querySelector('[data-slot="auth-language"]'),
    ).toBeNull();
    const host = page({ options: ['en', 'tr', 'de'], selected: 'tr' });
    const button = host.querySelector('header [data-slot="auth-language"]')!;
    expect(button.textContent).toBe('Türkçe');
    expect(button.getAttribute('aria-label')).toBe('Language: Türkçe');
    // At the end of the top bar.
    expect(host.querySelector('header')!.lastElementChild!.contains(button)).toBe(true);
  });

  it('marks the Home link, the language button and the card to keep clear', () => {
    const host = page({ options: ['en', 'tr'], selected: 'en' });
    const marked = (value: string) =>
      [...host.querySelectorAll(`[data-keep-clear="${value}"]`)].map((el) =>
        (el.textContent ?? '').trim().slice(0, 24),
      );
    expect(marked('')).toEqual([
      'Home',
      'English',
      `© ${new Date().getFullYear()} Ansvisor. Open so`,
    ]);
    // The whole card, its padding included, as one.
    expect(marked('column')).toEqual(['Create an Ansvisor accou']);
    expect(host.querySelector('[data-keep-clear="column"]')!.getAttribute('data-slot')).toBe(
      'auth-column',
    );
  });

  it('has no headline, footnote or pitch', () => {
    const markup = page().innerHTML;
    for (const line of OLD_PITCH) expect(markup).not.toContain(line);
    expect(markup).not.toContain('auth-headline');
    expect(markup).not.toContain('auth-footnote');
  });
});

describe('AuthShell, on every page', () => {
  it('keeps the footer: copyright, licence, terms and privacy', () => {
    for (const markup of [
      html(
        <AuthShell>
          <p>the card</p>
        </AuthShell>,
      ),
      html(
        <AuthShell title="Log in to Ansvisor">
          <p>the form</p>
        </AuthShell>,
      ),
    ]) {
      expect(markup).toContain(`© ${new Date().getFullYear()} Ansvisor. Open source under`);
      expect(markup).toContain('>MIT license</a>');
      expect(markup).toContain('>Terms</a>');
      expect(markup).toContain('>Privacy</a>');
    }
  });

  it('draws nothing behind the page unless asked', () => {
    const none = html(
      <AuthShell>
        <p>the card</p>
      </AuthShell>,
    );
    expect(none).not.toContain('agent-backdrop');
  });
});

describe('AuthCard', () => {
  it('heads the card with its title and subtitle', () => {
    const markup = html(
      <AuthCard title="Reset your password" subtitle="Enter your email">
        <p>form</p>
      </AuthCard>,
    );
    expect(markup).toMatch(/<h1[^>]*>Reset your password<\/h1>/);
    expect(markup).toContain('Enter your email');
  });

  it('has no heading of its own without a title', () => {
    const markup = html(
      <AuthCard>
        <p>form</p>
      </AuthCard>,
    );
    expect(markup).not.toContain('<h1');
    expect(markup).toContain('form');
  });
});

describe('the auth messages', () => {
  it('no longer carry the old pitch, headline, footnote, welcome line or Language field', () => {
    for (const key of [
      'pitch',
      'signUpSubtitle',
      'signUpHeadline',
      'tracksEngines',
      'signInSubtitle',
      'orContinueWith',
      'language',
      'hasAccount',
      'noAccount',
      'signingIn',
    ])
      expect(messages.auth).not.toHaveProperty(key);
  });

  it('say Log in on the log-in page and in the links to it', () => {
    expect(messages.auth.logInTitle).toBe('Log in to Ansvisor');
    expect(messages.auth.logIn).toBe('Log in');
    expect(messages.auth.hasAccountLine).toBe('Already have an account? <link>Log in</link>.');
    expect(messages.auth.noAccountLine).toBe("Don't have an account? <link>Sign up</link>.");
    expect(messages.auth.signUpTitle).toBe('Create an Ansvisor account');
  });
});
