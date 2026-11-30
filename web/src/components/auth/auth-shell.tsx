import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { ChevronLeft } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { buttonVariants } from '@/components/ui/button-variants';
import { AgentBackdrop } from '@/components/auth/agent-backdrop';
import { AuthLanguageMenu, type AuthLanguages } from '@/components/auth/auth-language-menu';
import { siteConfig } from '@/config/site';
import { cn } from '@/lib/utils';

/**
 * The frame every auth page shares. Sign-up and log-in (the owner's approved
 * mockups, 2026-11-30) give it a `title`: their form then sits on the page
 * with no card, under the logo in a small square, the title and a line, with
 * a Home link and the language button in the top bar, and a soft fade from
 * the page's colour behind the form. The other pages keep the earlier frame
 * (options D and E, 2026-11-10): a header with the switch to the other auth
 * page, and one centred column with the page's card, the logo above it or in
 * the header. On sign-up and log-in only, the agent animation runs behind the
 * page.
 *
 * The text, links and form are marked data-keep-clear: the animation draws
 * nothing there ("column" for what is in the centred column).
 */
export function AuthShell({
  prompt,
  cta,
  aside,
  title,
  subtitle,
  languages,
  brandAboveCard = false,
  backdrop,
  wide = false,
  children,
}: {
  /** The question beside the header button, e.g. "Don't have an account?" */
  prompt?: string;
  /** The header's outlined button to the other auth page. */
  cta?: { href: '/sign-in' | '/sign-up'; label: string };
  /** Shown at the header's end instead of a button, e.g. who is signed in (the consent page). */
  aside?: React.ReactNode;
  /**
   * The page's own heading, over a form with no card (sign-up, log-in): the
   * logo above it, a Home link in the header instead of the logo.
   */
  title?: string;
  /** The line under the title, 20px below it, e.g. the link to the other auth page. */
  subtitle?: React.ReactNode;
  /** The language button at the header's end, while more than one language is offered. */
  languages?: AuthLanguages;
  /** The logo above the card, and none in the header. */
  brandAboveCard?: boolean;
  /**
   * Behind the page, from xl (1280px) up, decoration only: the landing page's
   * agent animation. Sign-up and log-in only (owner, 2026-11-10).
   */
  backdrop?: 'agent';
  /** A wider column, for a card with more to say (the consent page). */
  wide?: boolean;
  children: React.ReactNode;
}) {
  const t = useTranslations('auth');
  const bare = Boolean(title);
  // The language button draws nothing while one language is offered.
  const headerEnd = Boolean(prompt || cta || aside || (languages && languages.options.length > 1));

  return (
    <div
      data-card={bare ? 'none' : 'raised'}
      className="relative flex min-h-svh flex-col overflow-hidden bg-(--auth-page) [--auth-page:#f7f5f1] dark:[--auth-page:var(--background)]"
    >
      {backdrop === 'agent' && <AgentBackdrop />}

      <header
        className={cn(
          'relative z-10 flex w-full items-center gap-4 px-4 sm:px-8',
          bare
            ? 'justify-between py-4 lg:px-10'
            : cn('py-5 sm:py-7 lg:px-14', brandAboveCard ? 'justify-end' : 'justify-between'),
        )}
      >
        {bare ? <HomeLink label={t('home')} /> : !brandAboveCard && <Brand />}

        {headerEnd && (
          <div data-keep-clear="" className="flex items-center gap-3.5 text-sm">
            {prompt && (
              <span className={cn('text-muted-foreground', !brandAboveCard && 'hidden sm:inline')}>
                {prompt}
              </span>
            )}
            {cta && (
              <Link
                href={cta.href}
                className={cn(
                  buttonVariants({ variant: 'outline' }),
                  'h-9 border-black/10 bg-transparent px-4 dark:border-input dark:bg-input/30',
                )}
              >
                {cta.label}
              </Link>
            )}
            {aside}
            {languages && <AuthLanguageMenu {...languages} />}
          </div>
        )}
      </header>

      <main
        className={cn(
          'relative z-10 flex w-full flex-1 flex-col items-center justify-center px-4 pt-2 sm:px-8',
          bare ? 'pb-4' : 'gap-6 pb-8',
        )}
      >
        {bare ? (
          <div data-slot="auth-column" className="relative w-full max-w-[480px]">
            {/* From the page's colour to clear, so the animation's lines fade out behind the form. */}
            <div
              aria-hidden
              data-slot="auth-fade"
              className="pointer-events-none absolute -inset-x-40 -inset-y-20 -z-10 bg-[radial-gradient(closest-side,var(--auth-page)_65%,transparent)]"
            />
            <div
              data-slot="auth-title"
              data-keep-clear="column"
              className="flex flex-col items-center text-center"
            >
              <Mark />
              <h1 className="mt-4.5 text-balance font-[family-name:var(--font-jakarta)] text-[30px] font-bold leading-[1.15] tracking-[-0.02em]">
                {title}
              </h1>
              {subtitle && (
                <p data-slot="auth-subtitle" className="mt-5 text-[15px] text-muted-foreground">
                  {subtitle}
                </p>
              )}
            </div>
            <div data-keep-clear="column" className="mt-6.5">
              {children}
            </div>
          </div>
        ) : (
          <>
            {brandAboveCard && <Brand large />}
            <div
              data-keep-clear="column"
              className={cn('w-full', wide ? 'max-w-lg' : 'max-w-[420px]')}
            >
              {children}
            </div>
          </>
        )}
      </main>

      <footer
        className={cn(
          'relative z-10 w-full px-4 text-center text-xs text-muted-foreground sm:px-8',
          bare ? 'py-4' : 'py-6',
        )}
      >
        <p data-keep-clear="" className="text-balance">
          &copy; {new Date().getFullYear()} {siteConfig.name}. {t('footer.openSource')}{' '}
          <a
            href="https://github.com/ansvisor/ansvisor/blob/main/LICENSE"
            target="_blank"
            rel="noopener noreferrer"
            className="transition-colors hover:text-foreground"
          >
            {t('footer.mitLicense')}
          </a>
          <span aria-hidden> · </span>
          <a
            href={siteConfig.legal.terms}
            target="_blank"
            rel="noopener noreferrer"
            className="transition-colors hover:text-foreground"
          >
            {t('footer.terms')}
          </a>
          <span aria-hidden> · </span>
          <a
            href={siteConfig.legal.privacy}
            target="_blank"
            rel="noopener noreferrer"
            className="transition-colors hover:text-foreground"
          >
            {t('footer.privacy')}
          </a>
        </p>
      </footer>
    </div>
  );
}

