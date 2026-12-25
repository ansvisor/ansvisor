import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { isCloud } from '@/config/plans';
import { DEFAULT_LOCALE, TRANSLATED_LOCALES, type UiLocale } from '@/i18n/locales';
import { publicToolPath, toolLocaleOf, type PublicToolSlug } from './tools';

/**
 * The language a tool's page is asked in, from its [[...lang]] part. No page
 * for an address that names none of ours, or on a self-hosted install: the
 * tools, like the demo, are part of Ansvisor Cloud.
 */
export function openPublicTool(lang: string[] | undefined): UiLocale {
  const locale = toolLocaleOf(lang);
  if (!isCloud() || !locale) notFound();
  return locale;
}

/**
 * A tool page's metadata: its words, one address per language pointing at the
 * others (hreflang) and itself (canonical), and leave to be indexed, which the
 * rest of the app doesn't give (app/layout.tsx).
 */
export function publicToolMetadata(
  slug: PublicToolSlug,
  locale: UiLocale,
  { title, description }: { title: string; description: string },
): Metadata {
  const url = publicToolPath(slug, locale);
  // A page's own openGraph drops the app's image; the logo is a plain file.
  const images = ['/ansvisor-logo.png'];
  return {
    title,
    description,
    alternates: {
      canonical: url,
      languages: {
        ...Object.fromEntries(TRANSLATED_LOCALES.map((code) => [code, publicToolPath(slug, code)])),
        'x-default': publicToolPath(slug, DEFAULT_LOCALE),
      },
    },
    openGraph: { title, description, url, siteName: 'Ansvisor', type: 'website', images },
    twitter: { card: 'summary', title, description, images },
    robots: { index: true, follow: true },
  };
}
