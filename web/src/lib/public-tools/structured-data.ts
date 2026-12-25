import { siteConfig } from '@/config/site';
import type { UiLocale } from '@/i18n/locales';
import { publicToolPath, toolShareImage, type PublicToolSlug } from './tools';

/** The app's own address, which the tools' full addresses start with. */
export function appOrigin(): string {
  return new URL(process.env.NEXT_PUBLIC_APP_URL || 'https://app.ansvisor.com').origin;
}

export interface ToolQuestion {
  question: string;
  answer: string;
}

/**
 * What a tool's page tells search engines about itself, in schema.org's
 * words: a free web app, where it sits, and the questions it answers. Only
 * what the page shows: no ratings, and the questions are the visible ones.
 */
export function toolStructuredData(
  slug: PublicToolSlug,
  locale: UiLocale,
  {
    name,
    description,
    questions,
  }: { name: string; description: string; questions: ToolQuestion[] },
) {
  const url = `${appOrigin()}${publicToolPath(slug, locale)}`;
  const { name: brand, links } = siteConfig;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebApplication',
        name,
        description,
        url,
        image: `${appOrigin()}${toolShareImage(slug)}`,
        inLanguage: locale,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Any',
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        publisher: { '@type': 'Organization', name: brand, url: links.website },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: brand, item: links.website },
          { '@type': 'ListItem', position: 2, name, item: url },
        ],
      },
      {
        '@type': 'FAQPage',
        inLanguage: locale,
        mainEntity: questions.map(({ question, answer }) => ({
          '@type': 'Question',
          name: question,
          acceptedAnswer: { '@type': 'Answer', text: answer },
        })),
      },
    ],
  };
}

/** JSON for a <script>: no `<` is left in it, so no text can close the tag. */
export function scriptJson(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
