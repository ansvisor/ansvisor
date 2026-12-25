import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { isCloud } from '@/config/plans';
import type { UiLocale } from '@/i18n/locales';
import {
  publicToolLanguages,
  publicToolPath,
  toolLocaleOf,
  toolShareImage,
  type PublicToolSlug,
} from './tools';
import { TOOL_WORDS } from './words';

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

/** A tool's title and description for search engines, in the page's language. */
export async function publicToolWords(slug: PublicToolSlug) {
  const t = await getTranslations('toolSearch');
  const { search } = TOOL_WORDS[slug];
  return { title: t(`${search}.title`), description: t(`${search}.description`) };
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
  const images = [{ url: toolShareImage(slug), width: 1200, height: 630 }];
  return {
    title,
    description,
    alternates: {
      canonical: url,
      languages: publicToolLanguages(slug),
    },
    openGraph: { title, description, url, siteName: 'Ansvisor', type: 'website', images },
    twitter: { card: 'summary_large_image', title, description, images },
    robots: { index: true, follow: true },
  };
}
