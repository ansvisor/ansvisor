import type { MetadataRoute } from 'next';
import { notFound } from 'next/navigation';
import { isCloud } from '@/config/plans';
import { TRANSLATED_LOCALES } from '@/i18n/locales';
import { appOrigin } from '@/lib/public-tools/structured-data';
import { PUBLIC_TOOLS, publicToolLanguages, publicToolPath } from '@/lib/public-tools/tools';

/**
 * The free public tools in every language, each naming the others: the only
 * pages of the app search engines may index. A self-hosted install has no
 * tools, so no sitemap.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  if (!isCloud()) notFound();
  const origin = appOrigin();
  return PUBLIC_TOOLS.flatMap(({ slug }) => {
    const languages = Object.fromEntries(
      Object.entries(publicToolLanguages(slug)).map(([code, path]) => [code, `${origin}${path}`]),
    );
    return TRANSLATED_LOCALES.map((locale) => ({
      url: `${origin}${publicToolPath(slug, locale)}`,
      alternates: { languages },
    }));
  });
}
