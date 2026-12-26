/* eslint-disable @next/next/no-html-link-for-pages -- whole page loads on purpose, see ToolPage */
import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { buttonVariants } from '@/components/ui/button-variants';
import { siteConfig } from '@/config/site';
import type { UiLocale } from '@/i18n/locales';
import { scriptJson, toolStructuredData } from '@/lib/public-tools/structured-data';
import { PUBLIC_TOOLS, publicToolPath, type PublicToolSlug } from '@/lib/public-tools/tools';
import { HOW_STEPS, TOOL_WORDS } from '@/lib/public-tools/words';
import { cn } from '@/lib/utils';
import { ToolLanguageMenu } from './tool-language-menu';

/** A card of a tool page, as the app's cards look. */
export const TOOL_CARD = 'rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10';

/** The logo and name, as on the sign-in pages (auth-shell.tsx), linking to the website. */
function Brand() {
  const logo = 'size-8 shrink-0 sm:size-10';
  return (
    <a
      href={siteConfig.links.website}
      className="me-auto flex shrink-0 items-center gap-2 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:gap-3"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- the app's own SVG */}
      <img src="/logo_light_gold.svg" alt="" className={cn(logo, 'dark:hidden')} />
      {/* eslint-disable-next-line @next/next/no-img-element -- the app's own SVG */}
      <img src="/logo_dark_gold.svg" alt="" className={cn(logo, 'hidden dark:block')} />
      <span className="text-lg font-semibold tracking-[-0.01em] sm:text-[22px]">
        {siteConfig.name}
      </span>
    </a>
  );
}

/**
 * How the tool works and the questions people ask about it, always open, and
 * the same words as structured data for search engines.
 */
function AboutTool({ slug, locale }: { slug: PublicToolSlug; locale: UiLocale }) {
  const t = useTranslations('toolSearch');
  const { search, questions } = TOOL_WORDS[slug];
  const words = (key: string) => t(`${search}.${key}` as 'robots.name');
  const answered = questions.map((key) => ({
    question: words(`faq.${key}.question`),
    answer: words(`faq.${key}.answer`),
  }));
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: scriptJson(
            toolStructuredData(slug, locale, {
              name: words('name'),
              description: words('description'),
              questions: answered,
            }),
          ),
        }}
      />
      <section className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">{t('how')}</h2>
        <ol className="grid gap-3 md:grid-cols-3">
          {HOW_STEPS.map((step, i) => (
            <li key={step} className={cn(TOOL_CARD, 'flex gap-3 p-4 text-sm')}>
              <span
                className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium"
                aria-hidden
              >
                {i + 1}
              </span>
              <p className="pt-0.5 text-muted-foreground">{words(`how.${step}`)}</p>
            </li>
          ))}
        </ol>
      </section>
      <section className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">{t('questions')}</h2>
        <div className={cn(TOOL_CARD, 'divide-y px-4 sm:px-6')}>
          {answered.map(({ question, answer }) => (
            <div key={question} className="space-y-1 py-4 text-sm">
              <h3 className="font-medium">{question}</h3>
              <p className="max-w-3xl text-muted-foreground">{answer}</p>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

/** The other free tools, each in the page's language. */
function MoreTools({ slug, locale }: { slug: PublicToolSlug; locale: UiLocale }) {
  const t = useTranslations();
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold tracking-tight">{t('publicTools.more')}</h2>
      <div className="grid gap-3 md:grid-cols-2">
        {PUBLIC_TOOLS.filter((tool) => tool.slug !== slug).map((tool) => (
          <a
            key={tool.slug}
            href={publicToolPath(tool.slug, locale)}
            className={cn(TOOL_CARD, 'group space-y-1 p-4 text-sm hover:ring-foreground/25')}
          >
            <h3 className="font-medium underline-offset-4 group-hover:underline">
              {t(`${TOOL_WORDS[tool.slug].page}.title`)}
            </h3>
            <p className="text-muted-foreground">{t(`${TOOL_WORDS[tool.slug].page}.subtitle`)}</p>
          </a>
        ))}
      </div>
    </section>
  );
}

/**
 * Every free public tool's page (/tools/<slug>): the top bar with its
 * languages, the title, the tool, a way to sign up, how the tool works with
 * the questions people ask, and the other tools. It reads no session.
 *
 * Its links out are plain ones on purpose: the next page loads whole, so the
 * analytics that start there never follow a visitor back to the tool.
 */
export function ToolPage({
  slug,
  locale,
  title,
  subtitle,
  note,
  cta,
  keeps,
  children,
}: {
  slug: PublicToolSlug;
  locale: UiLocale;
  title: string;
  subtitle: string;
  /** A line under the subtitle, such as what happens to what is typed. */
  note?: ReactNode;
  /** What signing up adds to this tool, in place of the words every tool shows; null for none. */
  cta?: { title: string; text: string } | null;
  /** The part of the address (a query parameter) the language menu keeps. */
  keeps?: string;
  children: ReactNode;
}) {
  const t = useTranslations('publicTools');
  const tDemo = useTranslations('publicDemo');
  return (
    <div className="min-h-dvh bg-background">
      <header className="menu-surface border-b bg-sidebar">
        <div className="mx-auto flex h-16 max-w-5xl items-center gap-1.5 px-4 sm:px-6">
          <Brand />
          <ToolLanguageMenu slug={slug} locale={locale} keeps={keeps} />
          <ThemeToggle />
          <a
            href="/sign-in"
            className={buttonVariants({ variant: 'outline', className: 'max-sm:hidden' })}
          >
            {tDemo('signIn')}
          </a>
          {/* On a phone, a long language's words take two lines rather than push the page wide. */}
          <a
            href="/sign-up"
            className={buttonVariants({
              className:
                'max-sm:h-auto max-sm:min-h-8 max-sm:shrink max-sm:py-1 max-sm:text-center max-sm:leading-tight max-sm:whitespace-normal',
            })}
          >
            {tDemo('startFree')}
          </a>
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:px-6 sm:py-10">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
            {title}
          </h1>
          <p className="max-w-3xl text-muted-foreground">{subtitle}</p>
          {note}
        </div>
        {children}
        {cta !== null && (
          <section className={cn(TOOL_CARD, 'flex flex-wrap items-center gap-4 p-5')}>
            <div className="min-w-60 flex-1">
              <h2 className="font-semibold">{cta?.title ?? t('ctaTitle')}</h2>
              <p className="text-sm text-muted-foreground">{cta?.text ?? t('ctaText')}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <a href="/demo" className={buttonVariants({ variant: 'outline' })}>
                {t('seeDemo')}
              </a>
              <a href="/sign-up" className={buttonVariants()}>
                {tDemo('startFree')}
              </a>
            </div>
          </section>
        )}
        <AboutTool slug={slug} locale={locale} />
        <MoreTools slug={slug} locale={locale} />
      </main>
    </div>
  );
}