/** The card holding a page's form (not on sign-up and log-in). */
export function AuthCard({
  title,
  subtitle,
  children,
}: {
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      data-slot="auth-card"
      className="rounded-2xl border bg-card p-6 sm:p-8 in-data-[card=raised]:shadow-[0_30px_80px_rgba(60,45,30,0.10)] dark:in-data-[card=raised]:shadow-[0_30px_80px_rgba(0,0,0,0.6)]"
    >
      {title && (
        <div className="mb-6 text-center">
          <h1 className="text-[22px] font-semibold tracking-[-0.01em]">{title}</h1>
          {subtitle && <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p>}
        </div>
      )}
      {children}
    </div>
  );
}

/** A link in a title's line, e.g. "Log in" in "Already have an account? Log in." */
export function AuthTitleLink({
  href,
  children,
}: {
  href: '/sign-in' | '/sign-up';
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className="font-semibold text-foreground underline-offset-4 transition-colors hover:underline"
    >
      {children}
    </Link>
  );
}

/** Back to the website, at the header's start on sign-up and log-in. */
function HomeLink({ label }: { label: string }) {
  return (
    <a
      href={siteConfig.url}
      data-slot="auth-home"
      data-keep-clear=""
      className="inline-flex h-9 items-center gap-1.5 rounded-lg pe-2 text-sm font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <ChevronLeft className="size-4 rtl:rotate-180" aria-hidden />
      {label}
    </a>
  );
}

/** The logo in a small rounded square, above the title on sign-up and log-in. */
function Mark() {
  const logo = 'size-8 shrink-0';

  return (
    <span
      data-slot="auth-mark"
      className="flex size-13 items-center justify-center rounded-[14px] border bg-card"
    >
      <Image
        src="/logo_light.svg"
        alt=""
        width={32}
        height={32}
        className={cn(logo, 'dark:hidden')}
        priority
      />
      <Image
        src="/logo_dark.svg"
        alt=""
        width={32}
        height={32}
        className={cn(logo, 'hidden dark:block')}
        priority
      />
    </span>
  );
}

/** The logo and name, linking to the website: in the header, or larger above the card. */
function Brand({ large = false }: { large?: boolean }) {
  const logo = cn('shrink-0', large ? 'size-10' : 'size-8.5');

  return (
    <a
      href={siteConfig.url}
      data-slot="auth-brand"
      data-place={large ? 'above-card' : 'header'}
      data-keep-clear={large ? 'column' : ''}
      className="flex items-center gap-3"
    >
      <Image
        src="/logo_light.svg"
        alt=""
        width={40}
        height={40}
        className={cn(logo, 'dark:hidden')}
        priority
      />
      <Image
        src="/logo_dark.svg"
        alt=""
        width={40}
        height={40}
        className={cn(logo, 'hidden dark:block')}
        priority
      />
      <span
        className={cn('font-semibold tracking-[-0.01em]', large ? 'text-[22px]' : 'text-[19px]')}
      >
        {siteConfig.name}
      </span>
    </a>
  );
}
